import { randomBytes, randomUUID } from 'node:crypto';

const project = 'gxplhjprdiomwdrmjwge';
const uuid =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const fail = (code) => {
  throw Error(code);
};

/** Real HTTP only. The caller owns the Staging process, evidence sink and ignored credential manifest. */
export async function verifyAccountSecurity({
  account,
  state,
  persist,
  call,
  check,
  phoneFixture,
}) {
  if (
    state.project !== project ||
    phoneFixture.project !== project ||
    !Array.isArray(phoneFixture.phones) ||
    phoneFixture.phones.length !== 2 ||
    phoneFixture.phones.some((phone) => !/^\+120255501[0-9]{2}$/.test(phone)) ||
    new Set(phoneFixture.phones).size !== 2 ||
    !phoneFixture.phones.includes(account.phone) ||
    Date.parse(phoneFixture.validUntil) <= Date.now() ||
    !Number.isFinite(Date.parse(phoneFixture.validUntil)) ||
    !uuid.test(state.learner?.id ?? '') ||
    !uuid.test(state.tutor?.id ?? '') ||
    state.learner.id === state.tutor.id ||
    !account.learnerPassword ||
    !account.tutorPassword
  )
    fail('ACCOUNT_SECURITY_FIXTURE_INVALID');
  for (const phone of phoneFixture.phones)
    if (!/^[0-9]{6}$/.test(phoneFixture.codes?.[phone.slice(1)] ?? ''))
      fail('ACCOUNT_SECURITY_OTP_FIXTURE_INVALID');

  // Stay below the existing five-per-minute login limits; do not reset or bypass either limiter.
  const loginTimes = [],
    ownedSessions = new Map();
  const sid = (session) => session.tokens.refreshToken.slice(0, 36);
  const remember = (session) => {
    ownedSessions.set(sid(session), session);
    return session;
  };
  const authenticated = (role) => (body) =>
    body.state === 'authenticated' &&
    body.user?.id === state[role].id &&
    body.user.role === role &&
    body.context?.accountId === state[role].id &&
    uuid.test(body.context.context ?? '') &&
    typeof body.tokens?.accessToken === 'string' &&
    typeof body.tokens?.refreshToken === 'string';
  async function loginResult(role, password, phone = account.phone) {
    while (loginTimes.length && loginTimes[0] <= Date.now() - 61_000)
      loginTimes.shift();
    while (loginTimes.length >= 4) {
      await pause(
        Math.min(60_000, Math.max(1, 61_000 - (Date.now() - loginTimes[0]))),
      );
      while (loginTimes.length && loginTimes[0] <= Date.now() - 61_000)
        loginTimes.shift();
    }
    const body = { phone, password, role };
    let result = await call('POST', '/auth/login', body);
    loginTimes.push(Date.now());
    if (result.status === 429) {
      // Another controlled test may have used this process/IP. Retry login once after its real window.
      await pause(60_000);
      await pause(1000);
      result = await call('POST', '/auth/login', body);
      loginTimes.length = 0;
      loginTimes.push(Date.now());
    }
    return result;
  }
  async function login(
    id,
    role,
    password = account[`${role}Password`],
    phone = account.phone,
  ) {
    return remember(
      check(
        id,
        await loginResult(role, password, phone),
        200,
        authenticated(role),
      ),
    );
  }
  async function methods(id, session, predicate) {
    return check(
      id,
      await call('GET', '/auth/methods', undefined, session),
      200,
      predicate,
    );
  }
  async function completePrimary(journal, tutorSession) {
    let current = check(
      'security-primary-resume-status',
      await call('GET', `/auth/flows/${journal.flowId}`, undefined, undefined, {
        'X-Auth-Flow-Nonce': journal.flowNonce,
      }),
      200,
    );
    if (
      current.state === 'waiting_role_consents' ||
      current.nextStep === 'role_consents'
    ) {
      tutorSession ??= await login('security-primary-resume-tutor', 'tutor');
      current = check(
        'security-primary-tutor-consent',
        await call(
          'POST',
          '/auth/primary/consent',
          {
            flowId: journal.flowId,
            flowNonce: journal.flowNonce,
            currentPassword: account.tutorPassword,
            operationId: journal.consentOperationId,
          },
          tutorSession,
        ),
        200,
        (body) =>
          body.nextStep === 'phone_verification' &&
          body.verificationTarget === 'current_phone',
      );
    }
    if (
      current.nextStep === 'phone_verification' &&
      current.verificationTarget === 'current_phone'
    ) {
      current = check(
        'security-primary-current-phone-proof',
        await call('POST', '/auth/primary/verify', {
          flowId: journal.flowId,
          flowNonce: journal.flowNonce,
          otp: phoneFixture.codes[journal.sourcePhone.slice(1)],
          operationId: journal.currentPhoneOperationId,
        }),
        200,
        (body) =>
          body.nextStep === 'phone_verification' &&
          body.verificationTarget === 'new_primary',
      );
    }
    if (current.state !== 'primary_updated') {
      if (
        current.nextStep !== 'phone_verification' ||
        current.verificationTarget !== 'new_primary'
      )
        fail('ACCOUNT_SECURITY_PRIMARY_STAGE_UNEXPECTED');
      state.pendingPrimaryPhone = journal.targetPhone;
      journal.finalInput ??= {
        flowId: journal.flowId,
        flowNonce: journal.flowNonce,
        otp: phoneFixture.codes[journal.targetPhone.slice(1)],
        operationId: journal.finalOperationId,
      };
      persist();
      check(
        'security-primary-new-phone-proof',
        await call('POST', '/auth/primary/verify', journal.finalInput),
        200,
        (body) => body.state === 'primary_updated',
      );
    }
    // All live phone-password sessions now have stale grant revisions; do not reuse them as authentication.
    ownedSessions.clear();
    account.phone = journal.targetPhone;
    delete state.pendingPrimaryPhone;
    delete state.accountSecurityPrimary;
    persist();
  }

  let failure;
  try {
    // A lost password-change response is reconciled by real role-password authentication, never a DB override.
    let learner;
    if (state.pendingPassword) {
      const probe = await loginResult('learner', state.pendingPassword);
      if (probe.status === 200) {
        learner = remember(
          check(
            'security-resume-password-confirmed',
            probe,
            200,
            authenticated('learner'),
          ),
        );
        account.learnerPassword = state.pendingPassword;
        delete state.pendingPassword;
        persist();
      } else {
        check('security-resume-pending-password-not-applied', probe, 401);
        learner = await login('security-resume-original-password', 'learner');
        // Retain the same desired password until a write/login confirms it; an older request may still be finishing.
      }
    }
    if (state.accountSecurityPrimary) {
      await completePrimary(state.accountSecurityPrimary);
      learner = undefined;
    } else if (state.pendingPrimaryPhone) {
      // No retained nonce/journal means the script must not guess whether a one-time proof was consumed.
      const probe = await loginResult(
        'learner',
        account.learnerPassword,
        state.pendingPrimaryPhone,
      );
      learner = remember(
        check(
          'security-resume-primary-confirmed',
          probe,
          200,
          authenticated('learner'),
        ),
      );
      account.phone = state.pendingPrimaryPhone;
      delete state.pendingPrimaryPhone;
      persist();
    }
    learner ??= await login('security-learner-login', 'learner');
    let tutor = await login('security-tutor-login', 'tutor');
    check(
      'security-shared-identity-account-boundary',
      await call('GET', '/auth/accounts', undefined, learner),
      200,
      (body) =>
        Array.isArray(body.accounts) &&
        body.accounts.length === 2 &&
        body.accounts.some(
          (row) => row.id === state.learner.id && row.role === 'learner',
        ) &&
        body.accounts.some(
          (row) => row.id === state.tutor.id && row.role === 'tutor',
        ),
    );

    const contactEmail = `auth-v5-security-${randomUUID()}@example.test`,
      add = { kind: 'email', value: contactEmail, operationId: randomUUID() };
    const learnerContact = check(
      'security-contact-add',
      await call('POST', '/auth/contacts', add, learner),
      200,
      (body) => body.state === 'updated' && uuid.test(body.id ?? ''),
    );
    check(
      'security-contact-exact-retry',
      await call('POST', '/auth/contacts', add, learner),
      200,
      (body) => body.id === learnerContact.id,
    );
    check(
      'security-contact-changed-payload',
      await call(
        'POST',
        '/auth/contacts',
        { ...add, value: `changed-${contactEmail}` },
        learner,
      ),
      409,
    );
    await methods(
      'security-contact-retry-no-duplicate',
      learner,
      (body) =>
        body.secondary?.filter(
          (row) => row.id === learnerContact.id && row.value === contactEmail,
        ).length === 1,
    );
    const tutorContact = check(
      'security-secondary-contact-shared-value-allowed',
      await call(
        'POST',
        '/auth/contacts',
        {
          kind: 'email',
          value: contactEmail,
          operationId: randomUUID(),
        },
        tutor,
      ),
      200,
      (body) =>
        body.state === 'updated' &&
        uuid.test(body.id ?? '') &&
        body.id !== learnerContact.id,
    );
    check(
      'security-cross-account-contact-delete',
      await call(
        'DELETE',
        '/auth/contacts',
        {
          id: tutorContact.id,
          operationId: randomUUID(),
        },
        learner,
      ),
      404,
    );
    await methods(
      'security-cross-account-contact-delete-no-state-change',
      tutor,
      (body) =>
        body.secondary?.some(
          (row) => row.id === tutorContact.id && row.value === contactEmail,
        ),
    );
    check(
      'security-secondary-email-not-a-credential',
      await call('POST', '/auth/login', {
        email: contactEmail,
        password: account.learnerPassword,
        role: 'learner',
      }),
      401,
    );
    // The anonymous secondary-email denial also consumed the normal login/IP window.
    loginTimes.push(Date.now());
    for (const [role, contact, session] of [
      ['learner', learnerContact, learner],
      ['tutor', tutorContact, tutor],
    ]) {
      check(
        `security-${role}-contact-remove`,
        await call(
          'DELETE',
          '/auth/contacts',
          {
            id: contact.id,
            operationId: randomUUID(),
          },
          session,
        ),
        200,
        (body) => body.id === contact.id,
      );
      await methods(
        `security-${role}-contact-removal-confirmed`,
        session,
        (body) =>
          Array.isArray(body.secondary) &&
          body.secondary.every((row) => row.id !== contact.id),
      );
    }

    const originalTutor = tutor;
    check(
      'security-tutor-logout-all',
      await call(
        'POST',
        '/auth/logout-all',
        { operationId: randomUUID() },
        tutor,
      ),
      200,
      (body) => body.state === 'signed_out',
    );
    ownedSessions.delete(sid(tutor));
    check(
      'security-learner-live-session-survives-tutor-logout-all',
      await call('GET', '/auth/me', undefined, learner),
      200,
      (body) => body.user?.id === state.learner.id,
    );
    check(
      'security-tutor-old-session-revoked',
      await call('GET', '/auth/me', undefined, originalTutor),
      401,
    );
    tutor = await login('security-tutor-login-after-logout-all', 'tutor');

    const oldPassword = account.learnerPassword,
      newPassword = state.pendingPassword ?? randomBytes(24).toString('base64url'),
      oldLearner = learner;
    state.pendingPassword = newPassword;
    persist();
    check(
      'security-learner-password-change',
      await call(
        'POST',
        '/auth/password/change',
        {
          currentPassword: oldPassword,
          newPassword,
          operationId: randomUUID(),
        },
        learner,
      ),
      204,
    );
    ownedSessions.delete(sid(learner));
    account.learnerPassword = newPassword;
    delete state.pendingPassword;
    persist();
    check(
      'security-changed-password-revokes-own-old-session',
      await call('GET', '/auth/me', undefined, oldLearner),
      401,
    );
    check(
      'security-tutor-live-session-survives-learner-password-change',
      await call('GET', '/auth/me', undefined, tutor),
      200,
      (body) => body.user?.id === state.tutor.id,
    );
    check(
      'security-learner-old-password-denied',
      await loginResult('learner', oldPassword),
      401,
    );
    learner = await login('security-learner-new-password-login', 'learner');

    const sourcePhone = account.phone,
      targetPhone = phoneFixture.phones.find((phone) => phone !== sourcePhone);
    const primary = check(
      'security-primary-phone-start',
      await call(
        'POST',
        '/auth/primary/start',
        {
          kind: 'phone',
          value: targetPhone,
          currentPassword: account.learnerPassword,
          operationId: randomUUID(),
        },
        learner,
      ),
      200,
      (body) =>
        body.state === 'waiting_role_consents' &&
        uuid.test(body.flowId ?? '') &&
        /^[A-Za-z0-9_-]{43}$/.test(body.flowNonce ?? '') &&
        body.requiredAccounts?.some((row) => row.id === state.tutor.id),
    );
    state.accountSecurityPrimary = {
      sourcePhone,
      targetPhone,
      flowId: primary.flowId,
      flowNonce: primary.flowNonce,
      consentOperationId: randomUUID(),
      currentPhoneOperationId: randomUUID(),
      finalOperationId: randomUUID(),
    };
    persist();
    const switched = check(
      'security-switch-for-explicit-tutor-consent',
      await call(
        'POST',
        '/auth/account/switch',
        {
          accountId: state.tutor.id,
          password: account.tutorPassword,
          operationId: randomUUID(),
        },
        learner,
      ),
      200,
      authenticated('tutor'),
    );
    ownedSessions.delete(sid(learner));
    tutor = remember(switched);
    await completePrimary(state.accountSecurityPrimary, tutor);

    learner = await login('security-new-primary-learner-login', 'learner');
    tutor = await login('security-new-primary-tutor-login', 'tutor');
    check(
      'security-old-primary-learner-denied',
      await loginResult('learner', account.learnerPassword, sourcePhone),
      401,
    );
    check(
      'security-old-primary-tutor-denied',
      await loginResult('tutor', account.tutorPassword, sourcePhone),
      401,
    );
    state.accountSecurityCompletedAt = new Date().toISOString();
    persist();
  } catch (error) {
    failure = error;
  } finally {
    let cleanupIndex = 0;
    for (const session of ownedSessions.values()) {
      try {
        const result = await call('POST', '/auth/logout', {}, session);
        const id = `security-cleanup-${session.user.role}-${++cleanupIndex}`;
        if (result.status === 401) check(`${id}-already-revoked`, result, 401);
        else check(id, result, 204);
      } catch (error) {
        failure ??= error;
      }
    }
  }
  if (failure) throw failure;
}
