import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { ArrowRight, UserCheck, UserPlus } from 'lucide-react';
import AuthFrame from './AuthFrame.jsx';
import AuthLucianRadioCards from './AuthLucianRadioCards.jsx';
import useDemoAuth from './DemoAuthContext.jsx';
import { isApiMode } from '../../api/mode.js';
import { authPath } from './authUtils.js';
import TNMIcon from '../../design-system/TNMIcon.jsx';
import './auth-flow-pages.css';

export default function RegisterEntryPage() {
  const { user } = useDemoAuth();
  const location = useLocation();
  const navigate = useNavigate();

  const search = new URLSearchParams(location.search);
  const redirect = search.get('redirect');
  const isTutor = search.get('role') === 'tutor';

  const [branch, setBranch] = useState('new');

  const options = [
    {
      id: 'new',
      title: 'Chưa có tài khoản',
      badge: 'Đăng ký mới',
      badgeTone: 'create',
      description: 'Tạo tài khoản TutorNearMe bằng email hoặc số điện thoại chính và đặt mật khẩu.',
      icon: <UserPlus size={18} strokeWidth={1.5} />,
      testId: 'register-entry-new',
    },
    {
      id: 'existing',
      title: 'Đã có tài khoản',
      badge: 'Mở / thêm vai trò',
      badgeTone: 'active',
      description: 'Xác thực để mở hồ sơ đang có hoặc tạo thêm vai trò cho tài khoản này.',
      icon: <UserCheck size={18} strokeWidth={1.5} />,
      testId: 'register-entry-existing',
    },
  ];

  const handleContinue = () => {
    if (branch === 'new') {
      navigate(authPath(isTutor ? '/register?role=tutor' : '/register', redirect), { state: { newAccount: true } });
      return;
    }
    if (user && !isApiMode()) {
      navigate('/auth/select-role?from=register');
      return;
    }
    navigate(authPath('/login', redirect), {
      state: { postAuthTarget: '/auth/select-role', fromEntry: 'register' },
    });
  };

  return (
    <AuthFrame kind={isTutor ? 'tutor' : 'learner'}>
      <section className="auth-card auth-card--register" aria-labelledby="register-entry-title">
        <header className="auth-card__head">
          <div className="auth-card__icon-header">
            <TNMIcon name={isTutor ? 'create_offering' : 'signup_account'} size={44} animated />
            <span>BẮT ĐẦU TẠO TÀI KHOẢN</span>
          </div>
          <h2 id="register-entry-title">Bạn đã từng đăng ký tài khoản với TutorNearMe chưa?</h2>
          <p>
            Nếu đã có tài khoản Học viên hoặc Gia sư, bạn có thể xác thực để mở hồ sơ hoặc tạo thêm vai trò dưới cùng định danh.
          </p>
        </header>

        <div className="afp-stack">
          <AuthLucianRadioCards
            ariaLabel="Chọn trạng thái tài khoản"
            options={options}
            value={branch}
            onChange={setBranch}
          />

          <button
            type="button"
            className="auth-button auth-button--primary"
            data-testid="register-entry-continue"
            onClick={handleContinue}
          >
            <span>{branch === 'new' ? 'Tiếp tục đăng ký tài khoản mới' : 'Tiếp tục xác thực tài khoản'}</span>
            <ArrowRight size={18} strokeWidth={1.5} aria-hidden="true" />
          </button>

          <p className="auth-form__foot">
            Đã có tài khoản? <Link to={authPath('/login', redirect)}>Đăng nhập ngay</Link> ·{' '}
            <Link to="/policies">Điều khoản &amp; Chính sách</Link>
          </p>
        </div>
      </section>
    </AuthFrame>
  );
}
