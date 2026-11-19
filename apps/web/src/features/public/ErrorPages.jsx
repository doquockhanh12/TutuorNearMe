import { Component } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, Home, RefreshCw, ShieldAlert } from 'lucide-react';
import TNMIcon from '../../design-system/TNMIcon.jsx';
import './error-pages.css';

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
    <ErrorLayout
      code="404"
      title="Không tìm thấy trang bạn yêu cầu"
      description="Đường dẫn có thể đã thay đổi, lớp học không còn mở hoặc địa chỉ bị nhập sai. Bạn có thể quay về trang chủ hoặc tìm lớp học phù hợp."
      iconName="find_tutor"
      accentTone="sky"
      actionPrimary={
        <Link to="/" className="tnm-error-btn tnm-error-btn--primary">
          <Home size={18} aria-hidden="true" />
          Về trang chủ
        </Link>
      }
      actionSecondary={
        <Link to="/learner/search" className="tnm-error-btn tnm-error-btn--secondary">
          <ArrowLeft size={18} aria-hidden="true" />
          Tìm lớp học
        </Link>
      }
    />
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
  return (
    <ErrorLayout
      code={String(code)}
      title="Hệ thống đang gặp gián đoạn tạm thời"
      description="Máy chủ hoặc phiên tải trang vừa phát sinh sự cố ngoài ý muốn. Dữ liệu của bạn vẫn an toàn — hãy tải lại trang để tiếp tục."
      iconName="warning_alert"
      accentTone="coral"
      actionPrimary={
        onRetry ? (
          <button type="button" onClick={onRetry} className="tnm-error-btn tnm-error-btn--primary">
            <RefreshCw size={18} aria-hidden="true" />
            Tải lại trang
          </button>
        ) : (
          <a href="/" className="tnm-error-btn tnm-error-btn--primary">
            <RefreshCw size={18} aria-hidden="true" />
            Tải lại ứng dụng
          </a>
        )
      }
      actionSecondary={
        <Link to="/help" className="tnm-error-btn tnm-error-btn--secondary">
          Trung tâm trợ giúp
        </Link>
      }
    />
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
