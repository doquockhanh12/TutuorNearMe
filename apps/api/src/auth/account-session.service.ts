import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  randomBytes,
  randomUUID,
} from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  Injectable,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../prisma/prisma.service.js';
import type { Prisma } from '../generated/prisma/client.js';
import { databaseErrorCode } from '../common/database-error.js';
import {
  AccountPasswordUnavailableError,
  hashAccountPassword,
  verifyAccountPassword,
} from './account-password.js';
import {
  AppSessionTokenCodec,
  deriveAuthV5Key,
  type AppSessionClaims,
  type AccountLoginMethod,
  type VerifiedAppSession,
} from './app-session-token.js';

export interface PasswordCandidate {
  account_id: string;
  auth_user_id: string;
  role: string;
  password_record: string;
  credential_revision: string;
  grant_id: string;
  grant_revision: string;
}
interface SessionRow {
  account_id: string;
  auth_user_id: string;
  role: string;
  grant_id: string;
  method: AccountLoginMethod;
  context_id: string;
  credential_revision: string;
  grant_revision: string;
  expires_at: Date;
  access_scope: AccountAccessScope;
}
export type AccountAccessScope = 'business' | 'limited' | 'onboarding';
type OpenedSession = AppSessionClaims & { role: string; accessScope: AccountAccessScope; expiresAt: string };
export interface AccountSessionResult {
  state: 'authenticated';
  accessScope?: AccountAccessScope;
  user: { id: string; role: string };
  context: { accountId: string; context: string };
  tokens: { accessToken: string; refreshToken: string; expiresIn: number };
}
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const roles = ['learner', 'tutor', 'admin', 'super_admin'];
const dummyRecord =
  '$tnm$scrypt$v1$n=131072,r=8,p=1$' + 'A'.repeat(43) + '$' + 'A'.repeat(86);
const digest = (value: string) =>
  createHash('sha256').update(value).digest('hex');
const denied = () =>
  new UnauthorizedException({
    code: 'AUTH_SESSION_INVALID',
    message: 'Invalid or expired account session',
  });

/** V5 domain service. Wire at the coordinated server/client cutover, never as a fallback to raw UID login. */
@Injectable()
export class AccountSessionService {
  private readonly codec: AppSessionTokenCodec;
  private readonly receiptKey: Buffer;
  private readonly operationKey: Buffer;
  constructor(
    private readonly prisma: PrismaService,
    config: ConfigService,
  ) {
    const root = config.getOrThrow<string>('CSRF_HMAC_KEY');
    this.codec = new AppSessionTokenCodec(root);
    this.receiptKey = Buffer.from(
      deriveAuthV5Key(root, 'account-rotation-receipt'),
    );
    this.operationKey = Buffer.from(
      deriveAuthV5Key(root, 'account-password-operation'),
    );
  }

  async verifyWebPassword(password: string, record?: string | null) {
    const checked = await this.password(() => verifyAccountPassword(password, record ?? dummyRecord));
    return Boolean(record && checked.valid);
  }

  async login(input: {
    email?: string;
    phone?: string;
    password: string;
    role?: string;
  }, staffOnly = false) {
    if (
      Boolean(input.email) === Boolean(input.phone) ||
      (input.role !== undefined && !roles.includes(input.role))
    )
      throw denied();
    const method = input.email ? 'email_password' : 'phone_password';
    const identifier = input.email
      ? input.email.trim().toLowerCase()
      : input.phone!;
    const candidates = await this.database(
      () => this.prisma.$queryRaw<PasswordCandidate[]>`
      SELECT * FROM tnm_private.auth_v5_password_candidates(${method}::text,${identifier}::text)`,
    );
    if (candidates.length > 2) throw this.unavailable();
    const matches: Array<{
      candidate: PasswordCandidate;
      replacement?: string;
    }> = [];
    // Always two bounded KDF checks. Unknown identities never bypass the expensive password boundary.
    for (let index = 0; index < 2; index++) {
      const candidate = candidates[index];
      const checked = await this.password(() =>
        verifyAccountPassword(
          input.password,
          candidate?.password_record ?? dummyRecord,
        ),
      );
      if (
        candidate &&
        checked.valid &&
        (!staffOnly || ['admin', 'super_admin'].includes(candidate.role)) &&
        (!input.role || candidate.role === input.role)
      ) {
        matches.push({ candidate, replacement: checked.replacementHash });
      }
    }
    if (!matches.length)
      throw new UnauthorizedException({
        code: 'AUTH_INVALID_CREDENTIALS',
        message: 'Invalid login credentials',
      });
    if (matches.length > 1) {
      // Selecting a role resubmits the password to this same endpoint; choices are not authority.
      return {
        state: 'account_selection_required' as const,
        accounts: matches.map(({ candidate }) => ({
          id: candidate.account_id,
          role: candidate.role,
        })),
      };
    }
    const { candidate, replacement } = matches[0];
    return this.open(candidate, ['admin', 'super_admin'].includes(candidate.role) ? replacement : undefined);
  }

