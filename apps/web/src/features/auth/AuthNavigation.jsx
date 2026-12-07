import { Link, Navigate, useLocation } from 'react-router-dom';
import useDemoAuth from './DemoAuthContext.jsx';
import { authPath, defaultDestination, safeRedirect } from './authUtils.js';

export function AuthLink({ to, children, ...props }) {
  const { authenticated } = useDemoAuth();
  const destination = authenticated ? to : authPath('/login', to);
  return <Link to={destination} {...props}>{children}</Link>;
}

export function ProtectedRoute({ children, role }) {
  const { user, authenticated, loading } = useDemoAuth();
  const location = useLocation();
  if (loading) return <p role="status">Đang khôi phục phiên đăng nhập…</p>;
  if (!authenticated) {
    if (location.pathname.startsWith('/login') || location.pathname.startsWith('/register')) return null;
    const target = `${location.pathname}${location.search}${location.hash}`;
    return <Navigate to={authPath('/login', target)} replace state={{ from: target }} />;
  }
  if (user.appealOnly) {
    if (location.pathname.startsWith('/appeals')) return null;
    return <Navigate to="/appeals" replace />;
  }
  if (role && user.role !== role) {
    const dest = defaultDestination(user.role);
    if (location.pathname.startsWith(dest)) return null;
    return <Navigate to={dest} replace />;
  }
  return children;
}

  if (user.identityStatus === 'unavailable' && /^\/(learner|tutor)\/(profile|wallet)$/.test(location.pathname)) {
    return <>
      <p role="status" className="auth-message">Không tải được trạng thái xác minh danh tính.
        {user.identityRequestId && <> Mã yêu cầu {user.identityRequestId}.</>}
      </p>
      {children}
    </>;
  }
export function authSuccessTarget(search, role) {
  const redirect = new URLSearchParams(search).get('redirect');
  return safeRedirect(redirect) || defaultDestination(role);
}
