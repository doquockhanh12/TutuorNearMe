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
  Logger,
  NotFoundException,
  ServiceUnavailableException,
  UnauthorizedException,
  type OnModuleInit,
  type OnModuleDestroy,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { isEmail } from 'class-validator';
import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { databaseErrorCode } from '../common/database-error.js';
import {
  AccountSessionService,
  type PasswordCandidate,
} from './account-session.service.js';
import {
  hashAccountPassword,
  verifyAccountPassword,
} from './account-password.js';
import {
  deriveAuthV5Key,
  type AccountLoginMethod,
} from './app-session-token.js';
import {
  IdentitySessionGateway,
  type TemporaryIdentitySession,
} from './identity-session.gateway.js';
import { IdentityProviderGateway } from './identity-provider.gateway.js';
import { normalizeOtpPhone } from './otp/otp-delivery.config.js';
import { applicationOrigin } from './auth-security.config.js';
import type { AuthPrincipal } from './supabase-auth.guard.js';
import type { FlowClientContext, FlowOutcome } from './auth-flow.types.js';

interface Input {
  operationId?: string;
  flowId?: string;
  method?: string;
  intent?: string;
  channel?: string;
  email?: string;
  phone?: string;
  username?: string;
  password?: string;
  currentPassword?: string;
  newPassword?: string;
  role?: string;
  initialLoginMethod?: string;
  tokenHash?: string;
  recoveryAccessToken?: string;
  otp?: string;
  code?: string;
  accountId?: string;
  kind?: string;
  value?: string;
  id?: string;
}
interface Payload {
  method?: AccountLoginMethod;
  intent?: string;
  nextStep: string;
  channel: 'native' | 'web';
  uid?: string;
  accountId?: string;
  role?: string;
  passwordRecord?: string;
  codeVerifier?: string;
  emailProofType?: 'signup' | 'recovery';
  email?: string;
  phone?: string;
  temporary?: TemporaryIdentitySession;
  bridge?: TemporaryIdentitySession;
  identityId?: string;
  sourceSession?: string;
  credentialRevision?: string;
  dummy?: boolean;
  kind?: 'email' | 'phone';
  value?: string;
  requiredAccounts?: Array<{ id: string; role: string }>;
  verificationTarget?: 'current_phone' | 'new_primary';
  loginIdentifier?: { kind: 'email' | 'phone' | 'username'; value: string };
  passwordProof?: string;
  reauthIdentityId?: string;
}
type UidPassword = { record: string | null; conflicted: boolean };
type WebIdentity = { uid: string; password: UidPassword };
type WebRole = { id: string; role: string; scope: string };
interface FlowRow {
  id: string;
  kind: string;
  state: string;
  proof_hash: string;
  account_id: string | null;
  source_session_id: string | null;
  auth_user_id: string | null;
  claim_id: string | null;
  payload_ciphertext: string;
  result_ciphertext: string | null;
  request_hash?: string | null;
}
interface IdentityFacts {
  auth_user_id: string;
  email: string | null;
  phone: string | null;
  email_confirmed: boolean;
  phone_confirmed: boolean;
  account_count: string | number;
}
type DB = Prisma.TransactionClient | PrismaService;
// Function names and casts are server-owned; values always travel as bound PostgreSQL parameters.
const signatures: Record<string, string[]> = {
  flow_create: ['uuid', 'text', 'text', 'text', 'text', 'uuid', 'uuid'],
  flow_read: ['uuid', 'text'],
  flow_claim: ['uuid', 'text', 'text'],
  flow_store: ['uuid', 'text', 'uuid', 'text', 'text', 'uuid', 'boolean'],
  identity_lease: ['uuid', 'uuid', 'boolean'],
  bridge_permit: ['uuid', 'uuid', 'text'],
  identity_facts: ['uuid', 'text', 'text'],
  primary_consent: ['uuid', 'uuid', 'text', 'text'],
  provision: ['uuid', 'text', 'text', 'uuid', 'text', 'uuid', 'uuid'],
  session_revoke: ['uuid', 'uuid', 'boolean', 'uuid'],
  oauth_candidates: ['uuid', 'uuid', 'text'],
  password_candidates: ['text', 'text'],
  recovery_target: ['text', 'text', 'text'],
  password_reset: [
    'uuid',
    'uuid',
    'bigint',
    'text',
    'uuid',
    'text',
    'text',
    'text',
  ],
  session_identity: ['uuid'],
  session_lookup: ['uuid'],
  session_password: ['uuid'],
  accounts: ['uuid'],
  methods: ['uuid'],
  grant_link: ['uuid', 'text', 'uuid', 'text', 'uuid', 'text'],
  grant_unlink: ['uuid', 'text', 'uuid', 'text'],
  contact_mutate: ['uuid', 'text', 'text', 'uuid', 'uuid', 'text'],
  account_candidate: ['uuid', 'uuid'],
  uid_password: ['uuid'],
  web_identity: ['text', 'text'],
  web_roles: ['uuid'],
  recovery_enqueue: ['uuid', 'text'],
  recovery_dispatch_claim: [],
  recovery_dispatch_finish: ['uuid', 'uuid', 'boolean'],
};
const digest = (v: string) => createHash('sha256').update(v).digest('hex');
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const denied = () =>
  new UnauthorizedException({
    code: 'AUTH_FLOW_INVALID',
    message: 'Invalid or expired authentication flow',
  });
const conflict = (code = 'AUTH_OPERATION_CONFLICT') =>
  new ConflictException({
    code,
    message:
      'Authentication operation cannot be completed in its current state',
  });

