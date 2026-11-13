import { randomUUID } from 'node:crypto';

export async function verifyAuthConcurrency({ account, state, call, check }) {
  const owned = [];
  const login = async id => {
    const session = check(id, await call('POST', '/auth/login', {
      phone: account.phone, password: account.learnerPassword, role: 'learner',
    }), 200, body => body.user?.id === state.learner.id);
    owned.push(session); return session;
  };
  try {
    const source = await login('concurrent-source-login');
    const refreshInput = { operationId: randomUUID(), refreshToken: source.tokens.refreshToken };
    const headers = { 'X-Account-Id': source.context.accountId, 'X-Account-Context': source.context.context };
    const refreshes = await Promise.all([1, 2].map(() => call('POST', '/auth/refresh', refreshInput, undefined, headers)));
    const refreshed = refreshes.map((result, i) => check(`concurrent-same-operation-refresh-${i + 1}`, result, 200));
    if (refreshed[0].tokens.refreshToken !== refreshed[1].tokens.refreshToken || refreshed[0].tokens.accessToken !== refreshed[1].tokens.accessToken)
      throw Error('CONCURRENT_REFRESH_DUPLICATE_SESSION_RESULT');
    const input = { accountId: state.tutor.id, password: account.tutorPassword, operationId: randomUUID() };
    const switches = await Promise.all([1, 2].map(() => call('POST', '/auth/account/switch', input, refreshed[0])));
    for (const result of switches) if (result.status === 200) owned.push(result.body);
    const targets = switches.map((result, i) => check(`concurrent-same-operation-switch-${i + 1}`, result, 200, body => body.user?.id === state.tutor.id));
    if (targets[0].tokens.refreshToken !== targets[1].tokens.refreshToken || targets[0].tokens.accessToken !== targets[1].tokens.accessToken)
      throw Error('CONCURRENT_SWITCH_DUPLICATE_SESSION_RESULT');
    check('concurrent-source-revoked-after-switch', await call('GET', '/auth/me', undefined, source), 401);
    check('concurrent-target-session-valid', await call('GET', '/auth/me', undefined, targets[0]), 200);

    const second = await login('concurrent-different-operations-source-login');
    const races = await Promise.all([1, 2].map(() => call('POST', '/auth/account/switch', {
      accountId: state.tutor.id, password: account.tutorPassword, operationId: randomUUID(),
    }, second)));
    const winners = races.filter(result => result.status === 200);
    for (const result of winners) owned.push(result.body);
    if (winners.length !== 1) throw Error('CONCURRENT_DIFFERENT_SWITCHES_MULTIPLE_WINNERS');
    check('concurrent-different-switches-single-winner', winners[0], 200, body => body.user?.id === state.tutor.id);
    const loser = races.find(result => result.status !== 200);
    if (![401, 409].includes(loser?.status)) throw Error('CONCURRENT_DIFFERENT_SWITCHES_UNEXPECTED_CONFLICT');
    check('concurrent-different-switches-loser-invalidated', loser, loser.status, body =>
      ['AUTH_SESSION_INVALID', 'AUTH_OPERATION_CONFLICT'].includes(body.code));
  } finally {
    const seen = new Set();
    for (const session of owned) {
      const sid = session.tokens.refreshToken.slice(0, 36); if (seen.has(sid)) continue; seen.add(sid);
      try { await call('POST', '/auth/logout', {}, session); } catch { /* Final scoped logout-all and reconciliation still required. */ }
    }
  }
}
