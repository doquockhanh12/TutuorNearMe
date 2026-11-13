import { randomUUID } from 'node:crypto';
import {
  ConflictException,
  ForbiddenException,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { describe, expect, it, vi } from 'vitest';
import { AuthFlowService } from './auth-flow.service.js';
import type { AccountSessionService } from './account-session.service.js';
import type { IdentityProviderGateway } from './identity-provider.gateway.js';
import type {
  IdentitySessionGateway,
  TemporaryIdentitySession,
} from './identity-session.gateway.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import type { AuthPrincipal } from './supabase-auth.guard.js';

const uid = '11111111-1111-4111-8111-111111111111',
  sid = '22222222-2222-4222-8222-222222222222';
const account = '33333333-3333-4333-8333-333333333333',
  sibling = '44444444-4444-4444-8444-444444444444';
const providerId = '55555555-5555-4555-8555-555555555555';
const actor: AuthPrincipal = {
  userId: account,
  authUserId: uid,
  sessionId: sid,
  role: 'learner',
  context: sid,
  grantId: providerId,
  loginMethod: 'google',
  credentialRevision: '1',
  grantRevision: '1',
  expiresAt: 4102444800,
};
const password = 'new-role-password-strong';
interface FlowRow {
  id: string;
  kind: string;
  proof_hash: string;
  operation_hash: string;
  account_id: string | null;
  source_session_id: string | null;
  auth_user_id: string | null;
  state: string;
  claim_id: string | null;
  payload_ciphertext: string;
  result_ciphertext: string | null;
  request_hash?: string | null;
  completion_hash?: string | null;
}
function fixture(extraConfig: Record<string, string> = {}) {
  let existingEmailIdentity = false;
  const flows = new Map<string, FlowRow>();
  const queue: string[] = [];
  const facts = {
    auth_user_id: uid,
    email: 'owner@example.test',
    phone: '+12025550177',
    email_confirmed: true,
    phone_confirmed: false,
    account_count: 0,
  };
  const target = {
    account_id: account,
    auth_user_id: uid,
    credential_revision: '1',
  };
  const temporary: TemporaryIdentitySession = {
    accessToken: 'temporary-identity-secret',
    refreshToken: 'temporary-refresh-secret',
    identity: { authUserId: uid, sessionId: sid, expiresAt: 4102444800 },
    user: {
      id: uid,
      email: facts.email,
      phone: facts.phone,
      emailConfirmed: true,
      phoneConfirmed: true,
    },
  };
  const identities = {
    signupEmail: vi.fn().mockResolvedValue({ authUserId: uid }),
    signupPhone: vi.fn().mockResolvedValue({ authUserId: uid }),
    sendRecoveryEmail: vi.fn().mockResolvedValue(undefined),
    sendRecoveryPhone: vi.fn().mockResolvedValue(undefined),
    verifyEmail: vi.fn().mockResolvedValue(temporary),
    verifyPhone: vi.fn().mockResolvedValue(temporary),
    verifyRecoverySession: vi.fn().mockResolvedValue(temporary),
    cleanup: vi.fn().mockResolvedValue(undefined),
    requestPrimaryChange: vi.fn().mockResolvedValue(undefined),
    bridgeEmail: vi.fn().mockResolvedValue(temporary),
  };
  const authorization = {
    authorizationUrl:
      'https://gxplhjprdiomwdrmjwge.supabase.co/auth/v1/authorize',
    codeVerifier: 'server-pkce-secret',
    redirectTo: 'http://localhost:5173/auth/callback',
  };
  const providerProof = {
    authUserId: uid,
    method: 'google',
    providerIdentityId: providerId,
    providerSubject: 'external-subject',
  };
  const providers = {
    startGoogle: vi.fn().mockResolvedValue(authorization),
    startFacebook: vi.fn().mockResolvedValue(authorization),
    verifyGoogleCode: vi.fn().mockResolvedValue(providerProof),
    verifyFacebookCode: vi
      .fn()
      .mockResolvedValue({ ...providerProof, method: 'facebook' }),
  };
  const session = {
    state: 'authenticated' as const,
    user: { id: account, role: 'learner' },
    context: { accountId: account, context: sid },
    tokens: {
      accessToken: 'application-access',
      refreshToken: `${sid}.${'a'.repeat(43)}`,
      expiresIn: 900,
    },
  };
  const accounts = {
    open: vi.fn().mockResolvedValue(session),
    authenticate: vi.fn().mockResolvedValue({ accountId: account }),
  };
  let eligible = true,
    sourceActive = true;
  const passwordRecords = new Map([
    [account, 'old-target-record'],
    [sibling, 'untouched-sibling-record'],
  ]);
  const calls: Array<{ name: string; args: unknown[] }> = [];
  const failure = new Map<string, Error>();
  const candidate = {
    account_id: account,
    auth_user_id: uid,
    role: 'learner',
    password_record: 'unused',
    credential_revision: '1',
    grant_id: providerId,
    grant_revision: '1',
    method: 'google',
  };
  let candidates: Array<typeof candidate> = [];
  let afterStore: (() => void) | undefined;
  const query = vi.fn(async (sql: string, ...args: unknown[]) => {
    const name = /tnm_private\.auth_v5_([a-z_]+)\(/.exec(sql)?.[1];
    if (!name) throw new Error('Unexpected test query');
    calls.push({ name, args });
    if (failure.has(name)) throw failure.get(name);
    const scalar = (result: unknown) => [{ result }];
    if (name === 'identity_facts')
      return args[0] === null && !existingEmailIdentity ? [] : [{ ...facts }];
    if (name === 'recovery_target') return eligible ? [target] : [];
    if (name === 'session_password')
      return sourceActive
        ? [
            {
              account_id: account,
              password_record: null,
              credential_revision: '1',
            },
          ]
        : [];
    if (name === 'session_lookup')
      return sourceActive ? [{ account_id: account, auth_user_id: uid }] : [];
    if (name === 'oauth_candidates' || name === 'password_candidates')
      return candidates;
    if (name === 'flow_create') {
      const [
        id,
        kind,
        proofHash,
        operationHash,
        ciphertext,
        accountId,
        sourceSession,
      ] = args as [
        string,
        string,
        string,
        string,
        string,
        string | null,
        string | null,
      ];
      const existing = flows.get(id);
      if (existing) {
        if (
          existing.proof_hash !== proofHash ||
          existing.operation_hash !== operationHash
        )
          throw new ConflictException();
        return scalar({ ...existing });
      }
      const row: FlowRow = {
        id,
        kind,
        proof_hash: proofHash,
        operation_hash: operationHash,
        account_id: accountId,
        source_session_id: sourceSession,
        auth_user_id: null,
        state: 'open',
        claim_id: null,
        payload_ciphertext: ciphertext,
        result_ciphertext: null,
      };
      flows.set(id, row);
      return scalar({ ...row });
    }
    if (name === 'flow_read' || name === 'flow_claim') {
      const row = flows.get(args[0] as string);
      if (!row || row.proof_hash !== args[1]) throw new UnauthorizedException();
      if (name === 'flow_claim') {
        if (row.state === 'complete') {
          if (row.completion_hash !== args[2]) throw new ConflictException();
        } else {
          if (row.state !== 'open') throw new ConflictException();
          row.state = 'processing';
          row.claim_id = randomUUID();
          row.request_hash = args[2] as string;
        }
      }
      return scalar({ ...row });
    }
    if (name === 'flow_store') {
      const row = flows.get(args[0] as string);
      if (!row || row.proof_hash !== args[1] || row.claim_id !== args[2])
        throw new UnauthorizedException();
      row.payload_ciphertext = args[3] as string;
      row.result_ciphertext = args[4] as string | null;
      row.auth_user_id = args[5] as string | null;
      row.state = args[6] ? 'complete' : 'open';
      row.completion_hash = args[6] ? row.request_hash : null;
      afterStore?.();
      return scalar({ ...row });
    }
    if (name === 'password_reset') {
      passwordRecords.set(args[0] as string, args[3] as string);
      return scalar({ state: 'password_changed' });
    }
    if (name === 'recovery_enqueue') {
      queue.push(args[0] as string);
      return scalar({ queued: true });
    }
    if (name === 'recovery_dispatch_claim') {
      const id = queue.shift();
      return scalar(
        id ? { flow: { ...flows.get(id)! }, claimId: randomUUID() } : null,
      );
    }
    if (name === 'recovery_dispatch_finish') return scalar({ finished: true });
    if (name === 'primary_consent') return scalar({ requiredAccounts: [] });
    if (name === 'provision') return scalar({ id: account, role: 'learner' });
    if (name === 'session_identity')
      return scalar({ provider_identity_id: providerId });
    if (name === 'grant_link') return scalar({ state: 'linked' });
    return scalar({});
  });
  const db = {
    $queryRawUnsafe: query,
    $transaction: vi.fn(async (work: (tx: unknown) => Promise<unknown>) => {
      const snapshot = structuredClone([...flows]),
        pw = structuredClone([...passwordRecords]);
      try {
        return await work(db);
      } catch (error) {
        flows.clear();
        for (const [id, row] of snapshot) flows.set(id, row);
        passwordRecords.clear();
        for (const [id, p] of pw) passwordRecords.set(id, p);
        throw error;
      }
    }),
  };
  const service = new AuthFlowService(
    db as unknown as PrismaService,
    accounts as unknown as AccountSessionService,
    identities as unknown as IdentitySessionGateway,
    providers as unknown as IdentityProviderGateway,
    new ConfigService({
      NODE_ENV: 'development',
      FRONTEND_URL: 'http://localhost:5173',
      CSRF_HMAC_KEY: Buffer.alloc(32, 7).toString('base64url'),
      ...extraConfig,
    }),
  );
  const recovery = () =>
    service.forgotPassword(
      { email: facts.email, role: 'learner' },
      { native: false },
    );
  return {
    service,
    flows,
    facts,
    identities,
    providers,
    temporary,
    accounts,
    calls,
    failure,
    db,
    passwordRecords,
    recovery,
    existingEmail: () => {
      existingEmailIdentity = true;
    },
    eligible: (value: boolean) => {
      eligible = value;
    },
    sourceActive: (value: boolean) => {
      sourceActive = value;
    },
    candidates: (value: typeof candidates) => {
      candidates = value;
    },
    afterStore: (callback: () => void) => {
      afterStore = callback;
    },
  };
}

describe('Auth V5 durable flows (provider/DB adapters mocked, not Cloud E2E)', () => {
  function phoneLinkFixture() {
    const f = fixture();
    f.facts.email = '';
    f.facts.email_confirmed = false;
    f.facts.phone_confirmed = true;
    f.facts.account_count = 1;
    f.temporary.user.email = null;
    return f;
  }
  it.each(['google', 'facebook'])(
    'links %s on a phone-only UID through a fresh exact phone proof without requiring a primary email',
    async (provider) => {
      const f = phoneLinkFixture(),
        input = { intent: 'link', operationId: randomUUID() };
      const started = await f.service.providerStart(provider, input, {
        native: true,
        principal: actor,
      });
      expect(started.body).toMatchObject({
        kind: 'oauth',
        nextStep: 'phone_verification',
        verificationTarget: 'current_phone',
      });
      expect(f.identities.sendRecoveryPhone).toHaveBeenCalledExactlyOnceWith(
        f.facts.phone,
      );
      expect(f.identities.bridgeEmail).not.toHaveBeenCalled();
      expect(f.providers.startGoogle).not.toHaveBeenCalled();
      expect(f.providers.startFacebook).not.toHaveBeenCalled();
      const proof = { flowId: started.flow!.id, otp: '123456' },
        client = { native: true, proof: started.flow!.nonce };
      const linked = await f.service.verify(proof, client);
      expect(linked.body).toMatchObject({
        authorizationUrl: expect.any(String),
        flowId: started.flow!.id,
      });
      const start =
        provider === 'google'
          ? f.providers.startGoogle
          : f.providers.startFacebook;
      expect(start).toHaveBeenCalledExactlyOnceWith(
        started.flow!.id,
        'native',
        f.temporary.accessToken,
      );
      expect(f.identities.verifyPhone).toHaveBeenCalledExactlyOnceWith({
        phone: f.facts.phone,
        otp: '123456',
        type: 'sms',
      });
      expect(f.accounts.open).not.toHaveBeenCalled();
      expect(
        f.calls.some((c) => c.name === 'grant_link' || c.name === 'provision'),
      ).toBe(false);
      const retry = await f.service.verify(proof, client);
      expect(retry.body).toEqual(linked.body);
      expect(start).toHaveBeenCalledOnce();
      expect(f.identities.verifyPhone).toHaveBeenCalledOnce();
    },
  );
  it('replays a phone-link start receipt without sending duplicate SMS', async () => {
    const f = phoneLinkFixture(),
      input = { intent: 'link', operationId: randomUUID() };
    const a = await f.service.providerStart('google', input, {
      native: true,
      principal: actor,
    });
    const b = await f.service.providerStart('google', input, {
      native: true,
      principal: actor,
      proof: a.flow!.nonce,
    });
    expect(b.body).toEqual(a.body);
    expect(f.identities.sendRecoveryPhone).toHaveBeenCalledOnce();
  });
  it.each(['wrong_uid', 'wrong_phone', 'unconfirmed', 'revoked_source'])(
    'rejects %s phone-link proof and retires the temporary upstream session',
    async (mode) => {
      const f = phoneLinkFixture();
      const started = await f.service.providerStart(
        'google',
        { intent: 'link', operationId: randomUUID() },
        { native: true, principal: actor },
      );
      if (mode === 'wrong_uid') f.temporary.user.id = sibling;
      if (mode === 'wrong_phone') f.temporary.user.phone = '+12025550178';
      if (mode === 'unconfirmed') f.temporary.user.phoneConfirmed = false;
      if (mode === 'revoked_source')
        f.identities.verifyPhone.mockImplementationOnce(async () => {
          f.sourceActive(false);
          return f.temporary;
        });
      await expect(
        f.service.verify(
          { flowId: started.flow!.id, otp: '123456' },
          { native: true, proof: started.flow!.nonce },
        ),
      ).rejects.toMatchObject({ status: 401 });
      expect(f.identities.cleanup).toHaveBeenCalledExactlyOnceWith(f.temporary);
      expect(f.providers.startGoogle).not.toHaveBeenCalled();
      expect(f.accounts.open).not.toHaveBeenCalled();
    },
  );
  it('does not consume phone OTP after the source account session was already revoked', async () => {
    const f = phoneLinkFixture();
    const started = await f.service.providerStart(
      'google',
      { intent: 'link', operationId: randomUUID() },
      { native: true, principal: actor },
    );
    f.sourceActive(false);
    await expect(
      f.service.verify(
        { flowId: started.flow!.id, otp: '123456' },
        { native: true, proof: started.flow!.nonce },
      ),
    ).rejects.toMatchObject({ status: 401 });
    expect(f.identities.verifyPhone).not.toHaveBeenCalled();
  });
  it('cleans a phone bridge when OAuth cannot start and keeps a cleanup failure fail-closed with the original cause', async () => {
    const f = phoneLinkFixture();
    const started = await f.service.providerStart(
      'google',
      { intent: 'link', operationId: randomUUID() },
      { native: true, principal: actor },
    );
    const original = new ServiceUnavailableException({
      code: 'AUTH_PROVIDER_UNAVAILABLE',
    });
    f.providers.startGoogle.mockRejectedValueOnce(original);
    f.identities.cleanup.mockRejectedValueOnce(
      new Error('upstream cleanup uncertain'),
    );
    const failure = await f.service
      .verify(
        { flowId: started.flow!.id, otp: '123456' },
        { native: true, proof: started.flow!.nonce },
      )
      .catch((error) => error);
    expect(failure).toMatchObject({
      status: 503,
      response: { code: 'AUTH_PROVIDER_CLEANUP_UNCONFIRMED' },
    });
    expect(failure.cause).toBeInstanceOf(AggregateError);
    expect(failure.cause.errors[0]).toBe(original);
    expect(f.identities.cleanup).toHaveBeenCalledExactlyOnceWith(f.temporary);
    expect(f.accounts.open).not.toHaveBeenCalled();
    expect(f.flows.get(started.flow!.id)?.state).toBe('processing');
  });
  it('resumes verified email onboarding with a fresh proof and never reuses the expired flow or adopts an existing account', async () => {
    const f = fixture();
    f.existingEmail();
    const flow = await f.service.signup(
      {
        email: f.facts.email,
        password,
        method: 'email_password',
        role: 'learner',
        operationId: randomUUID(),
      },
      { native: false },
    );
    expect(f.identities.signupEmail).not.toHaveBeenCalled();
    expect(f.identities.sendRecoveryEmail).toHaveBeenCalledOnce();
    await f.service.verify(
      { flowId: flow.flow!.id, tokenHash: 'a'.repeat(64) },
      { native: false, proof: flow.flow!.nonce },
    );
    expect(f.identities.verifyEmail).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'recovery' }),
    );
    expect(f.calls.some((c) => c.name === 'provision')).toBe(false);
  });
  it('a flow UUID alone has no authority to read or consume recovery', async () => {
    const f = fixture(),
      flow = await f.recovery();
    await expect(
      f.service.getFlow(flow.flow!.id, { native: false }),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    await expect(
      f.service.resetPassword(
        {
          flowId: flow.flow!.id,
          newPassword: password,
          tokenHash: 'a'.repeat(64),
          operationId: randomUUID(),
        },
        { native: false },
      ),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    expect(f.identities.verifyEmail).not.toHaveBeenCalled();
  });
  it('wrong nonce cannot read or mutate a flow even with a valid provider token', async () => {
    const f = fixture(),
      flow = await f.recovery();
    await expect(
      f.service.getFlow(flow.flow!.id, {
        native: false,
        proof: 'b'.repeat(43),
      }),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    await expect(
      f.service.resetPassword(
        {
          flowId: flow.flow!.id,
          newPassword: password,
          recoveryAccessToken: 'provider-token',
          operationId: randomUUID(),
        },
        { native: false, proof: 'b'.repeat(43) },
      ),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    expect(f.identities.verifyRecoverySession).not.toHaveBeenCalled();
  });
  it('recovery keeps the same response shape for unknown and eligible targets and queues delivery asynchronously', async () => {
    const a = fixture(),
      b = fixture();
    b.eligible(false);
    const [known, unknown] = await Promise.all([a.recovery(), b.recovery()]);
    expect({ ...known.body, flowId: 'opaque' }).toEqual({
      ...unknown.body,
      flowId: 'opaque',
    });
    expect(a.identities.sendRecoveryEmail).not.toHaveBeenCalled();
    expect(b.identities.sendRecoveryEmail).not.toHaveBeenCalled();
    expect(a.calls.some((call) => call.name === 'recovery_enqueue')).toBe(true);
    expect(b.calls.some((call) => call.name === 'recovery_enqueue')).toBe(true);
  });
  it('a dummy recovery flow never becomes a credential or a business session', async () => {
    const f = fixture();
    f.eligible(false);
    const flow = await f.recovery();
    await expect(
      f.service.resetPassword(
        {
          flowId: flow.flow!.id,
          newPassword: password,
          tokenHash: 'a'.repeat(64),
          operationId: randomUUID(),
        },
        { native: false, proof: flow.flow!.nonce },
      ),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    expect(f.identities.verifyEmail).not.toHaveBeenCalled();
    expect(f.accounts.open).not.toHaveBeenCalled();
    expect(f.calls.some((c) => c.name === 'password_reset')).toBe(false);
  });
  it.each([
    'https://attacker.test/reset',
    'javascript:alert(1)',
    'http://user:password@localhost:5173/reset',
    'http://localhost:5173/reset?token=leak',
  ])(
    'ignores obsolete untrusted redirect setting %s and uses a fixed same-origin callback',
    async (redirect) => {
      const f = fixture({ AUTH_RECOVERY_REDIRECT_URL: redirect });
      const flow = await f.recovery();
      await f.service.dispatchRecovery();
      const destination = f.identities.sendRecoveryEmail.mock
        .calls[0][2] as string;
      expect(new URL(destination).origin).toBe('http://localhost:5173');
      expect(new URL(destination).pathname).toBe('/auth/callback');
      expect(new URL(destination).searchParams.get('flow')).toBe(flow.flow!.id);
      expect(f.identities.sendRecoveryEmail).toHaveBeenCalledWith(
        'owner@example.test',
        expect.any(String),
        destination,
      );
    },
  );
  it('native recovery uses only the configured application callback, not a client URL', async () => {
    const f = fixture();
    await f.service.forgotPassword(
      { phone: '+12025550177', role: 'learner' },
      { native: true },
    );
    await f.service.dispatchRecovery();
    expect(f.identities.sendRecoveryPhone).toHaveBeenCalledWith('+12025550177');
    expect(f.identities.sendRecoveryEmail).not.toHaveBeenCalled();
  });
  it('recovery dispatch does not retry an uncertain delivery automatically', async () => {
    const f = fixture();
    f.identities.sendRecoveryEmail.mockRejectedValue(
      new ServiceUnavailableException(),
    );
    await f.recovery();
    await f.service.dispatchRecovery();
    await f.service.dispatchRecovery();
    expect(f.identities.sendRecoveryEmail).toHaveBeenCalledTimes(1);
    expect(
      f.calls.find((c) => c.name === 'recovery_dispatch_finish')?.args[2],
    ).toBe(false);
  });
  it('updates only the flow-fixed role after authoritative proof and confirmed temporary cleanup', async () => {
    const f = fixture(),
      flow = await f.recovery();
    const result = await f.service.resetPassword(
      {
        flowId: flow.flow!.id,
        newPassword: password,
        tokenHash: 'a'.repeat(64),
        operationId: randomUUID(),
      },
      { native: false, proof: flow.flow!.nonce },
    );
    expect(result.body).toEqual({ state: 'password_changed' });
    expect(f.identities.verifyEmail).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'recovery', tokenHash: 'a'.repeat(64) }),
    );
    expect(f.identities.cleanup).toHaveBeenCalledWith(f.temporary);
    const reset = f.calls.find((c) => c.name === 'password_reset')!;
    expect(reset.args[0]).toBe(account);
    expect(reset.args[1]).toBe(uid);
    expect(reset.args[3]).toMatch(/^\$tnm\$scrypt\$/);
    expect(f.passwordRecords.get(sibling)).toBe('untouched-sibling-record');
    expect(f.passwordRecords.get(account)).not.toContain(password);
    expect(f.accounts.open).not.toHaveBeenCalled();
  });
  it('supports the verified recovery access token without using it for business authentication', async () => {
    const f = fixture(),
      flow = await f.recovery();
    await f.service.resetPassword(
      {
        flowId: flow.flow!.id,
        newPassword: password,
        recoveryAccessToken: 'recovery-only',
        operationId: randomUUID(),
      },
      { native: false, proof: flow.flow!.nonce },
    );
    expect(f.identities.verifyRecoverySession).toHaveBeenCalledWith(
      'recovery-only',
    );
    expect(f.identities.verifyEmail).not.toHaveBeenCalled();
    expect(f.accounts.open).not.toHaveBeenCalled();
  });
  it('rejects a provider proof for another UID and still cleans up its temporary session', async () => {
    const f = fixture(),
      flow = await f.recovery();
    f.identities.verifyEmail.mockResolvedValue({
      ...f.temporary,
      user: { ...f.temporary.user, id: sibling },
    });
    await expect(
      f.service.resetPassword(
        {
          flowId: flow.flow!.id,
          newPassword: password,
          tokenHash: 'a'.repeat(64),
          operationId: randomUUID(),
        },
        { native: false, proof: flow.flow!.nonce },
      ),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    expect(f.identities.cleanup).toHaveBeenCalledOnce();
    expect(f.calls.some((c) => c.name === 'password_reset')).toBe(false);
  });
  it('does not accept an unconfirmed primary email as recovery authority', async () => {
    const f = fixture(),
      flow = await f.recovery();
    f.identities.verifyEmail.mockResolvedValue({
      ...f.temporary,
      user: { ...f.temporary.user, emailConfirmed: false },
    });
    await expect(
      f.service.resetPassword(
        {
          flowId: flow.flow!.id,
          newPassword: password,
          tokenHash: 'a'.repeat(64),
          operationId: randomUUID(),
        },
        { native: false, proof: flow.flow!.nonce },
      ),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    expect(f.identities.cleanup).toHaveBeenCalledOnce();
    expect(f.calls.some((c) => c.name === 'password_reset')).toBe(false);
  });
  it('does not modify a role password when temporary session cleanup is unconfirmed', async () => {
    const f = fixture(),
      flow = await f.recovery();
    f.identities.cleanup.mockRejectedValue(
      new ServiceUnavailableException({
        code: 'AUTH_SESSION_CLEANUP_UNCONFIRMED',
      }),
    );
    await expect(
      f.service.resetPassword(
        {
          flowId: flow.flow!.id,
          newPassword: password,
          tokenHash: 'a'.repeat(64),
          operationId: randomUUID(),
        },
        { native: false, proof: flow.flow!.nonce },
      ),
    ).rejects.toMatchObject({
      response: { code: 'AUTH_SESSION_CLEANUP_UNCONFIRMED' },
    });
    expect(f.calls.some((c) => c.name === 'password_reset')).toBe(false);
    expect(f.passwordRecords.get(account)).toBe('old-target-record');
  });
  it('retains the primary proof failure when cleanup also fails', async () => {
    const f = fixture(),
      flow = await f.recovery();
    f.identities.verifyEmail.mockResolvedValue({
      ...f.temporary,
      user: { ...f.temporary.user, id: sibling },
    });
    f.identities.cleanup.mockRejectedValue(
      new ServiceUnavailableException('private cleanup diagnostic'),
    );
    await expect(
      f.service.resetPassword(
        {
          flowId: flow.flow!.id,
          newPassword: password,
          tokenHash: 'a'.repeat(64),
          operationId: randomUUID(),
        },
        { native: false, proof: flow.flow!.nonce },
      ),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    expect(f.calls.some((c) => c.name === 'password_reset')).toBe(false);
  });
  it('does not revive an inactive or changed-revision account when the final database boundary rejects it', async () => {
    const f = fixture(),
      flow = await f.recovery();
    f.failure.set(
      'password_reset',
      new ForbiddenException({ code: 'AUTH_ACCOUNT_UNAVAILABLE' }),
    );
    await expect(
      f.service.resetPassword(
        {
          flowId: flow.flow!.id,
          newPassword: password,
          tokenHash: 'a'.repeat(64),
          operationId: randomUUID(),
        },
        { native: false, proof: flow.flow!.nonce },
      ),
    ).rejects.toMatchObject({ status: 403 });
    expect(f.passwordRecords.get(account)).toBe('old-target-record');
    expect(f.accounts.open).not.toHaveBeenCalled();
  });
  it('rolls back a password change if the receipt cannot be stored, without guessing success', async () => {
    const f = fixture(),
      flow = await f.recovery();
    f.failure.set('flow_store', new Error('private database failure'));
    await expect(
      f.service.resetPassword(
        {
          flowId: flow.flow!.id,
          newPassword: password,
          tokenHash: 'a'.repeat(64),
          operationId: randomUUID(),
        },
        { native: false, proof: flow.flow!.nonce },
      ),
    ).rejects.toMatchObject({ status: 503 });
    expect(f.passwordRecords.get(account)).toBe('old-target-record');
  });
  it('a committed reset retry returns its receipt without reusing the consumed recovery token', async () => {
    const f = fixture(),
      flow = await f.recovery(),
      input = {
        flowId: flow.flow!.id,
        newPassword: password,
        tokenHash: 'a'.repeat(64),
        operationId: randomUUID(),
      },
      client = { native: false, proof: flow.flow!.nonce };
    await f.service.resetPassword(input, client);
    await f.service.resetPassword(input, client);
    expect(f.identities.verifyEmail).toHaveBeenCalledOnce();
    expect(f.calls.filter((c) => c.name === 'password_reset')).toHaveLength(1);
  });
  it.each(['password', 'operation'])(
    'rejects changed %s on a committed reset instead of returning a false success',
    async (changed) => {
      const f = fixture(),
        flow = await f.recovery(),
        input = {
          flowId: flow.flow!.id,
          newPassword: password,
          tokenHash: 'a'.repeat(64),
          operationId: randomUUID(),
        },
        client = { native: false, proof: flow.flow!.nonce };
      await f.service.resetPassword(input, client);
      const retry =
        changed === 'password'
          ? { ...input, newPassword: 'another-password-strong' }
          : { ...input, operationId: randomUUID() };
      await expect(
        f.service.resetPassword(retry, client),
      ).rejects.toBeInstanceOf(ConflictException);
      expect(f.identities.verifyEmail).toHaveBeenCalledOnce();
      expect(
        f.calls.filter((call) => call.name === 'password_reset'),
      ).toHaveLength(1);
    },
  );
  it('replaying a provider-start operation returns its original authorization URL without replacing PKCE', async () => {
    const f = fixture(),
      input = { intent: 'login', operationId: randomUUID() };
    const original = await f.service.providerStart('google', input, {
      native: false,
    });
    const retry = await f.service.providerStart('google', input, {
      native: false,
      proof: original.flow!.nonce,
    });
    expect(retry).toEqual(original);
    expect(f.providers.startGoogle).toHaveBeenCalledOnce();
  });
  it('never retries a verification whose result is uncertain', async () => {
    const f = fixture(),
      flow = await f.recovery();
    f.identities.verifyEmail.mockRejectedValue(
      new ServiceUnavailableException(),
    );
    const input = {
        flowId: flow.flow!.id,
        newPassword: password,
        tokenHash: 'a'.repeat(64),
        operationId: randomUUID(),
      },
      client = { native: false, proof: flow.flow!.nonce };
    await expect(f.service.resetPassword(input, client)).rejects.toMatchObject({
      status: 503,
    });
    await expect(f.service.resetPassword(input, client)).rejects.toMatchObject({
      status: 409,
    });
    expect(f.identities.verifyEmail).toHaveBeenCalledOnce();
    expect(f.calls.some((c) => c.name === 'password_reset')).toBe(false);
  });
  it('keeps plaintext identity proof, contact data and passwords out of stored flow rows', async () => {
    const f = fixture();
    await f.recovery();
    const stored = JSON.stringify([...f.flows.values()]);
    for (const secret of [
      'owner@example.test',
      'temporary-identity-secret',
      'temporary-refresh-secret',
      password,
    ])
      expect(stored).not.toContain(secret);
    expect(stored).toContain('payload_ciphertext');
  });
  it('Facebook signup is rejected before creating a provider request or flow', async () => {
    const f = fixture();
    await expect(
      f.service.providerStart(
        'facebook',
        { intent: 'signup', operationId: randomUUID() },
        { native: false },
      ),
    ).rejects.toMatchObject({
      status: 403,
      response: { code: 'AUTH_FACEBOOK_SIGNUP_DISABLED' },
    });
    expect(f.providers.startFacebook).not.toHaveBeenCalled();
    expect(f.flows.size).toBe(0);
  });
  it('a verified Google identity without a role is onboarding, not an active business account', async () => {
    const f = fixture(),
      start = await f.service.providerStart(
        'google',
        { intent: 'signup', operationId: randomUUID() },
        { native: false },
      );
    const result = await f.service.providerCallback(
      { flowId: start.flow!.id, code: 'provider-code' },
      { native: false, proof: start.flow!.nonce },
    );
    expect(result.body).toMatchObject({
      state: 'verification_required',
      nextStep: 'phone_required',
    });
    expect(result.session).toBeUndefined();
    expect(f.accounts.open).not.toHaveBeenCalled();
  });
  it('an existing UID with no matching OAuth grant cannot obtain or create another role through login', async () => {
    const f = fixture();
    f.facts.account_count = 1;
    f.candidates([]);
    const start = await f.service.providerStart(
      'google',
      { intent: 'login', operationId: randomUUID() },
      { native: false },
    );
    await expect(
      f.service.providerCallback(
        { flowId: start.flow!.id, code: 'provider-code' },
        { native: false, proof: start.flow!.nonce },
      ),
    ).rejects.toMatchObject({
      status: 401,
      response: { code: 'AUTH_METHOD_NOT_LINKED' },
    });
    expect(f.accounts.open).not.toHaveBeenCalled();
    expect(f.calls.some((c) => c.name === 'provision')).toBe(false);
  });
  it('cannot complete a new account before verified primary phone even after choosing a role', async () => {
    const f = fixture(),
      start = await f.service.providerStart(
        'google',
        { intent: 'signup', operationId: randomUUID() },
        { native: false },
      );
    await f.service.providerCallback(
      { flowId: start.flow!.id, code: 'provider-code' },
      { native: false, proof: start.flow!.nonce },
    );
    await expect(
      f.service.complete(
        { flowId: start.flow!.id, role: 'learner' },
        { native: false, proof: start.flow!.nonce },
      ),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    expect(f.calls.some((c) => c.name === 'provision')).toBe(false);
  });
  it('requires provider-confirmed signup email and cleans its temporary session without provisioning', async () => {
    const f = fixture();
    const start = await f.service.signup(
      {
        method: 'email_password',
        email: f.facts.email,
        password,
        role: 'learner',
        operationId: randomUUID(),
      },
      { native: false },
    );
    f.identities.verifyEmail.mockResolvedValue({
      ...f.temporary,
      user: { ...f.temporary.user, emailConfirmed: false },
    });
    await expect(
      f.service.verify(
        { flowId: start.flow!.id, tokenHash: 'a'.repeat(64) },
        { native: false, proof: start.flow!.nonce },
      ),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    expect(f.identities.cleanup).toHaveBeenCalledOnce();
    expect(f.calls.some((c) => c.name === 'provision')).toBe(false);
    expect(f.accounts.open).not.toHaveBeenCalled();
  });
  it('does not turn signup email verification into authority over an existing role account', async () => {
    const f = fixture();
    const start = await f.service.signup(
      {
        method: 'email_password',
        email: f.facts.email,
        password,
        role: 'tutor',
        operationId: randomUUID(),
      },
      { native: false },
    );
    f.facts.account_count = 1;
    await expect(
      f.service.verify(
        { flowId: start.flow!.id, tokenHash: 'a'.repeat(64) },
        { native: false, proof: start.flow!.nonce },
      ),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(f.identities.cleanup).toHaveBeenCalledOnce();
    expect(f.calls.some((c) => c.name === 'provision')).toBe(false);
    expect(f.accounts.open).not.toHaveBeenCalled();
  });
  it('new sibling provisioning revalidates its original account session before committing', async () => {
    const f = fixture();
    f.facts.phone_confirmed = true;
    f.facts.account_count = 1;
    f.afterStore(() => f.sourceActive(false));
    await expect(
      f.service.createAccount(
        {
          role: 'tutor',
          initialLoginMethod: 'google',
          operationId: randomUUID(),
        },
        { native: false, principal: actor },
      ),
    ).rejects.toMatchObject({ status: 401 });
    expect(f.accounts.open).not.toHaveBeenCalled();
  });
});
