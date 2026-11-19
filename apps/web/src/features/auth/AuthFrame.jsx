import { useLayoutEffect } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Sparkles } from 'lucide-react';
import { PublicFooter, PublicHeader } from '../public/PublicChrome.jsx';
import { authPath, defaultDestination } from './authUtils.js';
import TNMIcon from '../../design-system/TNMIcon.jsx';
import { ParallaxHero, ScrollReveal, StaggerGroup, StaggerItem } from '../../design-system/motion/MotionSystem.jsx';

export default function AuthFrame({ kind, security = false, role, children }) {
  const location = useLocation();

  useLayoutEffect(() => {
    // Reset before paint, including a link to the current Auth route.
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
  }, [location.key]);

  const redirect = new URLSearchParams(location.search).get('redirect');
  const register = kind !== 'login';
  const tutor = kind === 'tutor';
  const iconName = security ? 'login_security' : kind === 'login' ? 'login_security' : tutor ? 'create_offering' : 'signup_account';

  const title = security
    ? <>Bảo vệ tài khoản và <em>quyền truy cập riêng.</em></>
    : kind === 'login'
      ? <>Chào mừng bạn trở lại <em>TutorNearMe.</em></>
      : tutor
        ? <>Chủ động xây hồ sơ và nhận lớp <em>phù hợp với bạn.</em></>
        : <>Bắt đầu hành trình học tập <em>đúng với bạn.</em></>;

  return (
    <div className="public-page auth-page">
      <PublicHeader kind="home" />
      <main className="auth-main">
        <div className="auth-shell">
          <section className="auth-story">
            <ParallaxHero offset={20}>
              <div className="auth-story__icon-badge">
                <TNMIcon name={iconName} size={148} animated />
              </div>
            </ParallaxHero>

            <span className="auth-story__mark">
              <Sparkles size={16} /> TUTORNEARME · {security ? 'BẢO MẬT V5' : register ? 'BẮT ĐẦU' : 'MỘT TÀI KHOẢN'}
            </span>

            <h1>{title}</h1>

            <p>
              {security
                ? 'Mỗi vai trò sở hữu mật khẩu, phương thức đăng nhập và phiên làm việc độc lập.'
                : kind === 'login'
                  ? 'Không cần chọn vai trò. Tài khoản của bạn sẽ đưa tới đúng không gian phù hợp.'
                  : tutor
                    ? 'Khai báo thông tin chuyên môn, khu vực và lịch dạy. Bạn có thể cập nhật hồ sơ sau.'
                    : 'Tạo tài khoản để lưu lựa chọn gia sư và theo dõi yêu cầu học của bạn.'}
            </p>

            <StaggerGroup as="div" stagger={0.08} className="auth-trust">
              <StaggerItem as="div">
                <div className="auth-trust__item">
                  <span className="auth-trust__icon">
                    <TNMIcon name="id_verified" size={36} animated confirmed={true} />
                  </span>
                  <p>
                    <strong>{security ? 'Phiên tách biệt theo vai trò' : kind === 'login' ? 'Một cửa đăng nhập' : 'Thông tin do bạn kiểm soát'}</strong>
                    <small>
                      {security
                        ? 'Đổi mật khẩu hay thu hồi phiên không ảnh hưởng vai trò còn lại.'
                        : kind === 'login'
                          ? 'Email hoặc số điện thoại chính được định tuyến theo đúng vai trò.'
                          : 'Các trường provider gửi về vẫn có thể chỉnh sửa.'}
                    </small>
                  </p>
                </div>
              </StaggerItem>

              <StaggerItem as="div">
                <div className="auth-trust__item">
                  <span className="auth-trust__icon">
                    <TNMIcon name="trusted_support" size={36} animated />
                  </span>
                  <p>
                    <strong>{security ? 'Xác minh khi đổi thông tin chính' : kind === 'login' ? 'Tự chuyển đúng không gian' : 'Mật khẩu TutorNearMe vẫn cần thiết'}</strong>
                    <small>
                      {security
                        ? 'Liên hệ chính mới cần xác nhận từ các vai trò phụ thuộc.'
                        : kind === 'login'
                          ? 'Người học, gia sư và admin vào đúng khu vực.'
                          : 'Provider chỉ hỗ trợ xác minh và điền thông tin có sẵn.'}
                    </small>
                  </p>
                </div>
              </StaggerItem>
            </StaggerGroup>

            {security ? (
              <div className="auth-story__switch">
                <Link to={role ? defaultDestination(role) : '/login'}>
                  {role ? 'Quay lại không gian làm việc' : 'Đến trang đăng nhập'}
                </Link>
              </div>
            ) : register ? (
              <div className="auth-story__switch">
                Đã có tài khoản? <Link to={authPath('/login', redirect)}>Đăng nhập ngay</Link>
              </div>
            ) : (
              <div className="auth-story__switch">
                Chưa có tài khoản? <Link to={authPath('/register', redirect)}>Đăng ký tài khoản</Link>
              </div>
            )}
          </section>

          <ScrollReveal variant="fade-up" delay={0.08}>
            {children}
          </ScrollReveal>
        </div>
      </main>
      <PublicFooter />
    </div>
  );
}
