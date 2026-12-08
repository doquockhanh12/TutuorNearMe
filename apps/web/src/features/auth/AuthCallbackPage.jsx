import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import AuthFrame from './AuthFrame.jsx';
import useAuth from './DemoAuthContext.jsx';
import { apiClient } from '../../api/client.js';
import { callbackInput } from './authV5.js';
import { authErrorMessage } from './authErrors.js';
import { authPath } from './authUtils.js';
import TNMIcon from '../../design-system/TNMIcon.jsx';

const inFlight = new Map();

export default function AuthCallbackPage() {
  const auth = useAuth();
  const navigate = useNavigate();
  const [input] = useState(() => callbackInput(window.location));
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(true);

  const finish = result => {
    if (!result.ok) {
      setError(authErrorMessage(result, 'login'));
      return;
    }
    if (result.data?.state === 'recovery_required') {
      const query = new URLSearchParams({ flow: input.flowId });
      if (input.tokenHash) query.set('token_hash', input.tokenHash);
      else if (input.code) query.set('code', input.code);
      const fragment = input.recoveryAccessToken
        ? `#${new URLSearchParams({ type: 'recovery', access_token: input.recoveryAccessToken })}`
        : '';
      navigate(`/reset-password?${query}${fragment}`, { replace: true });
      return;
    }
    if (result.data?.state === 'account_selection_required') {
      const flow = result.data.flowId || input.flowId;
      let destination;
      try {
        destination = JSON.parse(sessionStorage.getItem(`tnm.auth.return.${flow}`));
        sessionStorage.removeItem(`tnm.auth.return.${flow}`);
      } catch { /* Continue with the default destination. */ }
      const query = new URLSearchParams({ flow });
      if (destination?.fromRegister) query.set('from', 'register');
      if (result.data.reauthenticated && result.data.creatableRole) {
        query.set('target', result.data.creatableRole);
        navigate(authPath(`/auth/create-role?${query}`, destination?.redirect), { replace: true });
      } else navigate(authPath(`/auth/select-role?${query}`, destination?.redirect), { replace: true });
    }
    else if (result.user?.accessScope === 'onboarding') navigate(`/auth/create-role?target=${result.user.role}&resume=1`, { replace: true });
    else if (['onboarding_required', 'verification_required'].includes(result.data?.state)) {
      navigate(`/auth/onboarding?flow=${encodeURIComponent(result.data.flowId || input.flowId)}`, { replace: true });
    } else navigate('/account/security', { replace: true });
  };

  useEffect(() => {
    let active = true;
    window.history.replaceState(window.history.state, '', window.location.pathname);
    const key = `${input.flowId}:${input.code}:${input.tokenHash}`;
    if (!inFlight.has(key)) {
      inFlight.set(key, (async () => {
        if (input.providerError || !/^[a-f0-9-]{36}$/i.test(input.flowId) || (!input.code && !input.tokenHash && !input.recoveryAccessToken)) {
          return { ok: false, status: 401, code: 'AUTH_PROVIDER_PROOF_INVALID' };
        }
        const flow = await auth.readFlow(input.flowId);
        if (!flow.ok) return flow;
        const kind = flow.data.kind || flow.data.purpose || '';
        if (kind === 'recovery') return { ok: true, data: { state: 'recovery_required' } };
        if (/^primary/.test(kind)) {
          const result = await apiClient('/api/auth/primary/verify', {
            method: 'POST',
            body: { flowId: input.flowId, ...(input.tokenHash ? { tokenHash: input.tokenHash } : { code: input.code }) },
          });
          if (result.ok && result.data?.state === 'primary_updated') await auth.refreshUser();
          return result;
        }
        if (/signup|method_link|credential_link/.test(kind) || input.tokenHash) {
          return auth.verifySignup(input.flowId, input.tokenHash ? { tokenHash: input.tokenHash } : { code: input.code });
        }
        if (/oauth/.test(kind)) return auth.oauthCallback(input.flowId, input.code);
        return { ok: false, status: 400, code: 'AUTH_FLOW_INVALID' };
      })());
    }
    const operation = inFlight.get(key);
    operation.then(result => {
      if (active) {
        finish(result);
        setBusy(false);
      }
    });
    // Retain the settled result briefly for StrictMode remounts without reusing a consumed provider code.
    const timer = setTimeout(() => inFlight.delete(key), 60_000);
    return () => {
      active = false;
      clearTimeout(timer);
      setTimeout(() => inFlight.delete(key), 60_000);
    };
  }, []);

  return (
    <AuthFrame kind="login">
      <section className="auth-card" aria-labelledby="auth-callback-title">
        <header className="auth-card__head">
          <div className="auth-card__icon-header">
            <TNMIcon name="login_security" size={44} animated />
            <span>XÁC THỰC TÀI KHOẢN</span>
          </div>
          <h2 id="auth-callback-title">Đang hoàn tất xác thực</h2>
          <p>Hệ thống đang xác minh tài khoản với nhà cung cấp.</p>
        </header>

        <div className="auth-form">
          {busy && <p className="auth-message auth-message--info" role="status">Vui lòng chờ máy chủ xác minh phiên…</p>}
          {error && <p className="auth-message auth-message--error" role="alert">{error}</p>}
          {!busy && <p className="auth-form__foot"><Link to="/login">Quay lại đăng nhập</Link></p>}
        </div>
      </section>
    </AuthFrame>
  );
}
