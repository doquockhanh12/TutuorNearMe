import { Component, useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import { Home, LifeBuoy, RefreshCw, Search, ShieldAlert } from 'lucide-react';
import TNMIcon from '../../design-system/TNMIcon.jsx';
import './error-pages.css';

function ErrorLoopVideo({ src, className = '' }) {
  const videoRef = useRef(null);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return undefined;
    const reduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reduced) {
      video.pause();
      return undefined;
    }
    video.play().catch(() => {});
    return undefined;
  }, [src]);

  return (
    <video
      ref={videoRef}
      className={className}
      src={src}
      autoPlay
      loop
      muted
      playsInline
      preload="auto"
      aria-hidden="true"
    />
  );
}

function ErrorLayout({ code, title, description, iconName, accentTone = 'coral', actionPrimary, actionSecondary }) {
  return (
    <main className={`tnm-error-page tnm-error-page--${accentTone}`}>
      <div className="tnm-error-card">
        <div className="tnm-error-card__visual">
          <TNMIcon name={iconName} size={88} decorative />
          <span className={`tnm-error-badge tnm-error-badge--${accentTone}`}>{code}</span>
        </div>
        <h1>{title}</h1>
        <p>{description}</p>
        <div className="tnm-error-actions">
          {actionPrimary}
          {actionSecondary}
        </div>
      </div>
    </main>
  );
}

export function NotFoundPage() {
  return (
    <main className="tnm-error-media tnm-error-media--404">
      <section className="tnm-error-media__stage" aria-labelledby="tnm-404-title">
        <div className="tnm-error-media__frame tnm-error-media__frame--404">
          <ErrorLoopVideo src="/error/404-animation.mp4" className="tnm-error-media__video" />
        </div>
        <h1 id="tnm-404-title">Có vẻ như bạn đã đi lạc</h1>
        <p>Trang bạn đang tìm hiện không tồn tại hoặc đã được di chuyển. Bạn có thể quay về trang chủ hoặc tìm lớp học phù hợp.</p>
        <div className="tnm-error-actions">
          <Link to="/" className="tnm-error-btn tnm-error-media__btn-blue">
            <Home size={18} aria-hidden="true" />
            Về trang chủ
          </Link>
          <Link to="/learner/search" className="tnm-error-btn tnm-error-btn--secondary">
            <Search size={18} aria-hidden="true" />
            Tìm lớp học
          </Link>
        </div>
      </section>
    </main>
  );
}

export function ForbiddenPage() {
  return (
    <ErrorLayout
      code="403"
      title="Bạn chưa có quyền truy cập khu vực này"
      description="Tài khoản hiện tại không thuộc vai trò được phép mở trang này. Hãy chuyển đúng vai trò hoặc đăng nhập bằng tài khoản phù hợp."
      iconName="security_shield"
      accentTone="purple"
      actionPrimary={
        <Link to="/" className="tnm-error-btn tnm-error-btn--primary">
          <ShieldAlert size={18} aria-hidden="true" />
          Quay lại trang chính
        </Link>
      }
      actionSecondary={
        <Link to="/login" className="tnm-error-btn tnm-error-btn--secondary">
          Đổi tài khoản
        </Link>
      }
    />
  );
}

export function ServerErrorPage({ code = '500', onRetry }) {
  if (String(code) === '505') {
    return (
      <main className="tnm-error-media tnm-error-media--505">
        <section className="tnm-error-media__stage" aria-labelledby="tnm-505-title">
          <div className="tnm-error-media__frame tnm-error-media__frame--505">
            <ErrorLoopVideo src="/error/505-maintenance.mp4" className="tnm-error-media__video" />
          </div>
          <span className="tnm-error-media__pill">Mã lỗi 505</span>
          <h1 id="tnm-505-title">Hệ thống đang bảo trì &amp; nâng cấp</h1>
          <p>Máy chủ đang tạm bảo trì hoặc cập nhật giao thức để phục vụ bạn tốt hơn. Dữ liệu của bạn vẫn an toàn — vui lòng tải lại sau ít phút.</p>
          <div className="tnm-error-actions">
            {onRetry ? (
              <button type="button" onClick={onRetry} className="tnm-error-btn tnm-error-btn--primary">
                <RefreshCw size={18} aria-hidden="true" />
                Tải lại trang
              </button>
            ) : (
              <a href="/" className="tnm-error-btn tnm-error-btn--primary">
                <RefreshCw size={18} aria-hidden="true" />
                Tải lại ứng dụng
              </a>
            )}
            <Link to="/help" className="tnm-error-btn tnm-error-btn--secondary">
              <LifeBuoy size={18} aria-hidden="true" />
              Trung tâm trợ giúp
            </Link>
          </div>
        </section>
      </main>
    );
  }

  const handleReload = () => {
    if (onRetry) {
      onRetry();
      return;
    }
    if (typeof window !== 'undefined') window.location.reload();
  };

  return (
    <main className="tnm-error-500">
      <section className="tnm-error-500__stage" aria-labelledby="tnm-500-title">
        <div className="tnm-error-500__bg">
          <h1 className="tnm-error-500__code">{String(code)}</h1>
        </div>
        <div className="tnm-error-500__content">
          <h2 id="tnm-500-title">Có vẻ máy chủ vừa bị tuột dây kết nối</h2>
          <p>
            Hệ thống đang gặp sự cố nội bộ tạm thời. Dữ liệu của bạn vẫn an toàn — hãy tải lại trang hoặc quay về trang chủ để tiếp tục.
          </p>
          <div className="tnm-error-actions">
            {onRetry ? (
              <>
                <button type="button" onClick={onRetry} className="tnm-error-btn tnm-error-500__btn">
                  <RefreshCw size={18} aria-hidden="true" />
                  Tải lại trang
                </button>
                <a href="/" className="tnm-error-btn tnm-error-btn--secondary">
                  <Home size={18} aria-hidden="true" />
                  Về trang chủ
                </a>
              </>
            ) : (
              <>
                <Link to="/" className="tnm-error-btn tnm-error-500__btn">
                  <Home size={18} aria-hidden="true" />
                  Về trang chủ
                </Link>
                <button type="button" onClick={handleReload} className="tnm-error-btn tnm-error-btn--secondary">
                  <RefreshCw size={18} aria-hidden="true" />
                  Tải lại trang
                </button>
              </>
            )}
          </div>
        </div>
      </section>
    </main>
  );
}

export class AppErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  render() {
    if (this.state.hasError) {
      return (
        <ServerErrorPage
          code="500"
          onRetry={() => {
            this.setState({ hasError: false });
            if (typeof window !== 'undefined') window.location.reload();
          }}
        />
      );
    }
    return this.props.children;
  }
}
