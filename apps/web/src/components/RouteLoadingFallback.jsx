import { useLocation } from 'react-router-dom';
import LoadingSpinner from './LoadingSpinner.jsx';
import './RouteLoadingFallback.css';

export default function RouteLoadingFallback({ pathname = '', role }) {
  let locationPath = pathname;
  try {
    const location = useLocation();
    if (!locationPath && location?.pathname) {
      locationPath = location.pathname;
    }
  } catch {
    // Graceful fallback if evaluated outside router context
  }

  const detectedRole =
    role ||
    (locationPath.startsWith('/admin') || locationPath.startsWith('/super-admin')
      ? 'admin'
      : locationPath.startsWith('/tutor')
      ? 'tutor'
      : locationPath.startsWith('/learner') || locationPath.startsWith('/requests') || locationPath.startsWith('/tutors')
      ? 'learner'
      : 'public');

  return (
    <div
      className={`tnm-route-fallback tnm-page-skeleton tnm-page-skeleton--${detectedRole}`}
      role="status"
      aria-busy="true"
      aria-live="polite"
    >
      <span className="sr-only">Đang tải trang...</span>

      {/* Top bar with heading skeleton and spinner */}
      <div className="tnm-skeleton-topbar">
        <div className="tnm-skeleton-head">
          <div className="tnm-skeleton-bone tnm-skeleton-kicker" />
          <div className="tnm-skeleton-bone tnm-skeleton-title" />
          <div className="tnm-skeleton-bone tnm-skeleton-subtitle" />
        </div>
        <div className="tnm-skeleton-spinner-wrap">
          <LoadingSpinner size="md" label="Đang tải trang..." />
        </div>
      </div>

      {/* KPI / Metric Cards (3-4 items) */}
      <div className="tnm-skeleton-stats">
        <div className="tnm-skeleton-card tnm-skeleton-card--stat">
          <div className="tnm-skeleton-bone tnm-skeleton-stat-label" />
          <div className="tnm-skeleton-bone tnm-skeleton-stat-value" />
        </div>
        <div className="tnm-skeleton-card tnm-skeleton-card--stat">
          <div className="tnm-skeleton-bone tnm-skeleton-stat-label" />
          <div className="tnm-skeleton-bone tnm-skeleton-stat-value" />
        </div>
        <div className="tnm-skeleton-card tnm-skeleton-card--stat">
          <div className="tnm-skeleton-bone tnm-skeleton-stat-label" />
          <div className="tnm-skeleton-bone tnm-skeleton-stat-value" />
        </div>
        {detectedRole !== 'admin' && (
          <div className="tnm-skeleton-card tnm-skeleton-card--stat">
            <div className="tnm-skeleton-bone tnm-skeleton-stat-label" />
            <div className="tnm-skeleton-bone tnm-skeleton-stat-value" />
          </div>
        )}
      </div>

      {/* Content Grid / Workspace Shell */}
      <div className="tnm-skeleton-grid">
        <div className="tnm-skeleton-card tnm-skeleton-card--content" />
        <div className="tnm-skeleton-card tnm-skeleton-card--content" />
        {detectedRole === 'public' && (
          <div className="tnm-skeleton-card tnm-skeleton-card--content" />
        )}
      </div>
    </div>
  );
}
