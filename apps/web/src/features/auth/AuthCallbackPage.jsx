import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import AuthFrame from './AuthFrame.jsx';
import useAuth from './DemoAuthContext.jsx';
import { apiClient } from '../../api/client.js';
import { callbackInput, roleLabel } from './authV5.js';
import { authErrorMessage } from './authErrors.js';
import { defaultDestination } from './authUtils.js';

const inFlight = new Map();
export default function AuthCallbackPage() {
  const auth = useAuth(), navigate = useNavigate();
  const [input] = useState(() => callbackInput(window.location));
  const [error, setError] = useState(''), [choices, setChoices] = useState([]), [busy, setBusy] = useState(true);
  const finish = result => {
    if (!result.ok) { setError(authErrorMessage(result, 'login')); return; }
    if (result.data?.state === 'recovery_required') {
      const query = new URLSearchParams({ flow: input.flowId });
      if (input.tokenHash) query.set('token_hash', input.tokenHash);
      else if (input.code) query.set('code', input.code);
      const fragment = input.recoveryAccessToken ? `#${new URLSearchParams({ type: 'recovery', access_token: input.recoveryAccessToken })}` : '';
      navigate(`/reset-password?${query}${fragment}`, { replace: true });
      return;
    }
    if (result.user) navigate(defaultDestination(result.user.role), { replace: true });
    else if (result.data?.state === 'account_selection_required') setChoices(result.data.accounts || []);
    else if (['onboarding_required','verification_required'].includes(result.data?.state)) navigate(`/auth/onboarding?flow=${encodeURIComponent(result.data.flowId || input.flowId)}`, { replace: true });
    else navigate('/account/security', { replace: true });
  };
  useEffect(() => {
    let active = true;
    window.history.replaceState(window.history.state, '', window.location.pathname);
    const key = `${input.flowId}:${input.code}:${input.tokenHash}`;
    if (!inFlight.has(key)) inFlight.set(key, (async () => {
      if (input.providerError || !/^[a-f0-9-]{36}$/i.test(input.flowId) || (!input.code && !input.tokenHash && !input.recoveryAccessToken)) return { ok: false, status: 401, code: 'AUTH_PROVIDER_PROOF_INVALID' };
      const flow = await auth.readFlow(input.flowId);
      if (!flow.ok) return flow;
      const kind = flow.data.kind || flow.data.purpose || '';
      if (kind === 'recovery') return { ok: true, data: { state: 'recovery_required' } };
      if (/^primary/.test(kind)) return apiClient('/api/auth/primary/verify', { method: 'POST', body: { flowId: input.flowId, ...(input.tokenHash ? { tokenHash: input.tokenHash } : { code: input.code }) } });
      if (/signup|method_link|credential_link/.test(kind) || input.tokenHash) return auth.verifySignup(input.flowId, input.tokenHash ? { tokenHash: input.tokenHash } : { code: input.code });
      if (/oauth/.test(kind)) return auth.oauthCallback(input.flowId, input.code);
      return { ok: false, status: 400, code: 'AUTH_FLOW_INVALID' };
    })());
    const operation = inFlight.get(key);
    operation.then(result => { if (active) { finish(result); setBusy(false); } });
    // Retain the settled result briefly for StrictMode remounts without reusing a consumed provider code.
    const timer = setTimeout(() => inFlight.delete(key), 60_000);
    return () => { active = false; clearTimeout(timer); setTimeout(() => inFlight.delete(key), 60_000); };
  }, []);
  const select = async account => {
    if (busy) return; setBusy(true); setError('');
    try { finish(await auth.selectAccount(input.flowId, account.id)); }
    finally { setBusy(false); }
  };
  return <AuthFrame kind="login"><section className="auth-card"><header className="auth-card__head"><span>XÁC THỰC TÀI KHOẢN</span><h2>{choices.length ? 'Chọn vai trò đã liên kết' : 'Đang hoàn tất xác thực'}</h2></header>
    {busy && <p role="status">Vui lòng chờ máy chủ xác minh phiên…</p>}
    {choices.map(account => <button key={account.id} className="auth-button auth-button--primary" type="button" disabled={busy} onClick={() => select(account)}>{roleLabel(account.role)}</button>)}
    {error && <p className="auth-message auth-message--error" role="alert">{error}</p>}
    {!busy && <Link to="/login">Quay lại đăng nhập</Link>}
  </section></AuthFrame>;
}