/** One durable, nonce-bound pipeline. Provider sessions remain encrypted server-side and never grant business access. */
@Injectable()
export class AuthFlowService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(AuthFlowService.name);
  private deliveryTimer?: ReturnType<typeof setInterval>;
  private dispatching = false;
  private readonly key: Buffer;
  private readonly origin: string;
  constructor(
    private readonly prisma: PrismaService,
    private readonly accountsService: AccountSessionService,
    private readonly identity: IdentitySessionGateway,
    private readonly providers: IdentityProviderGateway,
    config: ConfigService,
  ) {
    this.key = Buffer.from(
      deriveAuthV5Key(
        config.getOrThrow<string>('CSRF_HMAC_KEY'),
        'account-identity-flow',
      ),
    );
    this.origin = applicationOrigin(config);
  }
  onModuleInit() {
    this.deliveryTimer = setInterval(() => {
      void this.dispatchRecovery();
    }, 2000);
    this.deliveryTimer.unref();
  }
  onModuleDestroy() {
    if (this.deliveryTimer) clearInterval(this.deliveryTimer);
  }

  async signup(input: Input, client: FlowClientContext): Promise<FlowOutcome> {
    if (
      !['email_password', 'phone_password'].includes(input.method ?? '') ||
      !['learner', 'tutor'].includes(input.role ?? '')
    )
      throw this.invalid();
    this.passwordPolicy(input.password);
    const payload: Payload = {
      method: input.method as AccountLoginMethod,
      role: input.role,
      channel: client.native ? 'native' : 'web',
      nextStep:
        input.method === 'email_password'
          ? 'email_verification'
          : 'phone_verification',
      email: input.email?.trim().toLowerCase(),
      phone: input.phone ? normalizeOtpPhone(input.phone) : undefined,
      codeVerifier: randomBytes(32).toString('base64url'),
      passwordRecord: await hashAccountPassword(input.password!),
    };
    if (
      payload.method === 'email_password' &&
      (!payload.email || !isEmail(payload.email))
    )
      throw this.invalid();
    if (payload.method === 'phone_password' && !payload.phone)
      throw this.invalid();
    return this.start(input, 'signup', payload, client, async (f, p) => {
      const kind = p.method === 'email_password' ? 'email' : 'phone';
      const [existing] = await this.rows<IdentityFacts>('identity_facts', [null, kind, p[kind]]);
      if (p.channel === 'web' && existing && Number(existing.account_count) > 0)
        throw conflict(kind === 'email' ? 'AUTH_PRIMARY_EMAIL_EXISTS' : 'AUTH_PRIMARY_PHONE_EXISTS');
      if (p.method === 'email_password') {
        if (
          existing &&
          Number(existing.account_count) === 0 &&
          existing.email_confirmed
        ) {
          p.uid = existing.auth_user_id;
          p.emailProofType = 'recovery';
          await this.identity.sendRecoveryEmail(
            p.email!,
            p.codeVerifier!,
            this.redirect(f.id, p.channel),
          );
        } else
          await this.identity.signupEmail(
            p.email!,
            p.codeVerifier!,
            this.redirect(f.id, p.channel),
          );
      } else await this.identity.signupPhone(p.phone!);
      return this.pending(f, p);
    });
  }

  async verify(input: Input, client: FlowClientContext): Promise<FlowOutcome> {
    if (input.otp !== undefined && input.flowId) {
      const previous = await this.read(input.flowId, client),
        payload = this.unpack(previous);
      if (
        previous.kind === 'oauth' &&
        previous.state === 'open' &&
        payload.intent === 'link' &&
        payload.nextStep === 'provider' &&
        previous.result_ciphertext &&
        previous.request_hash === this.operationHash(input)
      ) {
        await this.revalidateSource(previous, payload);
        return this.result(previous);
      }
    }
    return this.step(input, client, async (f, p) => {
      if (
        !['signup', 'oauth'].includes(f.kind) ||
        !['email_verification', 'phone_verification'].includes(p.nextStep)
      )
        throw denied();
      if (
        f.kind === 'oauth' &&
        p.intent === 'link' &&
        p.verificationTarget === 'current_phone'
      ) {
        await this.revalidateSource(f, p);
        const bridge = await this.identity.verifyPhone({
          phone: p.phone!,
          otp: input.otp!,
          type: 'sms',
        });
        try {
          if (
            bridge.user.id !== p.uid ||
            bridge.user.phone !== p.phone ||
            !bridge.user.phoneConfirmed
          )
            throw denied();
          await this.revalidateSource(f, p);
        } catch (error) {
          await this.cleanupProviderBridge(bridge, error);
        }
        p.bridge = bridge;
        return this.startProviderAuthorization(f, p);
      }
      const temporary =
        p.nextStep === 'email_verification'
          ? await this.identity.verifyEmail({
              tokenHash: input.tokenHash,
              code: input.code,
              codeVerifier: p.codeVerifier,
              type: p.emailProofType ?? 'signup',
            })
          : await this.identity.verifyPhone({
              phone: p.phone!,
              otp: input.otp!,
              type: p.temporary || p.bridge ? 'phone_change' : 'sms',
            });
      let failure: unknown;
      try {
        if (p.uid && p.uid !== temporary.user.id) throw denied();
        const facts = await this.facts(temporary.user.id);
        if (!facts || (!p.sourceSession && Number(facts.account_count) > 0))
          throw conflict('AUTH_ACCOUNT_ALREADY_EXISTS');
        if (
          p.nextStep === 'email_verification' &&
          (temporary.user.email !== p.email || !temporary.user.emailConfirmed)
        )
          throw denied();
        if (
          p.nextStep === 'phone_verification' &&
          (temporary.user.phone !== p.phone || !temporary.user.phoneConfirmed)
        )
          throw denied();
        p.uid = temporary.user.id;
        if (p.temporary) await this.identity.cleanup(p.temporary);
        if (p.bridge) await this.identity.cleanup(p.bridge);
        p.bridge = undefined;
        p.temporary = temporary;
        p.nextStep = facts.phone_confirmed ? 'role_required' : 'phone_required';
        if (p.role && facts.phone_confirmed) p.nextStep = 'ready_to_complete';
        return this.pending(f, p);
      } catch (error) {
        failure = error;
      }
      try {
        await this.identity.cleanup(temporary);
      } catch {
        if (!failure) throw this.unavailable();
      }
      throw failure;
    });
  }

  async setPhone(
    input: Input,
    client: FlowClientContext,
  ): Promise<FlowOutcome> {
    return this.step(input, client, async (f, p) => {
      if (
        !['signup', 'oauth'].includes(f.kind) ||
        p.nextStep !== 'phone_required' ||
        !p.uid
      )
        throw denied();
      const phone = normalizeOtpPhone(input.phone!);
      if (!p.temporary) p.bridge = await this.bridge(p.uid);
      // Existing account identities require the same explicit primary-change consent boundary.
      if (p.sourceSession)
        await this.rpc('primary_consent', [
          f.id,
          p.sourceSession,
          'phone',
          phone,
        ]);
      await this.identity.requestPrimaryChange(
        p.temporary ?? p.bridge!,
        'phone',
        phone,
      );
      p.phone = phone;
      p.nextStep = 'phone_verification';
      // OAuth onboarding now uses the exact same proof/phone workflow as email signup.
      return this.pending(f, p);
    });
  }

  async complete(
    input: Input,
    client: FlowClientContext,
  ): Promise<FlowOutcome> {
    return this.step(input, client, async (f, p) => {
      if (
        !['signup', 'oauth'].includes(f.kind) ||
        !['role_required', 'ready_to_complete'].includes(p.nextStep) ||
        !p.uid ||
        !p.method
      )
        throw denied();
      const role = p.role ?? input.role;
      if (!['learner', 'tutor'].includes(role ?? '')) throw this.invalid();
      const facts = await this.facts(p.uid);
      if (!facts?.phone_confirmed)
        throw new ForbiddenException({
          code: 'AUTH_PHONE_VERIFICATION_REQUIRED',
          message: 'Primary phone verification required',
        });
      if (p.sourceSession) await this.revalidateSource(f, p);
      else if (Number(facts.account_count) > 0)
        throw conflict('AUTH_ACCOUNT_ALREADY_EXISTS');
      if (p.temporary) await this.identity.cleanup(p.temporary);
      if (p.bridge) await this.identity.cleanup(p.bridge);
      p.temporary = undefined;
      p.bridge = undefined;
      return this.database(() =>
        this.prisma.$transaction(async (tx) => {
          const created = await this.rpc<{ id: string; role: string }>(
            'provision',
            [
              p.uid,
              role,
              p.method,
              p.identityId ?? null,
              p.passwordRecord ?? null,
              f.id,
              p.sourceSession ?? null,
            ],
            tx,
          );
          const candidate = await this.candidate(created.id, p, tx);
          const session = await this.accountsService.open(
            candidate,
            undefined,
            tx,
          );
          if (p.sourceSession)
            await this.rpc(
              'session_revoke',
              [f.account_id, p.sourceSession, false, null],
              tx,
            );
          const outcome: FlowOutcome = {
            body: {
              state: 'authenticated',
              user: session.user,
              context: session.context,
            },
            session,
          };
          await this.store(f, p, outcome, true, client, tx);
          return outcome;
        }),
      );
    });
  }

  async getFlow(
    flowId: string,
    client: FlowClientContext,
  ): Promise<FlowOutcome> {
    const f = await this.read(flowId, client);
    const p = this.unpack(f);
    if (f.state === 'open' && p.channel === 'web' && p.nextStep === 'account_selection')
      return this.webSelection(f, p);
    return f.state === 'complete' ? this.result(f) : this.pending(f, p);
  }

  async webPasswordLogin(input: Input, client: FlowClientContext): Promise<FlowOutcome | undefined> {
    const kind = input.username ? 'username' : input.email ? 'email' : 'phone';
    const value = (input.username ?? input.email ?? input.phone)!.trim().toLowerCase();
    const identity = await this.rpc<WebIdentity | null>('web_identity', [kind, value]);
    // Staff retains its explicit portal and legacy email/phone authentication.
    if (!identity && kind !== 'username' && !input.role) return undefined;
    const record = identity?.password.record;
    if (!(await this.accountsService.verifyWebPassword(input.password!, record)) || !identity || !record)
      throw new UnauthorizedException({ code: 'AUTH_INVALID_CREDENTIALS', message: 'Invalid login credentials' });
    return this.start({ operationId: randomUUID() }, 'selection', {
      nextStep: 'account_selection', channel: 'web', uid: identity.uid,
      loginIdentifier: { kind, value }, passwordProof: digest(record),
    }, client, (f, p) => this.webSelection(f, p));
  }

  private async webCandidates(p: Payload, db: DB = this.prisma) {
    if (!p.loginIdentifier) return this.oauthCandidates(p, db);
    const { kind, value } = p.loginIdentifier;
    const identity = await this.rpc<WebIdentity | null>('web_identity', [kind, value], db);
    if (identity?.uid !== p.uid || !identity?.password.record || digest(identity.password.record) !== p.passwordProof)
      throw denied();
    if (kind !== 'username') {
      const candidates = await this.rows<PasswordCandidate>('password_candidates', [`${kind}_password`, value], db);
      return candidates.filter(candidate => candidate.auth_user_id === p.uid);
    }
    const [facts] = await this.rows<IdentityFacts>('identity_facts', [p.uid, null, null], db);
    const email = facts.email_confirmed ? await this.rows<PasswordCandidate>('password_candidates', ['email_password', facts.email], db) : [];
    const phone = facts.phone_confirmed ? await this.rows<PasswordCandidate>('password_candidates', ['phone_password', facts.phone], db) : [];
    return [...email, ...phone].filter(candidate => candidate.auth_user_id === p.uid);
  }

  private async webSelection(f: FlowRow, p: Payload): Promise<FlowOutcome> {
    const candidates = await this.webCandidates(p);
    const roles = await this.rows<WebRole>('web_roles', [p.uid]);
    const password = await this.rpc<UidPassword>('uid_password', [p.uid]);
    const canCreate = roles.length === 1 && !password.conflicted &&
      roles.some(role => role.scope === 'business' && candidates.some(c => c.account_id === role.id));
    const missingRole = roles.length === 1 ? (roles[0].role === 'tutor' ? 'learner' : 'tutor') : null;
    const availableMethods: string[] = [];
    if (canCreate) {
      const facts = await this.facts(p.uid!);
      if (facts?.phone_confirmed) {
        if (password.record && facts.email_confirmed) availableMethods.push('email_password');
        if (password.record) availableMethods.push('phone_password');
        if (p.method) availableMethods.push(p.method);
      }
    }
    return { body: {
      state: 'account_selection_required', flowId: f.id,
      accounts: roles.map(role => ({ ...role, selectable: candidates.some(c => c.account_id === role.id) })),
      missingRole, creatableRole: availableMethods.length ? missingRole : null,
      availableMethods, requiresPassword: Boolean(password.record),
      reauthenticated: p.intent === 'role_reauth',
    } };
  }

  async providerStart(
    provider: string,
    input: Input,
    client: FlowClientContext,
  ): Promise<FlowOutcome> {
    if (
      !['google', 'facebook'].includes(provider) ||
      !['login', 'signup', 'link', 'role_reauth'].includes(input.intent ?? '')
    )
      throw this.invalid();
    if (provider === 'facebook' && input.intent === 'signup')
      throw new ForbiddenException({
        code: 'AUTH_FACEBOOK_SIGNUP_DISABLED',
        message: 'Facebook is available only as a linked login method',
      });
    if (input.intent === 'role_reauth') {
      if (client.native || !input.flowId) throw denied();
      const source = await this.read(input.flowId, client);
      const original = this.unpack(source);
      if (source.state !== 'open' || original.nextStep !== 'account_selection' || original.method !== provider ||
          !original.identityId || !original.uid || !(await this.oauthCandidates(original)).length)
        throw denied();
      return this.start(input, 'oauth', {
        channel: 'web', nextStep: 'provider', intent: 'role_reauth', uid: original.uid,
        method: original.method, reauthIdentityId: original.identityId,
      }, { native: false }, (f, p) => this.startProviderAuthorization(f, p));
    }
    const actor = input.intent === 'link' ? this.actor(client) : undefined;
    if (actor) await this.reauthenticate(actor, input.currentPassword);
    const payload: Payload = {
      method: provider as AccountLoginMethod,
      intent: input.intent,
      nextStep: 'provider',
      channel: client.native ? 'native' : 'web',
      uid: actor?.authUserId,
      accountId: actor?.userId,
      sourceSession: actor?.sessionId,
    };
    return this.start(input, 'oauth', payload, client, async (f, p) => {
      if (actor) {
        await this.revalidateSource(f, p);
        const facts = await this.facts(actor.authUserId);
        if (!facts?.email_confirmed) {
          if (!facts?.phone || !facts.phone_confirmed) throw denied();
          await this.identity.sendRecoveryPhone(facts.phone);
          p.phone = facts.phone;
          p.nextStep = 'phone_verification';
          p.verificationTarget = 'current_phone';
          return this.pending(f, p);
        }
        p.bridge = await this.bridge(actor.authUserId);
      }
      return this.startProviderAuthorization(f, p);
    });
  }

  private async startProviderAuthorization(
    f: FlowRow,
    p: Payload,
  ): Promise<FlowOutcome> {
    try {
      const authorization =
        p.method === 'google'
          ? await this.providers.startGoogle(
              f.id,
              p.channel,
              p.bridge?.accessToken,
            )
          : await this.providers.startFacebook(
              f.id,
              p.channel,
              p.bridge?.accessToken,
            );
      p.codeVerifier = authorization.codeVerifier;
      p.nextStep = 'provider';
      p.verificationTarget = undefined;
      return {
        body: {
          authorizationUrl: authorization.authorizationUrl,
          flowId: f.id,
        },
      };
    } catch (error) {
      const bridge = p.bridge;
      p.bridge = undefined;
      if (bridge) await this.cleanupProviderBridge(bridge, error);
      throw error;
    }
  }

  private async cleanupProviderBridge(
    bridge: TemporaryIdentitySession,
    error: unknown,
  ): Promise<never> {
    try {
      await this.identity.cleanup(bridge);
    } catch (cleanupError) {
      throw new ServiceUnavailableException(
        {
          code: 'AUTH_PROVIDER_CLEANUP_UNCONFIRMED',
          message: 'Provider linking could not be completed safely',
        },
        {
          cause: new AggregateError(
            [error, cleanupError],
            'Identity proof and cleanup failed',
          ),
        },
      );
    }
    throw error;
  }

  async providerCallback(
    input: Input,
    client: FlowClientContext,
  ): Promise<FlowOutcome> {
    return this.step(input, client, async (f, p) => {
      if (
        f.kind !== 'oauth' ||
        p.nextStep !== 'provider' ||
        !p.codeVerifier ||
        !input.code
      )
        throw denied();
      const proof =
        p.method === 'google'
          ? await this.providers.verifyGoogleCode(
              input.code,
              p.codeVerifier,
              p.uid,
            )
          : await this.providers.verifyFacebookCode(
              input.code,
              p.codeVerifier,
              p.uid,
            );
      if (p.bridge) await this.identity.cleanup(p.bridge);
      p.bridge = undefined;
      if (p.intent === 'role_reauth' && (p.uid !== proof.authUserId || p.reauthIdentityId !== proof.providerIdentityId))
        throw denied();
      p.uid = proof.authUserId;
      p.identityId = proof.providerIdentityId;
      p.codeVerifier = undefined;
      if (p.intent === 'link') {
        await this.revalidateSource(f, p);
        return this.database(() =>
          this.prisma.$transaction(async (tx) => {
            const previous = (
              await this.rows<{ grant_id: string }>(
                'session_lookup',
                [p.sourceSession],
                tx,
              )
            )[0];
            if (!previous) throw denied();
            await this.rpc(
              'grant_link',
              [
                p.sourceSession,
                p.method,
                p.identityId,
                null,
                f.id,
                this.operationHash({
                  method: p.method,
                  identity: p.identityId,
                }),
              ],
              tx,
            );
            return this.replaceSourceSession(
              f.account_id!,
              previous.grant_id,
              p.sourceSession!,
              tx,
              f,
              p,
              client,
            );
          }),
        );
      }
      if (p.channel === 'web' && p.intent === 'signup' && Number((await this.facts(p.uid))?.account_count) > 0)
        throw conflict('AUTH_PRIMARY_EMAIL_EXISTS');
      const candidates = await this.oauthCandidates(p);
      if (p.channel === 'web' && candidates.some(candidate => ['learner', 'tutor'].includes(candidate.role)) &&
          ['login', 'role_reauth'].includes(p.intent ?? '')) {
        p.nextStep = 'account_selection';
        return this.webSelection(f, p);
      }
      if (candidates.length === 1)
        return this.loginFromFlow(f, p, candidates[0], client);
      if (candidates.length > 1) {
        p.nextStep = 'account_selection';
        return {
          body: {
            state: 'account_selection_required',
            flowId: f.id,
            accounts: candidates.map((c) => ({
              id: c.account_id,
              role: c.role,
            })),
          },
        };
      }
      const facts = await this.facts(p.uid);
      if (!facts || Number(facts.account_count) > 0 || p.method === 'facebook')
        throw new UnauthorizedException({
          code: 'AUTH_METHOD_NOT_LINKED',
          message: 'This login method is not linked to an account',
        });
      p.nextStep = facts.phone_confirmed ? 'role_required' : 'phone_required';
      return this.pending(f, p);
    });
  }

  async selectAccount(
    input: Input,
    client: FlowClientContext,
  ): Promise<FlowOutcome> {
    return this.step(input, client, async (f, p) => {
      if (!['selection', 'oauth'].includes(f.kind) || p.nextStep !== 'account_selection')
        throw denied();
      const candidates = p.channel === 'web' ? await this.webCandidates(p) : await this.oauthCandidates(p);
      const selected = candidates.find((c) => c.account_id === input.accountId);
      if (!selected) throw denied();
      return this.loginFromFlow(f, p, selected, client);
    });
  }

  async createRoleFromSelection(input: Input, client: FlowClientContext): Promise<FlowOutcome> {
    if (client.native) throw denied();
    return this.step(input, client, async (f, p) => {
      if (p.nextStep !== 'account_selection' || !p.uid) throw denied();
      const uid = p.uid;
      const selection = (await this.webSelection(f, p)).body;
      const method = input.initialLoginMethod!;
      if (selection.creatableRole !== input.role || !(selection.availableMethods as string[]).includes(method))
        throw denied();
      const password = await this.rpc<UidPassword>('uid_password', [uid]);
      if (password.conflicted || (password.record
        ? !(await this.accountsService.verifyWebPassword(input.currentPassword ?? '', password.record))
        : p.intent !== 'role_reauth'))
        throw new UnauthorizedException({ code: 'AUTH_REAUTHENTICATION_REQUIRED', message: 'Confirm your existing sign-in method' });

      return this.database(() => this.prisma.$transaction(async tx => {
        await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtextextended(${uid}::text,5))`;
        const latest = await this.rpc<UidPassword>('uid_password', [uid], tx);
        if (latest.conflicted || latest.record !== password.record) throw denied();
        const candidates = await this.webCandidates(p, tx);
        const roles = await this.rows<WebRole>('web_roles', [uid], tx);
        if (roles.length !== 1 || roles[0].scope !== 'business' || !candidates.some(c => c.account_id === roles[0].id))
          throw denied();
        const roleProof: Payload = { ...p, method: method as AccountLoginMethod };
        const created = await this.rpc<{ id: string }>('provision', [uid, input.role, method,
          method === p.method ? p.identityId : null, password.record, f.id, f.id], tx);
        const candidate = await this.candidate(created.id, roleProof, tx);
        const session = await this.accountsService.open(candidate, undefined, tx);
        const outcome: FlowOutcome = { body: { state: 'authenticated', user: session.user, context: session.context }, session };
        await this.store(f, p, outcome, true, client, tx);
        return outcome;
      }));
    });
  }

  async forgotPassword(
    input: Input,
    client: FlowClientContext,
  ): Promise<FlowOutcome> {
    if (
      Boolean(input.email) === Boolean(input.phone) ||
      !['learner', 'tutor', 'admin', 'super_admin'].includes(input.role ?? '')
    )
      throw this.invalid();
    const kind = input.email ? 'email' : 'phone',
      value =
        input.email?.trim().toLowerCase() ?? normalizeOtpPhone(input.phone!);
    const targets = await this.rows<{
      account_id: string;
      auth_user_id: string;
      credential_revision: string;
    }>('recovery_target', [kind, value, input.role]);
    const target = targets[0];
    const payload: Payload = {
      nextStep: kind === 'email' ? 'email_verification' : 'phone_verification',
      channel: client.native ? 'native' : 'web',
      role: input.role,
      uid: target?.auth_user_id,
      accountId: target?.account_id,
      credentialRevision: target?.credential_revision,
      dummy: !target,
      email: kind === 'email' ? value : undefined,
      phone: kind === 'phone' ? value : undefined,
      codeVerifier: randomBytes(32).toString('base64url'),
    };
    // Same shape and flow lifetime for unknown identities; no authorization can emerge from a dummy flow.
    const request = {
      ...input,
      operationId: input.operationId ?? randomUUID(),
    };
    return this.start(request, 'recovery', payload, client, async (f, p) => {
      // Delivery is durable and asynchronous for ALL targets, so SMTP/OTP timing cannot enumerate accounts.
      await this.rpc('recovery_enqueue', [f.id, f.proof_hash]);
      return {
        body: {
          state: 'verification_required',
          kind: 'recovery',
          purpose: 'recovery',
          flowId: f.id,
          nextStep: p.nextStep,
          message:
            'If this account can be recovered, verification instructions have been sent.',
        },
      };
    });
  }

  async resetPassword(
    input: Input,
    client: FlowClientContext,
  ): Promise<FlowOutcome> {
    this.passwordPolicy(input.newPassword);
    return this.step(input, client, async (f, p) => {
      if (
        f.kind !== 'recovery' ||
        p.dummy ||
        !p.uid ||
        !p.accountId ||
        !p.credentialRevision
      )
        throw denied();
      const temporary = input.recoveryAccessToken
        ? await this.identity.verifyRecoverySession(input.recoveryAccessToken)
        : p.email
          ? await this.identity.verifyEmail({
              tokenHash: input.tokenHash,
              code: input.code,
              codeVerifier: p.codeVerifier,
              type: 'recovery',
            })
          : await this.identity.verifyPhone({
              phone: p.phone!,
              otp: input.otp!,
              type: 'sms',
            });
      let failure: unknown;
      try {
        if (
          temporary.user.id !== p.uid ||
          (p.email
            ? temporary.user.email !== p.email || !temporary.user.emailConfirmed
            : temporary.user.phone !== p.phone ||
              !temporary.user.phoneConfirmed)
        )
          throw denied();
      } catch (error) {
        failure = error;
      }
      try {
        await this.identity.cleanup(temporary);
      } catch (error) {
        if (!failure) failure = error;
      }
      if (failure) throw failure;
      const record = await hashAccountPassword(input.newPassword!);
      return this.database(() =>
        this.prisma.$transaction(async (tx) => {
          await this.rpc(
            'password_reset',
            [
              p.accountId,
              p.uid,
              p.credentialRevision,
              record,
              input.operationId ?? f.id,
              this.operationHash({ password: input.newPassword, flow: f.id }),
              p.email ? 'email_password' : 'phone_password',
              p.email ?? p.phone,
            ],
            tx,
          );
          const outcome: FlowOutcome = { body: { state: 'password_changed' } };
          await this.store(f, p, outcome, true, client, tx);
          return outcome;
        }),
      );
    });
  }

  async createAccount(
    input: Input,
    client: FlowClientContext,
  ): Promise<FlowOutcome> {
    const actor = this.actor(client),
      method = input.initialLoginMethod;
    if (
      !['learner', 'tutor'].includes(actor.role) ||
      !['learner', 'tutor'].includes(input.role ?? '') ||
      actor.role === input.role ||
      !['email_password', 'phone_password', 'google'].includes(method ?? '')
    )
      throw this.invalid();
    await this.reauthenticate(actor, input.currentPassword);
    const password = await this.rpc<UidPassword>('uid_password', [actor.authUserId]);
    if (password.conflicted || (method !== 'google' && !password.record))
      throw conflict('AUTH_UID_PASSWORD_REQUIRED');
    if (method === 'google' && actor.loginMethod !== 'google')
      throw new ForbiddenException({
        code: 'AUTH_PROVIDER_REAUTH_REQUIRED',
        message: 'Sign in with Google before creating a Google account grant',
      });
    const facts = await this.facts(actor.authUserId);
    const identity =
      method === 'google'
        ? await this.rpc<{ provider_identity_id: string }>('session_identity', [
            actor.sessionId,
          ])
        : undefined;
    const p: Payload = {
      channel: client.native ? 'native' : 'web',
      nextStep: facts?.phone_confirmed ? 'ready_to_complete' : 'phone_required',
      role: input.role,
      uid: actor.authUserId,
      accountId: actor.userId,
      sourceSession: actor.sessionId,
      method: method as AccountLoginMethod,
      identityId: identity?.provider_identity_id,
      passwordRecord: password.record ?? undefined,
    };
    const outcome = await this.start(
      input,
      'signup',
      p,
      client,
      async (f, payload) => this.pending(f, payload),
    );
    if (p.nextStep === 'ready_to_complete')
      return this.complete(
        { flowId: input.operationId },
        { ...client, proof: outcome.flow!.nonce },
      );
    return outcome;
  }

  async accounts(principal: AuthPrincipal): Promise<Record<string, unknown>> {
    return this.rpc('accounts', [principal.sessionId]);
  }
  async methods(principal: AuthPrincipal): Promise<Record<string, unknown>> {
    return this.rpc('methods', [principal.sessionId]);
  }

  async linkMethod(
    method: string,
    input: Input,
    client: FlowClientContext,
  ): Promise<FlowOutcome> {
    const actor = this.actor(client);
    if (!['email_password', 'phone_password'].includes(method))
      throw this.invalid();
    const password = await this.reauthenticate(
      actor,
      input.currentPassword,
      true,
    );
    if (!password) this.passwordPolicy(input.password);
    const record = !password
      ? await hashAccountPassword(input.password!)
      : null;
    return this.database(() =>
      this.prisma.$transaction(async (tx) => {
        await this.rpc(
          'grant_link',
          [
            actor.sessionId,
            method,
            null,
            record,
            input.operationId,
            this.operationHash({ method, password: input.password }),
          ],
          tx,
        );
        return this.replaceSourceSession(
          actor.userId,
          actor.grantId!,
          actor.sessionId,
          tx,
        );
      }),
    );
  }
  async unlinkMethod(
    method: string,
    input: Input,
    principal: AuthPrincipal,
  ): Promise<FlowOutcome> {
    if (
      !['email_password', 'phone_password', 'google', 'facebook'].includes(
        method,
      )
    )
      throw this.invalid();
    const body = await this.rpc<Record<string, unknown>>('grant_unlink', [
      principal.sessionId,
      method,
      input.operationId,
      this.operationHash({ unlink: method }),
    ]);
    return {
      body:
        principal.loginMethod === method
          ? { state: 'reauthentication_required' }
          : body,
    };
  }
  async contactsAdd(
    input: Input,
    principal: AuthPrincipal,
  ): Promise<FlowOutcome> {
    if (!['email', 'phone'].includes(input.kind ?? '')) throw this.invalid();
    const value =
      input.kind === 'email'
        ? input.value?.trim().toLowerCase()
        : normalizeOtpPhone(input.value!);
    if (!value || (input.kind === 'email' && !isEmail(value)))
      throw this.invalid();
    return {
      body: await this.rpc('contact_mutate', [
        principal.sessionId,
        input.kind,
        value,
        null,
        input.operationId,
        this.operationHash({ kind: input.kind, value }),
      ]),
    };
  }
  async contactsRemove(
    input: Input,
    principal: AuthPrincipal,
  ): Promise<FlowOutcome> {
    return {
      body: await this.rpc('contact_mutate', [
        principal.sessionId,
        null,
        null,
        input.id,
        input.operationId,
        this.operationHash({ remove: input.id }),
      ]),
    };
  }

  async primaryStart(
    input: Input,
    client: FlowClientContext,
  ): Promise<FlowOutcome> {
    const actor = this.actor(client);
    await this.reauthenticate(actor, input.currentPassword);
    if (!['email', 'phone'].includes(input.kind ?? '')) throw this.invalid();
    const value =
      input.kind === 'email'
        ? input.value?.trim().toLowerCase()
        : normalizeOtpPhone(input.value!);
    if (!value || (input.kind === 'email' && !isEmail(value)))
      throw this.invalid();
    const [existing] = await this.rows<IdentityFacts>('identity_facts', [null, input.kind, value]);
    if (existing && existing.auth_user_id !== actor.authUserId)
      throw conflict(input.kind === 'email' ? 'AUTH_PRIMARY_EMAIL_EXISTS' : 'AUTH_PRIMARY_PHONE_EXISTS');
    const payload: Payload = {
      kind: input.kind as 'email' | 'phone',
      value,
      uid: actor.authUserId,
      accountId: actor.userId,
      sourceSession: actor.sessionId,
      channel: client.native ? 'native' : 'web',
      nextStep: 'role_consents',
      codeVerifier: randomBytes(32).toString('base64url'),
    };
    return this.start(input, 'primary', payload, client, async (f, p) =>
      this.continuePrimary(f, p, actor),
    );
  }
  async primaryConsent(
    input: Input,
    client: FlowClientContext,
  ): Promise<FlowOutcome> {
    const actor = this.actor(client);
    await this.reauthenticate(actor, input.currentPassword);
    return this.step(input, client, async (f, p) => {
      if (
        f.kind !== 'primary' ||
        p.nextStep !== 'role_consents'
      )
        throw denied();
      if (p.uid !== actor.authUserId)
        throw new ForbiddenException('Account is not available for this operation');
      return this.continuePrimary(f, p, actor);
    });
  }
  async primaryVerify(
    input: Input,
    client: FlowClientContext,
  ): Promise<FlowOutcome> {
    return this.step(input, client, async (f, p) => {
      if (
        f.kind !== 'primary' ||
        !p.uid ||
        !p.kind ||
        !['phone_verification', 'email_verification'].includes(p.nextStep)
      )
        throw denied();
      if (p.verificationTarget === 'current_phone') {
        const bridge = await this.identity.verifyPhone({
          phone: p.phone!,
          otp: input.otp!,
          type: 'sms',
        });
        if (
          bridge.user.id !== p.uid ||
          bridge.user.phone !== p.phone ||
          !bridge.user.phoneConfirmed
        ) {
          await this.identity.cleanup(bridge);
          throw denied();
        }
        p.bridge = bridge;
        await this.identity.requestPrimaryChange(
          bridge,
          p.kind,
          p.value!,
          this.redirect(f.id, p.channel),
          p.codeVerifier,
        );
        p.verificationTarget = 'new_primary';
        p.nextStep =
          p.kind === 'email' ? 'email_verification' : 'phone_verification';
        return this.pending(f, p);
      }
      const proof =
        p.kind === 'email'
          ? await this.identity.verifyEmail({
              tokenHash: input.tokenHash,
              code: input.code,
              codeVerifier: p.codeVerifier,
              type: 'email_change',
            })
          : await this.identity.verifyPhone({
              phone: p.value!,
              otp: input.otp!,
              type: 'phone_change',
            });
      let failure: unknown;
      try {
        if (
          proof.user.id !== p.uid ||
          (p.kind === 'email' ? proof.user.email : proof.user.phone) !== p.value
        )
          throw denied();
      } catch (error) {
        failure = error;
      }
      try {
        await this.identity.cleanup(proof);
        if (p.bridge) await this.identity.cleanup(p.bridge);
      } catch (error) {
        if (!failure) failure = error;
      }
      if (failure) throw failure;
      p.bridge = undefined;
      return { body: { state: 'primary_updated' } };
    });
  }

  private async continuePrimary(
    f: FlowRow,
    p: Payload,
    actor: AuthPrincipal,
  ): Promise<FlowOutcome> {
    const consent = await this.rpc<{
      requiredAccounts: Array<{ id: string; role: string }>;
    }>('primary_consent', [f.id, actor.sessionId, p.kind, p.value]);
    p.requiredAccounts = consent.requiredAccounts;
    if (p.requiredAccounts.length)
      return {
        body: {
          state: 'waiting_role_consents',
          kind: 'primary',
          flowId: f.id,
          nextStep: 'role_consents',
          requiredAccounts: p.requiredAccounts,
        },
      };
    const facts = await this.facts(p.uid!);
    if (!facts?.email_confirmed) {
      if (!facts?.phone || !facts.phone_confirmed) throw denied();
      await this.identity.sendRecoveryPhone(facts.phone);
      p.phone = facts.phone;
      p.verificationTarget = 'current_phone';
      p.nextStep = 'phone_verification';
      return this.pending(f, p);
    }
    p.bridge = await this.bridge(p.uid!);
    await this.identity.requestPrimaryChange(
      p.bridge,
      p.kind!,
      p.value!,
      this.redirect(f.id, p.channel),
      p.codeVerifier,
    );
    p.verificationTarget = 'new_primary';
    p.nextStep =
      p.kind === 'email' ? 'email_verification' : 'phone_verification';
    return this.pending(f, p);
  }
  private async reauthenticate(
    actor: AuthPrincipal,
    password?: string,
    allowNoPassword = false,
  ): Promise<boolean> {
    const rows = await this.rows<{ password_record: string | null }>(
      'session_password',
      [actor.sessionId],
    );
    if (!rows[0]) throw denied();
    const record = rows[0].password_record;
    if (!record) return false;
    if (
      allowNoPassword &&
      actor.loginMethod !== 'email_password' &&
      actor.loginMethod !== 'phone_password' &&
      !password
    )
      return true;
    if (!(await verifyAccountPassword(password ?? '', record)).valid)
      throw new UnauthorizedException({
        code: 'AUTH_REAUTHENTICATION_REQUIRED',
        message: 'Confirm the current account password',
      });
    return true;
  }
  private async bridge(uid: string): Promise<TemporaryIdentitySession> {
    const lease = randomUUID();
    await this.rpc('identity_lease', [uid, lease, false]);
    let failure: unknown;
    let result: TemporaryIdentitySession | undefined;
    try {
      const facts = await this.facts(uid);
      if (!facts?.email || !facts.email_confirmed)
        throw new ForbiddenException({
          code: 'AUTH_EMAIL_VERIFICATION_REQUIRED',
          message: 'A verified email is required for this identity operation',
        });
      await this.rpc('bridge_permit', [uid, lease, facts.email]);
      result = await this.identity.bridgeEmail(uid, facts.email, lease);
    } catch (error) {
      failure = error;
    }
    try {
      await this.rpc('identity_lease', [uid, lease, true]);
    } catch (error) {
      if (!failure) failure = error;
    }
    if (failure) {
      if (result)
        try {
          await this.identity.cleanup(result);
        } catch {
          /* Preserve original failure. */
        }
      throw failure;
    }
    return result!;
  }
  /** Bounded durable delivery. A timeout is uncertain, never an invitation to resend automatically. */
  async dispatchRecovery(): Promise<void> {
    if (this.dispatching) return;
    this.dispatching = true;
    try {
      for (let count = 0; count < 2; count++) {
        const item = await this.rpc<{ flow: FlowRow; claimId: string } | null>(
          'recovery_dispatch_claim',
          [],
        );
        if (!item) break;
        let accepted = false;
        try {
          const p = this.unpack(item.flow);
          if (!p.dummy) {
            if (p.email)
              await this.identity.sendRecoveryEmail(
                p.email,
                p.codeVerifier!,
                this.redirect(item.flow.id, p.channel),
              );
            else await this.identity.sendRecoveryPhone(p.phone!);
          }
          accepted = true;
        } catch {
          this.logger.warn({ code: 'AUTH_RECOVERY_DELIVERY_UNCONFIRMED' });
        }
        await this.rpc('recovery_dispatch_finish', [
          item.flow.id,
          item.claimId,
          accepted,
        ]);
      }
    } catch {
      this.logger.warn({ code: 'AUTH_RECOVERY_DISPATCH_UNAVAILABLE' });
    } finally {
      this.dispatching = false;
    }
  }
  private async facts(uid: string) {
    return (
      await this.rows<IdentityFacts>('identity_facts', [uid, null, null])
    )[0];
  }
  private async oauthCandidates(p: Payload, db: DB = this.prisma) {
    return this.rows<PasswordCandidate>(
      'oauth_candidates',
      [p.uid, p.identityId, p.method],
      db,
    );
  }
  private async candidate(
    account: string,
    p: Payload,
    db: DB,
  ): Promise<PasswordCandidate> {
    const candidates =
      p.method === 'google' || p.method === 'facebook'
        ? await this.oauthCandidates(p, db)
        : await this.rows<PasswordCandidate>(
            'password_candidates',
            [
              p.method,
              p.method === 'email_password'
                ? (
                    await this.rows<IdentityFacts>(
                      'identity_facts',
                      [p.uid, null, null],
                      db,
                    )
                  )[0].email
                : (
                    await this.rows<IdentityFacts>(
                      'identity_facts',
                      [p.uid, null, null],
                      db,
                    )
                  )[0].phone,
            ],
            db,
          );
    const candidate = candidates.find((c) => c.account_id === account);
    if (!candidate) throw denied();
    return candidate;
  }
  private async loginFromFlow(
    f: FlowRow,
    p: Payload,
    candidate: PasswordCandidate,
    client: FlowClientContext,
  ): Promise<FlowOutcome> {
    return this.database(() =>
      this.prisma.$transaction(async (tx) => {
        const session = await this.accountsService.open(
          candidate,
          undefined,
          tx,
        );
        const outcome: FlowOutcome = {
          body: {
            state: 'authenticated',
            user: session.user,
            context: session.context,
          },
          session,
        };
        await this.store(f, p, outcome, true, client, tx);
        return outcome;
      }, { maxWait: 5000, timeout: 15000 }),
    );
  }
  private async replaceSourceSession(
    accountId: string,
    grantId: string,
    source: string,
    tx: Prisma.TransactionClient,
    f?: FlowRow,
    p?: Payload,
    client?: FlowClientContext,
  ): Promise<FlowOutcome> {
    const candidate = (
      await this.rows<PasswordCandidate>(
        'account_candidate',
        [accountId, grantId],
        tx,
      )
    )[0];
    if (!candidate) throw denied();
    const session = await this.accountsService.open(candidate, undefined, tx);
    await this.rpc('session_revoke', [accountId, source, false, null], tx);
    const outcome: FlowOutcome = {
      body: {
        state: 'authenticated',
        user: session.user,
        context: session.context,
      },
      session,
    };
    if (f && p && client) await this.store(f, p, outcome, true, client, tx);
    return outcome;
  }
  private async revalidateSource(f: FlowRow, p: Payload) {
    const rows = await this.rows<{ account_id: string; auth_user_id: string }>(
      'session_lookup',
      [p.sourceSession],
    );
    if (
      !rows[0] ||
      rows[0].account_id !== f.account_id ||
      rows[0].auth_user_id !== p.uid
    )
      throw denied();
  }
  private actor(client: FlowClientContext) {
    if (!client.principal) throw denied();
    return client.principal;
  }
  private passwordPolicy(value: unknown): asserts value is string {
    if (
      typeof value !== 'string' ||
      value.length < 12 ||
      value.length > 128 ||
      Buffer.byteLength(value, 'utf8') > 512
    )
      throw new BadRequestException({
        code: 'AUTH_PASSWORD_POLICY',
        message: 'Password must contain 12 to 128 characters',
      });
  }
  private redirect(id: string, channel: 'native' | 'web') {
    const redirect =
      channel === 'native'
        ? new URL('tutornearme://auth/callback')
        : new URL('/auth/callback', this.origin);
    redirect.searchParams.set('flow', id);
    return redirect.toString();
  }
  private pending(f: FlowRow, p: Payload): FlowOutcome {
    return {
      body: {
        state:
          p.nextStep === 'role_required'
            ? 'onboarding_required'
            : 'verification_required',
        flowId: f.id,
        kind: f.kind,
        purpose: f.kind,
        nextStep: p.nextStep,
        role: p.role,
        ...(p.verificationTarget
          ? { verificationTarget: p.verificationTarget }
          : {}),
        ...(p.requiredAccounts ? { requiredAccounts: p.requiredAccounts } : {}),
      },
    };
  }
  private async start(
    input: Input,
    kind: string,
    p: Payload,
    client: FlowClientContext,
    work: (f: FlowRow, p: Payload) => Promise<FlowOutcome>,
  ): Promise<FlowOutcome> {
    if (!input.operationId || !uuid.test(input.operationId))
      throw this.invalid();
    const nonce = client.proof ?? randomBytes(32).toString('base64url');
    const actor = client.principal;
    const f = await this.rpc<FlowRow>('flow_create', [
      input.operationId,
      kind,
      this.proof(nonce),
      this.operationHash(input),
      this.seal(p, input.operationId, kind),
      actor?.userId ?? null,
      actor?.sessionId ?? null,
    ]);
    if (f.result_ciphertext)
      return { ...(await this.result(f)), flow: { id: f.id, nonce } };
    const context = { ...client, proof: nonce };
    const outcome = await this.step({ flowId: f.id }, context, work);
    return { ...outcome, flow: { id: f.id, nonce } };
  }
  private async step(
    input: Input,
    client: FlowClientContext,
    work: (f: FlowRow, p: Payload) => Promise<FlowOutcome>,
  ): Promise<FlowOutcome> {
    if (!input.flowId || !uuid.test(input.flowId)) throw denied();
    const proof = this.proof(client.proof),
      f = await this.rpc<FlowRow>('flow_claim', [
        input.flowId,
        proof,
        this.operationHash(input),
      ]);
    if (f.state === 'complete') return this.result(f);
    const p = this.unpack(f);
    try {
      const outcome = await work(f, p);
      // Work that atomically stores a session/password receipt has already completed the claim.
      const current = await this.read(f.id, client);
      if (current.state === 'processing')
        await this.store(
          f,
          p,
          outcome,
          [
            'linked',
            'unlinked',
            'primary_updated',
            'password_changed',
          ].includes(String(outcome.body.state)),
          client,
        );
      return outcome;
    } catch (error) {
      // Known local/provider validation failures may retry. Uncertain network/commit outcomes cannot reuse a consumed code.
      if (
        error instanceof HttpException &&
        [400, 401, 403, 404, 409, 422, 429].includes(error.getStatus())
      ) {
        try {
          await this.store(f, p, undefined, false, client);
        } catch {
          /* Preserve the actual failure; no success fallback. */
        }
      }
      throw error;
    }
  }
  private async read(id: string, client: FlowClientContext) {
    if (!uuid.test(id)) throw denied();
    return this.rpc<FlowRow>('flow_read', [id, this.proof(client.proof)]);
  }
  private async store(
    f: FlowRow,
    p: Payload,
    outcome: FlowOutcome | undefined,
    done: boolean,
    client: FlowClientContext,
    db: DB = this.prisma,
  ) {
    await this.rpc(
      'flow_store',
      [
        f.id,
        this.proof(client.proof),
        f.claim_id,
        this.seal(p, f.id, f.kind),
        outcome ? this.seal(outcome, f.id, f.kind) : null,
        p.uid ?? null,
        done,
      ],
      db,
    );
  }
  private async result(f: FlowRow): Promise<FlowOutcome> {
    if (!f.result_ciphertext) throw denied();
    const outcome = this.unseal<FlowOutcome>(f.result_ciphertext, f.id, f.kind);
    if (outcome.session)
      await this.accountsService.authenticate(
        outcome.session.tokens.accessToken,
        outcome.session.context,
      );
    return outcome;
  }
  private unpack(f: FlowRow) {
    return this.unseal<Payload>(f.payload_ciphertext, f.id, f.kind);
  }
  private proof(value?: string) {
    if (!value || !/^[A-Za-z0-9_-]{43}$/.test(value)) throw denied();
    return digest(value);
  }
  private operationHash(value: unknown) {
    const input = value as Record<string, unknown>;
    const canonical = Object.fromEntries(
      Object.keys(input)
        .filter((key) => key !== 'flowNonce')
        .sort()
        .map((key) => [key, input[key]]),
    );
    return createHmac('sha256', this.key)
      .update(JSON.stringify(canonical))
      .digest('hex');
  }
  private seal(value: unknown, id: string, kind: string) {
    const nonce = randomBytes(12),
      cipher = createCipheriv('aes-256-gcm', this.key, nonce);
    cipher.setAAD(Buffer.from(`${id}:${kind}`));
    const ciphertext = Buffer.concat([
      cipher.update(JSON.stringify(value), 'utf8'),
      cipher.final(),
    ]);
    return Buffer.concat([nonce, ciphertext, cipher.getAuthTag()]).toString(
      'base64url',
    );
  }
  private unseal<T>(value: string, id: string, kind: string): T {
    try {
      const bytes = Buffer.from(value, 'base64url');
      if (bytes.length < 29 || bytes.toString('base64url') !== value)
        throw new Error();
      const decipher = createDecipheriv(
        'aes-256-gcm',
        this.key,
        bytes.subarray(0, 12),
      );
      decipher.setAAD(Buffer.from(`${id}:${kind}`));
      decipher.setAuthTag(bytes.subarray(-16));
      return JSON.parse(
        Buffer.concat([
          decipher.update(bytes.subarray(12, -16)),
          decipher.final(),
        ]).toString('utf8'),
      ) as T;
    } catch {
      throw this.unavailable();
    }
  }
  private async rpc<T = Record<string, unknown>>(
    name: string,
    args: unknown[],
    db: DB = this.prisma,
  ): Promise<T> {
    const call = this.call(name, args);
    const rows = await this.database(() =>
      db.$queryRawUnsafe<Array<{ result: T }>>(
        `SELECT ${call} AS result`,
        ...args,
      ),
    );
    if (!rows[0]) throw this.unavailable();
    return rows[0].result;
  }
  private async rows<T>(
    name: string,
    args: unknown[],
    db: DB = this.prisma,
  ): Promise<T[]> {
    return this.database(() =>
      db.$queryRawUnsafe<T[]>(
        `SELECT * FROM ${this.call(name, args)}`,
        ...args,
      ),
    );
  }
  private call(name: string, args: unknown[]) {
    const types = signatures[name];
    if (!types || types.length !== args.length) throw this.unavailable();
    return `tnm_private.auth_v5_${name}(${types.map((type, i) => `$${i + 1}::${type}`).join(',')})`;
  }
  private async database<T>(work: () => Promise<T>): Promise<T> {
    try {
      return await work();
    } catch (error) {
      if (error instanceof HttpException) throw error;
      switch (databaseErrorCode(error)) {
        case 'TA001':
          throw denied();
        case 'TA004':
          throw this.invalid();
        case 'TA403':
          throw new ForbiddenException({
            code: 'AUTH_VERIFICATION_REQUIRED',
            message: 'Required identity verification is incomplete',
          });
        case 'TA404':
          throw new NotFoundException({
            code: 'AUTH_RESOURCE_NOT_FOUND',
            message: 'Authentication resource not found',
          });
        case 'TA409':
          throw conflict();
        case 'TA423':
          throw new ConflictException({
            code: 'AUTH_ONBOARDING_PRIMARY_IN_USE',
            message: 'Activate the role that uses this credential before changing its primary identifier',
          });
        case 'TA429':
          throw new HttpException(
            {
              code: 'AUTH_RATE_LIMITED',
              message: 'Too many authentication requests',
            },
            429,
          );
        default:
          throw new ServiceUnavailableException(
            {
              code: 'AUTH_FLOW_UNAVAILABLE',
              message: 'Authentication operation temporarily unavailable',
            },
            { cause: error },
          );
      }
    }
  }
  private invalid() {
    return new BadRequestException({
      code: 'AUTH_INVALID_INPUT',
      message: 'Invalid authentication input',
    });
  }
  private unavailable() {
    return new ServiceUnavailableException({
      code: 'AUTH_FLOW_UNAVAILABLE',
      message: 'Authentication operation temporarily unavailable',
    });
  }
}