  async authenticate(
    token: string,
    expected?: { accountId: string; context: string },
  ) {
    let claims: VerifiedAppSession;
    try {
      claims = await this.codec.verify(token);
    } catch {
      throw denied();
    }
    if (
      expected &&
      (expected.accountId !== claims.accountId ||
        expected.context !== claims.context)
    ) {
      throw new ConflictException({
        code: 'AUTH_ACCOUNT_CONTEXT_CHANGED',
        message: 'Account context changed',
      });
    }
    const row = await this.lookup(claims.sessionId);
    if (
      row.account_id !== claims.accountId ||
      row.auth_user_id !== claims.authUserId ||
      row.grant_id !== claims.grantId ||
      row.method !== claims.loginMethod ||
      row.context_id !== claims.context ||
      row.credential_revision !== claims.credentialRevision ||
      row.grant_revision !== claims.grantRevision ||
      !roles.includes(row.role)
    )
      throw denied();
    return { ...claims, role: row.role, accessScope: row.access_scope };
  }

  async refresh(
    refreshToken: string,
    operationId: string,
    expected?: { accountId: string; context: string },
  ): Promise<AccountSessionResult> {
    if (
      !uuid.test(operationId) ||
      !/^[a-f0-9-]{36}\.[A-Za-z0-9_-]{43}$/.test(refreshToken)
    )
      throw denied();
    const sid = refreshToken.slice(0, 36);
    if (!uuid.test(sid)) throw denied();
    const row = await this.lookup(sid);
    if (
      expected &&
      (row.account_id !== expected.accountId ||
        row.context_id !== expected.context)
    ) {
      throw new ConflictException({
        code: 'AUTH_ACCOUNT_CONTEXT_CHANGED',
        message: 'Account context changed',
      });
    }
    const nextRefresh = this.refreshToken(sid);
    const result = await this.result(
      this.rowClaims(row, sid),
      row.role,
      nextRefresh,
      row.access_scope,
      row.expires_at,
    );
    const sealed = this.seal(result, sid, operationId);
    const receipts = await this.database(
      () => this.prisma.$queryRaw<Array<{ result: { ciphertext: string } }>>`
      SELECT tnm_private.auth_v5_session_refresh(${sid}::uuid,${operationId}::uuid,${digest(refreshToken)}::text,
        ${digest(nextRefresh)}::text,${sealed}::text) AS result`,
    );
    if (!receipts[0]?.result?.ciphertext) throw this.unavailable();
    const confirmed = this.unseal(
      receipts[0].result.ciphertext,
      sid,
      operationId,
    );
    // The SQL receipt is authoritative, including retries after a lost response.
    await this.authenticate(confirmed.tokens.accessToken, confirmed.context);
    return confirmed;
  }

