import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { ArrowRight, BookOpen, Gift, GraduationCap, HelpCircle, Menu, RotateCcw, X } from 'lucide-react';
import useDialogFocus from '../../hooks/useDialogFocus.js';
import { ThemeHeaderToggle } from '../theme/ThemeContext.jsx';
import useDemoAuth from '../auth/DemoAuthContext.jsx';
import { defaultDestination } from '../auth/authUtils.js';
import UserAvatarMenu from '../../components/UserAvatarMenu.jsx';

const homeLinks = [
  ['Chọn vai trò', '#portal'],
  ['Năng lực cốt lõi', '#features'],
  ['Đặc quyền đăng ký', '#benefits'],
  ['Quỹ từ thiện', '/charity'],
  ['Tư vấn', '#consult'],
];

const learnerLinks = [
  ['Tìm gia sư', '#finder'],
  ['Nhu cầu học', '#needs'],
  ['Gia sư nổi bật', '#tutors'],
  ['Quỹ từ thiện', '/charity'],
  ['Góc học tập', '#stories'],
];

const tutorLinks = [
  ['Tìm lớp', '#opportunities'],
  ['Bảng giá', '#income'],
  ['Quy trình', '#profile'],
  ['Quỹ từ thiện', '/charity'],
];

export function PublicHeader({
  kind = 'home',
  onInfo: _onInfo,
  onRegister,
  navigation,
  actions,
  className = '',
  persistentActions = false,
}) {
  const [open, setOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const [scrolling, setScrolling] = useState(false);
  const { pathname } = useLocation();
  const { user, logout } = useDemoAuth();

  useEffect(() => {
    setOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!open) return undefined;
    const onKeyDown = (event) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [open]);

  useEffect(() => {
    let scrollTimeout = null;
    const syncHeaderState = () => {
      const scrollY = Math.max(window.scrollY || 0, document.documentElement?.scrollTop || 0);
      const isPastThreshold = scrollY > 10;
      setScrolled(isPastThreshold);

      if (isPastThreshold) {
        setScrolling(true);
        if (scrollTimeout) clearTimeout(scrollTimeout);
        scrollTimeout = setTimeout(() => {
          setScrolling(false);
        }, 180);
      } else {
        setScrolling(false);
        if (scrollTimeout) clearTimeout(scrollTimeout);
      }
    };

    syncHeaderState();
    window.addEventListener('scroll', syncHeaderState, { passive: true });
    return () => {
      window.removeEventListener('scroll', syncHeaderState);
      if (scrollTimeout) clearTimeout(scrollTimeout);
    };
  }, [pathname]);

  const tutor = kind === 'tutor';
  const isLearner = kind === 'learner';
  const landingPath = tutor ? '/tutor' : isLearner ? '/learner' : '/';
  const normalizedPath = pathname === '/' ? '/' : pathname.replace(/\/+$/, '');
  const defaultNav = tutor ? tutorLinks : isLearner ? learnerLinks : homeLinks;

  const hasAvatarMenu = Boolean(user && (user.role === 'learner' || user.role === 'tutor'));

  const resolveLandingHash = (hash) => (landingPath === '/' ? `/${hash}` : `${landingPath}${hash}`);

  const defaultMobileActions = user ? (
    <>
      <Link to={defaultDestination(user.role)}>Vào không gian của bạn</Link>
      {user.role === 'learner' && (
        <>
          <Link to="/learner/profile">Hồ sơ cá nhân</Link>
          <Link to="/learner/wallet">Ví của tôi</Link>
        </>
      )}
      {user.role === 'tutor' && (
        <>
          <Link to="/tutor/profile">Hồ sơ gia sư</Link>
          <Link to="/tutor/wallet">Ví thu nhập</Link>
        </>
      )}
      <button
        type="button"
        className="learner-logout public-nav__logout"
        onClick={() => {
          setOpen(false);
          logout();
        }}
      >
        Đăng xuất
      </button>
    </>
  ) : tutor ? (
    <>
      <Link to="/login">Đăng nhập</Link>
      <Link to="/register/start?role=tutor" className="public-btn public-btn--yellow">
        Đăng ký
      </Link>
    </>
  ) : isLearner ? (
    <>
      <Link to="/learner/search">Khám phá gia sư</Link>
      <Link to="/login">Đăng nhập</Link>
      {onRegister ? (
        <button
          type="button"
          className="public-btn public-btn--blue"
          onClick={() => {
            setOpen(false);
            onRegister();
          }}
        >
          Đăng ký tài khoản
        </button>
      ) : (
        <Link to="/register/start" className="public-btn public-btn--blue">
          Đăng ký tài khoản
        </Link>
      )}
    </>
  ) : (
    <>
      <Link to="/login">Đăng nhập</Link>
      {onRegister ? (
        <button
          type="button"
          className="public-btn public-btn--blue"
          onClick={() => {
            setOpen(false);
            onRegister();
          }}
        >
          Đăng ký tài khoản
        </button>
      ) : (
        <Link to="/register/start" className="public-btn public-btn--blue">
          Đăng ký tài khoản
        </Link>
      )}
    </>
  );

  const defaultDesktopActions = user ? (
    <>
      <ThemeHeaderToggle />
      <Link className="public-header__blue" to={defaultDestination(user.role)}>
        Vào không gian
      </Link>
      {hasAvatarMenu && <UserAvatarMenu role={user.role} user={user} onLogout={logout} />}
    </>
  ) : tutor ? (
    <>
      <ThemeHeaderToggle />
      <Link className="public-header__plain" to="/login">
        Đăng nhập
      </Link>
      <Link className="public-header__blue" to="/register/start?role=tutor">
        Đăng ký
      </Link>
    </>
  ) : isLearner ? (
    <>
      <ThemeHeaderToggle />
      <Link className="public-header__plain" to="/login">
        Đăng nhập
      </Link>
      {onRegister ? (
        <button type="button" className="public-header__blue" onClick={onRegister}>
          Đăng ký
        </button>
      ) : (
        <Link className="public-header__blue" to="/register/start">
          Đăng ký
        </Link>
      )}
    </>
  ) : (
    <>
      <ThemeHeaderToggle />
      <Link className="public-header__plain" to="/login">
        Đăng nhập
      </Link>
      {onRegister ? (
        <button type="button" className="public-header__blue" onClick={onRegister}>
          Đăng ký
        </button>
      ) : (
        <Link className="public-header__blue" to="/register/start">
          Đăng ký
        </Link>
      )}
    </>
  );

  const headerClass = [
    'public-header',
    className,
    scrolled ? 'is-scrolled' : '',
    scrolling ? 'is-scrolling' : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <header className={headerClass} id="top">
      <div className="public-header__inner">
        <Link
          className="public-brand"
          to="/"
          state={{ skipPortalIntro: true }}
          aria-label="TutorNearMe — trang chủ"
        >
          <span className="public-brand__mark">TN</span>
          <span>
            <strong>TutorNearMe</strong>
            <small>{tutor ? 'Không gian gia sư' : isLearner ? 'Gia sư gần bạn' : 'Nền tảng kết nối gia sư'}</small>
          </span>
        </Link>

        <nav className={`public-nav ${open ? 'is-open' : ''}`} aria-label="Điều hướng chính">
          {(navigation || defaultNav).map(([label, href, current]) =>
            navigation || href.startsWith('/') ? (
              <Link
                key={label}
                to={href}
                state={{ skipPortalIntro: true }}
                aria-current={current || normalizedPath === href ? 'page' : undefined}
                onClick={() => setOpen(false)}
              >
                {label}
              </Link>
            ) : normalizedPath === landingPath ? (
              <a key={label} href={href} onClick={() => setOpen(false)}>
                {label}
              </a>
            ) : (
              <Link
                key={label}
                to={resolveLandingHash(href)}
                state={{ skipPortalIntro: true }}
                onClick={() => setOpen(false)}
              >
                {label}
              </Link>
            )
          )}
          {!persistentActions && (
            <div
              className="public-nav__mobile"
              onClick={(event) => {
                if (event.target.closest('a, .learner-logout')) setOpen(false);
              }}
            >
              {actions || defaultMobileActions}
            </div>
          )}
        </nav>

        <div
          className={`public-header__actions${persistentActions ? ' public-header__actions--persistent' : ''}`}
          onClick={persistentActions ? () => setOpen(false) : undefined}
          onFocus={persistentActions ? () => setOpen(false) : undefined}
        >
          {actions ? (
            <>
              <ThemeHeaderToggle compact />
              {actions}
            </>
          ) : (
            defaultDesktopActions
          )}
        </div>

        <div className="public-header__mobile-controls">
          <ThemeHeaderToggle compact className="public-header__mobile-theme" />
          <button
            className="public-header__menu"
            type="button"
            aria-label={open ? 'Đóng menu' : 'Mở menu'}
            aria-expanded={open}
            onClick={() => setOpen((prev) => !prev)}
          >
            {open ? <X size={23} aria-hidden="true" /> : <Menu size={23} aria-hidden="true" />}
          </button>
        </div>
      </div>
    </header>
  );
}

export function PublicFooter({ onReplayIntro } = {}) {
  return (
    <footer className="public-footer">
      <div className="public-wrap public-footer__grid">
        <div className="public-footer__company">
          <Link className="public-brand" to="/" aria-label="TutorNearMe">
            <span className="public-brand__mark">TN</span>
            <span>
              <strong>TutorNearMe</strong>
              <small>Nền tảng kết nối gia sư uy tín</small>
            </span>
          </Link>
          <p>
            Cầu nối tin cậy giữa gia sư giỏi và học viên. Chủ động kết nối theo môn học, khu vực địa lý, thời gian và mức học phí minh bạch.
          </p>
          <div className="public-footer__contact-info">
            <p>
              <strong>Hỗ trợ trực tuyến:</strong> Hỗ trợ trực tuyến qua Trung tâm Trợ giúp TutorNearMe
            </p>
            <p>
              <Link to="/help">Trung tâm Trợ giúp</Link> · <Link to="/appeals">Hỗ trợ &amp; Kháng cáo</Link> ·{' '}
              <Link to="/policies">Điều khoản &amp; Chính sách</Link>
            </p>
          </div>
          <div className="public-footer__socials">
            <span>Lối tắt nhanh:</span>
            <div className="public-footer__social-links">
              <Link to="/learner" aria-label="Cổng dành cho Người học" title="Cổng dành cho Người học">
                <BookOpen size={18} aria-hidden="true" />
              </Link>
              <Link to="/tutor" aria-label="Cổng dành cho Gia sư" title="Cổng dành cho Gia sư">
                <GraduationCap size={18} aria-hidden="true" />
              </Link>
              <Link to="/help" aria-label="Trung tâm Trợ giúp & An toàn" title="Trung tâm Trợ giúp & An toàn">
                <HelpCircle size={18} aria-hidden="true" />
              </Link>
              <Link to="/charity" aria-label="Quỹ Quyên Góp Trẻ Em" title="Quỹ Quyên Góp Trẻ Em">
                <Gift size={18} aria-hidden="true" />
              </Link>
            </div>
          </div>
        </div>

        <div>
          <strong>Dành cho Người học</strong>
          <Link to="/learner">Giới thiệu cho Người học</Link>
          <Link to="/learner/search">Tìm gia sư ngay</Link>
          <Link to="/requests">Yêu cầu học của tôi</Link>
          <Link to="/learner/dashboard">Bảng học tập</Link>
        </div>

        <div>
          <strong>Dành cho Gia sư</strong>
          <Link to="/tutor">Trở thành Gia sư</Link>
          <Link to="/tutor#opportunities">Cơ hội dạy mới</Link>
          <Link to="/tutor#income">Công cụ ước tính thu nhập</Link>
          <Link to="/tutor/find-students">Tìm lớp đang tuyển</Link>
          <Link to="/register/start?role=tutor">Đăng ký làm Gia sư</Link>
        </div>

        <div>
          <strong>Hỗ trợ &amp; Pháp lý</strong>
          <Link to="/">Trang chủ</Link>
          <Link to="/help">Trung tâm Trợ giúp &amp; FAQ</Link>
          <Link to="/policies">Điều khoản &amp; Chính sách</Link>
          <Link to="/charity">Quỹ Quyên Góp Trẻ Em</Link>
          <Link to="/policies?tab=rewards">Chính sách khen thưởng</Link>
          <Link to="/appeals">Kháng cáo &amp; An toàn</Link>
          <Link to="/login">Đăng nhập tài khoản</Link>
        </div>
      </div>

      <div className="public-wrap public-footer__bottom">
        <span>© 2026 TutorNearMe. Toàn bộ bản quyền được bảo lưu.</span>
        {onReplayIntro ? (
          <button
            type="button"
            className="public-footer__replay-btn"
            onClick={onReplayIntro}
          >
            <RotateCcw size={14} aria-hidden="true" />
            <span>Mở lại cánh cửa tri thức</span>
          </button>
        ) : (
          <span>Giải pháp kết nối gia sư minh bạch theo môn học, khu vực và lịch học.</span>
        )}
      </div>
    </footer>
  );
}

export function PublicDialog({
  title,
  text,
  kicker = 'TUTORNEARME · BẢN MINH HỌA',
  onClose,
  children,
  className = '',
  hideDefaultAction = false,
}) {
  const dialogRef = useDialogFocus(onClose);
  return (
    <div
      className="public-dialog-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section
        ref={dialogRef}
        tabIndex={-1}
        className={`public-dialog${className ? ` ${className}` : ''}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby={title ? 'public-dialog-title' : undefined}
      >
        <button className="public-dialog__close" type="button" onClick={onClose} aria-label="Đóng">
          <X size={21} aria-hidden="true" />
        </button>
        {title && kicker && <span className="public-kicker">{kicker}</span>}
        {title && <h2 id="public-dialog-title">{title}</h2>}
        {text && <p>{text}</p>}
        {children}
        {!hideDefaultAction && (
          <button type="button" className="public-btn public-btn--blue" onClick={onClose}>
            Đã hiểu <ArrowRight size={17} aria-hidden="true" />
          </button>
        )}
      </section>
    </div>
  );
}

export function SectionHead({ kicker, title, text, light = false }) {
  return (
    <div className={`public-section-head ${light ? 'public-section-head--light' : ''}`}>
      <span className="public-kicker">{kicker}</span>
      <h2>{title}</h2>
      {text && <p>{text}</p>}
    </div>
  );
}
