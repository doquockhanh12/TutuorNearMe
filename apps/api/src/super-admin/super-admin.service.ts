import {
  BadRequestException, ConflictException, ForbiddenException, Injectable,
  NotFoundException, ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { isEmail } from 'class-validator';
import { PrismaService } from '../prisma/prisma.service.js';
import type { AuthPrincipal } from '../auth/supabase-auth.guard.js';
import { lockActiveActor } from '../common/active-actor.js';
import { dateRange, pageResult, pagination } from '../common/read-api.js';
import type { Prisma } from '../generated/prisma/client.js';
import type { AdminDirectoryQueryDto } from './dto/admin-directory-query.dto.js';
import type { ChangeAdminStatusDto } from './dto/change-admin-status.dto.js';
import type { CreateAdminDto } from './dto/create-admin.dto.js';

// Without a durable provisioning operation/reservation, neither HTTP failures nor
// a lost database commit acknowledgement are safe to retry automatically.
const reconciliationRequired = () => new ServiceUnavailableException({
  statusCode: 503,
  error: 'Service Unavailable',
  code: 'ADMIN_PROVISIONING_RECONCILIATION_REQUIRED',
  retryable: false,
  message: 'Auth account creation or Admin registration was not confirmed. An Auth account may exist; contact an operator before retrying',
});

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

@Injectable()
export class SuperAdminService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
  ) {}

  async listAdmins(actor: AuthPrincipal, query: AdminDirectoryQueryDto) {
    if (actor.role !== 'super_admin') throw new ForbiddenException('Super Admin authorization required');
    const search = query.search?.trim();
    const where: Prisma.public_usersWhereInput = {
      role: 'admin',
      ...(query.status ? { status: query.status } : {}),
      created_at: dateRange(query),
      ...(search ? { OR: [
        { email: { contains: search, mode: 'insensitive' } },
        { full_name: { contains: search, mode: 'insensitive' } },
        { username: { contains: search, mode: 'insensitive' } },
      ] } : {}),
    };
    return this.prisma.$transaction(async tx => {
      await lockActiveActor(tx, actor);
      const [rows, total] = await Promise.all([
        tx.public_users.findMany({
          where,
          select: { id: true, full_name: true, display_name: true, email: true,
            username: true, role: true, status: true, created_at: true },
          orderBy: [{ created_at: query.order }, { id: query.order }],
          ...pagination(query),
        }),
        tx.public_users.count({ where }),
      ]);
      const result = pageResult(rows, query);
      return { ...result, meta: { ...result.meta, total } };
    }, { isolationLevel: 'RepeatableRead', maxWait: 2000, timeout: 5000 });
  }

  async changeStatus(actor: AuthPrincipal, id: string, status: 'active' | 'suspended', input: ChangeAdminStatusDto) {
    const reason = typeof input.reason === 'string' ? input.reason.trim() : '';
    if (reason.length < 10 || reason.length > 500) {
      throw new BadRequestException('Reason must contain 10-500 characters');
    }
    if (actor.role !== 'super_admin' || id === actor.userId) {
      throw new ForbiddenException('Super Admin authorization required');
    }
    const previous = status === 'active' ? 'suspended' : 'active';

    return this.prisma.$transaction(async tx => {
      await lockActiveActor(tx, actor);
      const existing = await tx.public_users.findUnique({
        where: { id },
        select: { role: true, status: true },
      });
      if (!existing) throw new NotFoundException('Admin account not found');
      if (existing.role !== 'admin') throw new ForbiddenException('Only Admin accounts may be managed');
      if (existing.status !== previous) throw new ConflictException('Admin account has a different state');

      const changed = await tx.$queryRaw<Array<{ updated_id: string; updated_status: string }>>`
        SELECT updated_id, updated_status
        FROM tnm_private.super_admin_set_status(
          ${actor.userId}::uuid, ${id}::uuid, ${status}::text, ${reason}::text
        )
      `;
      if (changed[0]?.updated_id !== id) {
        throw new ConflictException('Admin account state has changed');
      }
      return { id: changed[0].updated_id, status: changed[0].updated_status };
    }, { isolationLevel: 'ReadCommitted', maxWait: 2000, timeout: 5000 });
  }

  async createAdmin(actor: AuthPrincipal, input: CreateAdminDto) {
    if (actor.role !== 'super_admin') throw new ForbiddenException('Super Admin authorization required');
    const email = typeof input.email === 'string' ? input.email.trim().toLowerCase() : '';
    const fullName = typeof input.fullName === 'string' ? input.fullName.trim() : '';
    const password = input.password;
    if (email.length > 254 || !isEmail(email) ||
      fullName.length < 2 || fullName.length > 150 ||
      typeof password !== 'string' || password.length < 12 || password.length > 128 ||
      !/[a-z]/.test(password) || !/[A-Z]/.test(password) ||
      !/[0-9]/.test(password) || !/[^A-Za-z0-9]/.test(password)) {
      throw new BadRequestException('Invalid Admin registration details');
    }
    // This secret must exist only in the backend secret store, never in Vite or browser code.
    const key = this.config.get<string>('SUPABASE_SERVICE_ROLE_KEY');
    if (!key) throw new ServiceUnavailableException('Auth account creation is not configured');
    let parsed: URL;
    try {
      parsed = new URL(this.config.getOrThrow<string>('SUPABASE_URL'));
      if (parsed.protocol !== 'https:' || parsed.href !== parsed.origin + '/') throw new Error('Invalid origin');
    } catch {
      throw new ServiceUnavailableException('Invalid Auth provider URL');
    }

    // Check the current DB role/status BEFORE any external side effect. Release
    // this short lock before HTTP, then revalidate on registration below.
    // This is NOT a reservation: concurrent requests and revocation during HTTP
    // still require a durable provisioning operation table to reconcile safely.
    await this.prisma.$transaction(async tx => {
      await lockActiveActor(tx, actor);
      const exists = await tx.public_users.findFirst({
        where: { email: { equals: email, mode: 'insensitive' } },
        select: { id: true },
      });
      if (exists) throw new ConflictException('Email already belongs to a registered user');
    }, { isolationLevel: 'ReadCommitted', maxWait: 2000, timeout: 5000 });

    let authUserId: string;
    try {
      const response = await fetch(parsed.origin + '/auth/v1/admin/users', {
        method: 'POST',
        headers: {
          apikey: key,
          Authorization: 'Bearer ' + key,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ email, password, email_confirm: true }),
        signal: AbortSignal.timeout(8000),
        redirect: 'error',
      });
      if (response.status === 409) {
        throw new ConflictException('Auth account already exists');
      }
      if (response.status === 400 || response.status === 422) {
        throw new BadRequestException('Auth provider rejected the email or initial password');
      }
      if (!response.ok) throw reconciliationRequired();
      const payload: unknown = await response.json();
      if (!payload || typeof payload !== 'object' || !('id' in payload) ||
        typeof payload.id !== 'string' || !UUID.test(payload.id)) {
        throw reconciliationRequired();
      }
      authUserId = payload.id;
    } catch (err) {
      if (err instanceof ConflictException || err instanceof BadRequestException) throw err;
      // Timeout, transport errors, 5xx, and malformed success responses do not
      // prove that Auth rejected the write. Never automatically POST again.
      throw reconciliationRequired();
    }

    try {
      return await this.prisma.$transaction(async tx => {
        await lockActiveActor(tx, actor);
        const rows = await tx.$queryRaw<Array<{
          created_id: string;
          created_email: string;
          created_name: string;
        }>>`
          SELECT created_id, created_email, created_name
          FROM tnm_private.super_admin_create_registered(
            ${actor.userId}::uuid, ${authUserId}::uuid, ${email}::text, ${fullName}::text
          )
        `;
        const created = rows[0];
        if (!created) throw new ServiceUnavailableException('Admin registration was not confirmed');
        return { id: created.created_id, email: created.created_email, full_name: created.created_name, role: 'admin', status: 'active' };
      }, { isolationLevel: 'ReadCommitted', maxWait: 2000, timeout: 5000 });
    } catch {
      // Supabase Auth and the application database cannot commit atomically.
      // An upstream account may exist; never blindly retry or delete it.
      throw reconciliationRequired();
    }
  }
}