  async switchAccount(
    source: AppSessionClaims,
    target: string,
    password?: string,
    operationId?: string,
  ): Promise<AccountSessionResult> {
    if (!uuid.test(target) || !operationId || !uuid.test(operationId))
      throw denied();
    const payload = this.switchDigest(source.sessionId, target, password);
    const replay = await this.switchReceipt(
      source.sessionId,
      operationId,
      payload,
    );
    if (replay) return replay.result;
    const rows = await this.database(
      () => this.prisma.$queryRaw<PasswordCandidate[]>`
      SELECT * FROM tnm_private.auth_v5_switch_candidate(${source.sessionId}::uuid,${target}::uuid)`,
    );
    const candidate = rows[0];
    if (!candidate || candidate.auth_user_id !== source.authUserId) {
      await this.lookup(source.sessionId);
      throw new ForbiddenException('Account is not available for this operation');
    }
    if (['email_password', 'phone_password'].includes(source.loginMethod)) {
      const checked = await this.password(() =>
        verifyAccountPassword(password ?? '', candidate.password_record),
      );
      if (!checked.valid)
        throw new UnauthorizedException({
          code: 'AUTH_INVALID_CREDENTIALS',
          message: 'Invalid login credentials',
        });
    }
    const sid = randomUUID(),
      context = randomUUID(),
      refresh = this.refreshToken(sid);
    return this.database(() =>
      this.prisma.$transaction(async (tx) => {
        // Serialize exact source retries before touching either account's ordered lock set.
        await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`auth-switch:${source.sessionId}`}::text,5))::text`;
        const repeated = await this.switchReceipt(
          source.sessionId,
          operationId,
          payload,
          tx,
        );
        if (repeated) return repeated.result;
        const rowsOpened = await tx.$queryRaw<
          Array<{ result: OpenedSession }>
        >`
      SELECT tnm_private.auth_v5_session_switch(${source.sessionId}::uuid,${target}::uuid,${candidate.grant_id}::uuid,
        ${candidate.credential_revision}::bigint,${candidate.grant_revision}::bigint,${sid}::uuid,${context}::uuid,
        ${digest(refresh)}::text,NULL::text) AS result`;
        const confirmed = rowsOpened[0]?.result;
        if (!confirmed) throw this.unavailable();
        const result = await this.result(confirmed, confirmed.role, refresh, confirmed.accessScope, new Date(confirmed.expiresAt));
        const sealed = this.seal(result, source.sessionId, operationId);
        await tx.$queryRaw`SELECT tnm_private.auth_v5_switch_receipt_store(${source.sessionId}::uuid,${operationId}::uuid,
      ${payload}::text,${sid}::uuid,${sealed}::text)`;
        return result;
      }),
    );
  }

  /** The only revoked-session retry: same signed context + exact switch receipt, never a business grant. */
  async authenticateSwitchRetry(
    token: string,
    operationId: string,
    target: string,
    password: string | undefined,
    expected: { accountId: string; context: string },
  ) {
    let claims: VerifiedAppSession;
    try {
      claims = await this.codec.verify(token);
    } catch {
      throw denied();
    }
    if (
      claims.accountId !== expected.accountId ||
      claims.context !== expected.context ||
      !uuid.test(operationId) ||
      !uuid.test(target)
    )
      throw denied();
    const receipt = await this.switchReceipt(
      claims.sessionId,
      operationId,
      this.switchDigest(claims.sessionId, target, password),
    );
    if (!receipt || receipt.result.user.id !== target) throw denied();
    return { ...claims, role: receipt.role, accessScope: 'business' as const };
  }
  private switchDigest(source: string, target: string, password?: string) {
    return createHmac('sha256', this.operationKey)
      .update(
        JSON.stringify({
          operation: 'account-switch',
          source,
          target,
          password: password ?? null,
        }),
      )
      .digest('hex');
  }
  private async switchReceipt(
    source: string,
    operation: string,
    payload: string,
    tx?: Prisma.TransactionClient,
  ) {
    const rows = await this.database(
      () => (tx ?? this.prisma).$queryRaw<
        Array<{ receipt: { ciphertext: string; role: string } | null }>
      >`
      SELECT tnm_private.auth_v5_switch_receipt(${source}::uuid,${operation}::uuid,${payload}::text) AS receipt`,
    );
    if (!rows[0]?.receipt) return undefined;
    const result = this.unseal(rows[0].receipt.ciphertext, source, operation);
    await this.authenticate(result.tokens.accessToken, result.context);
    return { result, role: rows[0].receipt.role };
  }

  async revoke(session: AppSessionClaims, all = false, operationId?: string) {
    if (all && (!operationId || !uuid.test(operationId))) throw denied();
    return this.database(
      () => this.prisma.$queryRaw`
      SELECT tnm_private.auth_v5_session_revoke(${session.accountId}::uuid,${session.sessionId}::uuid,
        ${all}::boolean,${operationId ?? null}::uuid) AS result`,
    );
  }

  /** Retire our own freshly issued binding even if the separate admission lookup is unavailable. */
  async revokeIssued(result: AccountSessionResult): Promise<void> {
    const claims = await this.codec.verify(result.tokens.accessToken);
    if (
      claims.accountId !== result.user.id ||
      claims.context !== result.context.context
    )
      throw denied();
    await this.revoke(claims);
  }

  async changePassword(
    session: AppSessionClaims,
    currentPassword: string,
    newPassword: string,
    operationId: string,
  ) {
    if (!uuid.test(operationId)) throw denied();
    const rows = await this.database(
      () => this.prisma.$queryRaw<
        Array<{
          account_id: string;
          password_record: string | null;
          credential_revision: string;
        }>
      >`
      SELECT * FROM tnm_private.auth_v5_session_password(${session.sessionId}::uuid)`,
    );
    const state = rows[0];
    const record = state?.password_record;
    if (
      !state ||
      state.account_id !== session.accountId ||
      !record
    )
      throw denied();
    const checked = await this.password(() =>
      verifyAccountPassword(currentPassword, record),
    );
    if (!checked.valid)
      throw new UnauthorizedException({
        code: 'AUTH_INVALID_CREDENTIALS',
        message: 'Invalid login credentials',
      });
    // Validate the current credential before rejecting reuse. A rejected change
    // must not rotate the UID password or revoke sessions for either role.
    if (currentPassword === newPassword)
      throw new BadRequestException({
        code: 'AUTH_INVALID_INPUT',
        message: 'The new password must differ from the current password',
      });
    const encoded = await this.password(() => hashAccountPassword(newPassword));
    // Keyed digest binds a retry to the same new password without storing an offline password oracle.
    const payload = createHmac('sha256', this.operationKey)
      .update('password-change\0')
      .update(session.accountId)
      .update('\0')
      .update(newPassword)
      .digest('hex');
    await this.database(
      () => this.prisma.$queryRaw`
      SELECT tnm_private.auth_v5_password_change(${session.accountId}::uuid,${session.sessionId}::uuid,
        ${state.credential_revision}::bigint,${encoded}::text,${operationId}::uuid,${payload}::text)`,
    );
  }

  async open(
    candidate: PasswordCandidate,
    replacement?: string,
    transaction?: Prisma.TransactionClient,
  ): Promise<AccountSessionResult> {
    const sid = randomUUID(),
      context = randomUUID(),
      refresh = this.refreshToken(sid);
    const rows = await this.database(
      () => (transaction ?? this.prisma).$queryRaw<
        Array<{ result: OpenedSession }>
      >`
      SELECT tnm_private.auth_v5_session_open(${candidate.account_id}::uuid,${candidate.grant_id}::uuid,
        ${candidate.credential_revision}::bigint,${candidate.grant_revision}::bigint,${sid}::uuid,${context}::uuid,
        ${digest(refresh)}::text,${replacement ?? null}::text) AS result`,
    );
    const opened = rows[0]?.result;
    if (!opened) throw this.unavailable();
    return this.result(opened, opened.role, refresh, opened.accessScope, new Date(opened.expiresAt));
  }
  private async lookup(sid: string) {
    const rows = await this.database(
      () => this.prisma.$queryRaw<SessionRow[]>`
      SELECT s.*, tnm_private.auth_v5_session_access_scope(${sid}::uuid) AS access_scope
      FROM tnm_private.auth_v5_session_lookup(${sid}::uuid) s`,
    );
    if (!rows[0] || !this.validScope(rows[0].access_scope)) throw denied();
    return rows[0];
  }
  async disciplineHistory(actor: {sessionId:string; userId:string}) {
    const [row] = await this.database(() => this.prisma.$queryRaw<Array<{ data: object | null }>>`
      SELECT tnm_private.auth_v5_account_discipline_history(${actor.userId}::uuid, ${actor.sessionId}::uuid) AS data`);
    if (!row?.data) throw denied();
    return row.data;
  }
  private validScope(scope: unknown): scope is AccountAccessScope {
    return scope === 'business' || scope === 'limited' || scope === 'onboarding';
  }
  private rowClaims(row: SessionRow, sid: string): AppSessionClaims {
    return {
      accountId: row.account_id,
      authUserId: row.auth_user_id,
      sessionId: sid,
      grantId: row.grant_id,
      loginMethod: row.method,
      context: row.context_id,
      credentialRevision: row.credential_revision,
      grantRevision: row.grant_revision,
    };
  }
  private async result(
    claims: AppSessionClaims,
    role: string,
    refreshToken: string,
    accessScope: AccountAccessScope,
    deadline?: Date,
  ): Promise<AccountSessionResult> {
    const expiresIn = Math.min(
      900,
      deadline ? Math.floor((deadline.getTime() - Date.now()) / 1000) : 900,
    );
    if (!Number.isFinite(expiresIn) || expiresIn < 1 || !roles.includes(role) || !this.validScope(accessScope)) throw denied();
    return {
      state: 'authenticated',
      accessScope,
      user: { id: claims.accountId, role },
      context: { accountId: claims.accountId, context: claims.context },
      tokens: {
        accessToken: await this.codec.issue(claims, expiresIn),
        refreshToken,
        expiresIn,
      },
    };
  }
  private refreshToken(sid: string) {
    return `${sid}.${randomBytes(32).toString('base64url')}`;
  }
  private seal(value: AccountSessionResult, sid: string, operation: string) {
    const nonce = randomBytes(12),
      cipher = createCipheriv('aes-256-gcm', this.receiptKey, nonce);
    cipher.setAAD(Buffer.from(`${sid}:${operation}`));
    const ciphertext = Buffer.concat([
      cipher.update(JSON.stringify(value), 'utf8'),
      cipher.final(),
    ]);
    return Buffer.concat([nonce, cipher.getAuthTag(), ciphertext]).toString(
      'base64url',
    );
  }
  private unseal(
    encoded: string,
    sid: string,
    operation: string,
  ): AccountSessionResult {
    try {
      const data = Buffer.from(encoded, 'base64url');
      if (data.length < 29 || data.toString('base64url') !== encoded)
        throw new Error();
      const decipher = createDecipheriv(
        'aes-256-gcm',
        this.receiptKey,
        data.subarray(0, 12),
      );
      decipher.setAAD(Buffer.from(`${sid}:${operation}`));
      decipher.setAuthTag(data.subarray(12, 28));
      return JSON.parse(
        Buffer.concat([
          decipher.update(data.subarray(28)),
          decipher.final(),
        ]).toString('utf8'),
      ) as AccountSessionResult;
    } catch {
      throw this.unavailable();
    }
  }
  private unavailable() {
    return new ServiceUnavailableException({
      code: 'AUTH_ACCOUNT_SESSION_UNAVAILABLE',
      message: 'Account session service unavailable',
    });
  }
  private async password<T>(operation: () => Promise<T>) {
    try {
      return await operation();
    } catch (error) {
      if (error instanceof AccountPasswordUnavailableError)
        throw this.unavailable();
      throw error;
    }
  }
  private async database<T>(operation: () => Promise<T>): Promise<T> {
    try {
      return await operation();
    } catch (error) {
      if (error instanceof HttpException) throw error;
      const code = databaseErrorCode(error);
      if (code === 'TA001') throw denied();
      if (code === 'TA409')
        throw new ConflictException({
          code: 'AUTH_OPERATION_CONFLICT',
          message: 'Authentication operation conflict',
        });
      throw new ServiceUnavailableException(
        {
          code: 'AUTH_ACCOUNT_SESSION_UNAVAILABLE',
          message: 'Account session service unavailable',
        },
        { cause: error },
      );
    }
  }
}
