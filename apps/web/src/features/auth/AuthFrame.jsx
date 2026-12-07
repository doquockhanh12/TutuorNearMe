import { useLayoutEffect } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { ArrowRight, ShieldCheck, Sparkles } from 'lucide-react';
import CinematicScene from '../../review/CinematicScene.jsx';
import { PublicFooter, PublicHeader } from '../public/PublicChrome.jsx';
import { authPath, defaultDestination } from './authUtils.js';

export default function AuthFrame({ kind, security = false, role, children }) {
  const location = useLocation();

  useLayoutEffect(() => {
    // Reset before paint, including a link to the current Auth route.
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
  }, [location.key]);

  const redirect = new URLSearchParams(location.search).get('redirect');
  const register = kind !== 'login';
  const tutor = kind === 'tutor';
  const isLearner = kind === 'learner';
  const sceneKind = tutor ? 'tutor' : isLearner ? 'learner' : 'home';

  const title = security
    ? <>Bảo vệ tài khoản và <em>quyền truy cập riêng.</em></>
    : kind === 'login'
      ? <>Chào mừng bạn trở lại <em>TutorNearMe.</em></>
      : tutor
        ? <>Chủ động xây hồ sơ và nhận lớp <em>phù hợp với bạn.</em></>
        : <>Bắt đầu hành trình học tập <em>đúng với bạn.</em></>;

  return (
    <div className={`public-page auth-page nl-v4${tutor ? ' auth-page--tutor' : isLearner ? ' auth-page--learner' : ''}`}>
      <PublicHeader kind="home" />

      <main className="auth-main">
        <CinematicScene kind={sceneKind} />

        <div className="auth-shell">
          <section className="auth-story">
            <span className="auth-story__mark">
              <Sparkles size={16} aria-hidden="true" /> TUTORNEARME ·{' '}
              {security ? 'BẢO MẬT V5' : register ? (tutor ? 'BẮT ĐẦU GIA SƯ' : 'BẮT ĐẦU NGƯỜI HỌC') : 'MỘT TÀI KHOẢN'}
            </span>

            <h1>{title}</h1>

            <p>
              {security
                ? 'Dùng một mật khẩu TutorNearMe để xác thực, rồi chọn vai trò bạn muốn mở.'
                : kind === 'login'
                  ? 'Xác thực một lần bằng tài khoản TutorNearMe, sau đó chọn hồ sơ hoặc mở thêm vai trò mới phù hợp.'
                  : tutor
                    ? 'Khai báo thông tin chuyên môn, khu vực và lịch dạy. Bạn có thể cập nhật hồ sơ sau.'
                    : 'Tạo tài khoản để lưu lựa chọn gia sư và theo dõi yêu cầu học của bạn.'}
            </p>

            <div className="auth-trust">
              <div>
                <span>
                  <ShieldCheck size={18} aria-hidden="true" />
                </span>
                <p>
                  <strong>
                    {security
                      ? 'Phiên tách biệt theo vai trò'
                      : kind === 'login'
                        ? 'Một cửa đăng nhập'
                        : 'Thông tin do bạn kiểm soát'}
                  </strong>
                  <small>
                    {security
                      ? 'Quyền đăng nhập và phiên làm việc được quản lý riêng cho từng vai trò.'
                      : kind === 'login'
                        ? 'Email hoặc số điện thoại chính được định tuyến theo đúng vai trò.'
                        : 'Các trường provider gửi về vẫn có thể chỉnh sửa.'}
                  </small>
                </p>
              </div>

              <div>
                <span>
                  <ArrowRight size={18} aria-hidden="true" />
                </span>
                <p>
                  <strong>
                    {security
                      ? 'Xác minh khi đổi thông tin chính'
                      : kind === 'login'
                        ? 'Chọn vai trò sau xác thực'
                        : 'Mật khẩu TutorNearMe vẫn cần thiết'}
                  </strong>
                  <small>
                    {security
                      ? 'Liên hệ chính mới cần xác nhận từ các vai trò phụ thuộc.'
                      : kind === 'login'
                        ? 'Luôn thấy rõ hồ sơ đang mở và quyền truy cập theo phương thức.'
                        : 'Provider chỉ hỗ trợ xác minh và điền thông tin có sẵn.'}
                  </small>
                </p>
              </div>
            </div>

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
                Chưa có tài khoản? <Link to={authPath('/register/start', redirect)}>Đăng ký tài khoản</Link>
              </div>
            )}
          </section>

          {children}
        </div>
      </main>

      <PublicFooter />
    </div>
  );
}
