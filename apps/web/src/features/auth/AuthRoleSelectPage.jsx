import { useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { ArrowRight, BookOpen, GraduationCap, KeyRound, Lock, PlusCircle, ShieldCheck } from 'lucide-react';
import AuthFrame from './AuthFrame.jsx';
import AuthLucianRadioCards from './AuthLucianRadioCards.jsx';
import useDemoAuth from './DemoAuthContext.jsx';
import { isApiMode } from '../../api/mode.js';
import { authPath } from './authUtils.js';
import { authSuccessTarget } from './AuthNavigation.jsx';
import { authErrorMessage } from './authErrors.js';
import TNMIcon from '../../design-system/TNMIcon.jsx';
import './auth-flow-pages.css';

const VALID_SCENARIOS = new Set(['tutor', 'learner', 'both', 'method_locked']);

function inferScenario(user, accounts, uidRoles, queryScenario) {
  if (queryScenario && VALID_SCENARIOS.has(queryScenario)) return queryScenario;
  const sourceList = Array.isArray(accounts) && accounts.length > 0 ? accounts : uidRoles;
  if (Array.isArray(sourceList) && sourceList.length > 0) {
    const roles = new Set(sourceList.map((a) => a.role));
    if (roles.has('tutor') && roles.has('learner')) return 'both';
    if (roles.has('tutor')) return 'tutor';
    if (roles.has('learner')) return 'learner';
  }
  if (user?.role === 'learner') return 'learner';
  return 'tutor';
}

function buildRoleOptions(scenario, pendingAccounts) {
  const tutorAccount = pendingAccounts?.find((a) => a.role === 'tutor');
  const learnerAccount = pendingAccounts?.find((a) => a.role === 'learner');

  if (scenario === 'tutor') {
    return [
      {
        id: 'open_tutor',
        action: 'open',
        role: 'tutor',
        accountId: tutorAccount?.id,
        title: 'Gia sư',
        badge: 'Đang mở',
        badgeTone: 'active',
        description: 'Mở hồ sơ Gia sư hiện có để quản lý lớp nhận, thời khóa biểu và thu nhập.',
        icon: <GraduationCap size={18} strokeWidth={1.5} />,
        testId: 'role-card-tutor',
      },
      {
        id: 'create_learner',
        action: 'create',
        targetRole: 'learner',
        title: 'Tạo vai trò Học viên',
        badge: 'Tạo vai trò mới',
        badgeTone: 'create',
        description: 'Mở thêm vai trò Học viên dưới cùng định danh. Ví, lớp học và đánh giá quản lý độc lập.',
        icon: <PlusCircle size={18} strokeWidth={1.5} />,
        testId: 'role-card-create-learner',
      },
    ];
  }

  if (scenario === 'learner') {
    return [
      {
        id: 'open_learner',
        action: 'open',
        role: 'learner',
        accountId: learnerAccount?.id,
        title: 'Học viên',
        badge: 'Đang mở',
        badgeTone: 'active',
        description: 'Mở hồ sơ Học viên hiện có để tìm gia sư, đặt lịch và theo dõi lớp học.',
        icon: <BookOpen size={18} strokeWidth={1.5} />,
        testId: 'role-card-learner',
      },
      {
        id: 'create_tutor',
        action: 'create',
        targetRole: 'tutor',
        title: 'Tạo vai trò Gia sư',
        badge: 'Tạo vai trò mới',
        badgeTone: 'create',
        description: 'Mở thêm vai trò Gia sư dưới cùng định danh. Dùng lại mật khẩu và kết quả eKYC còn hiệu lực.',
        icon: <PlusCircle size={18} strokeWidth={1.5} />,
        testId: 'role-card-create-tutor',
      },
    ];
  }

  if (scenario === 'method_locked') {
    return [
      {
        id: 'open_learner',
        action: 'open',
        role: 'learner',
        accountId: learnerAccount?.id,
        title: 'Học viên',
        badge: 'Đang mở',
        badgeTone: 'active',
        description: 'Phương thức vừa xác thực có quyền truy cập trực tiếp vào hồ sơ Học viên này.',
        icon: <BookOpen size={18} strokeWidth={1.5} />,
        testId: 'role-card-learner',
      },
      {
        id: 'locked_tutor',
        action: 'locked',
        role: 'tutor',
        locked: true,
        title: 'Gia sư',
        badge: 'Cần xác thực bổ sung',
        badgeTone: 'locked',
        description: 'Vai trò này đã tồn tại nhưng chưa cấp quyền cho phương thức vừa đăng nhập.',
        guidance:
          'Để mở hồ sơ Gia sư, hãy xác thực bằng phương thức đã cấp quyền (Email hoặc số điện thoại chính kèm mật khẩu TutorNearMe) hoặc bật liên kết phương thức trong Cài đặt bảo mật.',
        testId: 'role-card-tutor-locked',
        icon: <Lock size={18} strokeWidth={1.5} />,
      },
    ];
  }

  return [
    {
      id: 'open_tutor',
      action: 'open',
      role: 'tutor',
      accountId: tutorAccount?.id,
      title: 'Gia sư',
      badge: 'Đang mở',
      badgeTone: 'active',
      description: 'Mở không gian giảng dạy, quản lý gói môn dạy và lịch học chính thức.',
      icon: <GraduationCap size={18} strokeWidth={1.5} />,
      testId: 'role-card-tutor',
    },
    {
      id: 'open_learner',
      action: 'open',
      role: 'learner',
      accountId: learnerAccount?.id,
      title: 'Học viên',
      badge: 'Đang mở',
      badgeTone: 'active',
      description: 'Mở không gian học tập, quản lý yêu cầu học và ví học viên độc lập.',
      icon: <BookOpen size={18} strokeWidth={1.5} />,
      testId: 'role-card-learner',
    },
  ];
}

export default function AuthRoleSelectPage() {
  const auth = useDemoAuth();
  const location = useLocation();
  const navigate = useNavigate();

  const search = new URLSearchParams(location.search);
  const redirect = search.get('redirect');
  const queryScenario = search.get('scenario');
  const fromSource = search.get('from') || location.state?.fromEntry || 'login';
  const apiMode = isApiMode();
  const flowId = search.get('flow');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [recovery, setRecovery] = useState(null);
  const selection = auth.pendingFlow?.flowId === flowId && auth.pendingFlow?.state === 'account_selection_required'
    ? auth.pendingFlow : null;
  const [unavailableFlow, setUnavailableFlow] = useState(null);
  useEffect(() => {
    if (!apiMode || !flowId || selection || busy || recovery || auth.consumedSelectionFlow === flowId) return;
    let active = true;
    auth.readFlow(flowId).then(result => {
      if (active && (!result.ok || result.data?.state !== 'account_selection_required')) {
        const sourceError = result.status === 0 || result.status >= 500 ? authErrorMessage(result, 'login') : null;
        setUnavailableFlow({ id: flowId, sourceError });
      }
    });
    return () => { active = false; };
  }, [apiMode, flowId, selection, busy, recovery, auth.consumedSelectionFlow, auth.readFlow]);

  const uidRoles = useMemo(
    () => (!isApiMode() && auth.getUidRoles ? auth.getUidRoles(auth.user) : []),
    [auth.user, auth.getUidRoles],
  );
  const activeScenario = inferScenario(auth.user, auth.accounts, uidRoles, queryScenario);

  const options = useMemo(() => {
    if (!apiMode) return buildRoleOptions(activeScenario, auth.accounts);
    if (!selection) return [];
    const accounts = selection.accounts ?? [];
    const scenario = inferScenario(null, accounts, [], null);
    return buildRoleOptions(scenario, accounts).flatMap(option => {
      if (option.action === 'create') return selection.missingRole === option.targetRole ? [option] : [];
      const account = accounts.find(item => item.id === option.accountId);
      if (!account) return [];
      if (!account.selectable) return [{ ...option, action: 'locked', locked: true,
        badge: 'Cần phương thức khác', badgeTone: 'locked', testId: `${option.testId}-locked`,
        description: 'Phương thức vừa xác thực chưa mở được hồ sơ này.',
        guidance: 'Quay lại đăng nhập bằng phương thức đã được cấp cho hồ sơ này.',
        icon: <Lock size={18} strokeWidth={1.5} />,
      }];
      if (account.scope === 'onboarding') return [{ ...option, badge: 'Đang thiết lập', description: 'Tiếp tục các bước cần thiết để kích hoạt hồ sơ.' }];
      if (account.scope === 'limited') return [{ ...option, badge: 'Giới hạn', description: 'Mở hồ sơ để xem thông tin giới hạn truy cập.' }];
      return [option];
    });
  }, [apiMode, selection, activeScenario, auth.accounts]);

  const [selectedId, setSelectedId] = useState(options[0]?.id);
  useEffect(() => {
    setSelectedId((prev) => (options.some((opt) => opt.id === prev) ? prev : options[0]?.id));
  }, [options]);
  const currentOption = options.find((opt) => opt.id === selectedId) || options[0];

  const openLoadedUser = user => {
    const target = user.accessScope === 'onboarding'
      ? authPath(`/auth/create-role?target=${user.role}&resume=1`, redirect)
      : user.accessScope === 'limited' ? '/appeals' : authSuccessTarget(location.search, user.role);
    navigate(target, { replace: true });
  };

  const retryProfile = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const result = await auth.refreshUser();
      if (result.ok && result.user) openLoadedUser(result.user);
      else {
        const failure = result.status === 0 || result.status >= 500 ? { ...result, code: 'AUTH_PROFILE_LOAD_UNAVAILABLE' } : result;
        setRecovery(authErrorMessage(failure, 'session'));
      }
    } finally { setBusy(false); }
  };

  const handleProceed = async () => {
    setError('');
    if (currentOption.action === 'create') {
      const query = new URLSearchParams({ target: currentOption.targetRole });
      if (flowId) query.set('flow', flowId);
      navigate(authPath(`/auth/create-role?${query}`, redirect));
      return;
    }

    if (currentOption.action === 'locked') {
      navigate(authPath('/login', redirect));
      return;
    }

    if (apiMode) {
      setBusy(true);
      try {
        const res = await auth.selectAccount(flowId, currentOption.accountId);
        if (!res.ok) {
          if (res.selectionConsumed) setRecovery(authErrorMessage(res, 'session'));
          else setError(authErrorMessage(res, 'login'));
          return;
        }
        if (res.user) openLoadedUser(res.user);
      } finally {
        setBusy(false);
      }
      return;
    }

    if (!isApiMode() && auth.user && auth.selectDemoRole) {
      const switched = auth.selectDemoRole(currentOption.role);
      if (switched?.error) {
        setError(switched.error);
        return;
      }
    }

    navigate(authSuccessTarget(location.search, currentOption.role), { replace: true });
  };

  if (recovery) return (
    <AuthFrame kind="login">
      <section className="auth-card">
        <div className="afp-stack">
          <header className="auth-card__head"><h2>Chưa mở được hồ sơ</h2></header>
          <p role="alert" className="auth-message auth-message--error">{recovery}</p>
          <button type="button" className="auth-button auth-button--primary" disabled={busy} onClick={retryProfile}>
            {busy ? 'Đang tải hồ sơ…' : 'Thử tải lại hồ sơ'}
          </button>
          <p className="auth-form__foot"><Link to={authPath('/login', redirect)}>Quay lại đăng nhập</Link></p>
        </div>
      </section>
    </AuthFrame>
  );

  if (!currentOption) return (
    <AuthFrame kind="login">
      <section className="auth-card">
        <div className="afp-stack">
          {flowId && unavailableFlow?.id !== flowId && !selection ? <p className="auth-message auth-message--info" role="status">Đang tải vai trò…</p> :
          flowId && unavailableFlow?.id === flowId && unavailableFlow.sourceError ? (
            <>
              <header className="auth-card__head"><h2>Chưa tải được vai trò</h2></header>
              <p role="alert" className="auth-message auth-message--error">{unavailableFlow.sourceError}</p>
              <button type="button" className="auth-button auth-button--primary" onClick={() => navigate(0)}>Tải lại vai trò</button>
            </>
          ) : (
            <>
              <header className="auth-card__head"><h2>Hãy xác thực lại</h2></header>
              <p className="auth-form__foot"><Link to={authPath('/login', redirect)}>Quay lại đăng nhập</Link></p>
            </>
          )}
        </div>
      </section>
    </AuthFrame>
  );

  const ctaLabel =
    currentOption.action === 'create'
      ? `Tiếp tục: ${currentOption.title}`
      : currentOption.action === 'locked'
        ? 'Xác thực bằng phương thức khác'
        : `Mở hồ sơ ${currentOption.title}`;

  return (
    <AuthFrame kind="login">
      <section className="auth-card" aria-labelledby="auth-select-role-title">
        <header className="auth-card__head">
          <div className="auth-card__icon-header">
            <TNMIcon name="login_security" size={44} animated />
            <span>CHỌN VAI TRÒ SAU XÁC THỰC</span>
          </div>
          <h2 id="auth-select-role-title">Chọn hồ sơ để tiếp tục</h2>
          <p>
            {fromSource === 'register'
              ? 'Tài khoản của bạn đã sẵn sàng. Hãy mở hồ sơ đang có hoặc tạo thêm vai trò còn lại dưới cùng định danh.'
              : 'Xác nhận đúng vai trò bạn muốn mở trong phiên làm việc này, kể cả khi hiện chỉ có một vai trò.'}
          </p>
        </header>

        <div className="afp-stack">
          <AuthLucianRadioCards
            ariaLabel="Danh sách vai trò khả dụng"
            options={options}
            value={currentOption.id}
            onChange={(nextId) => {
              setSelectedId(nextId);
              setError('');
            }}
          />

          {currentOption.locked ? (
            <div className="afp-panel afp-panel--warn" data-testid="role-locked-guidance">
              <div className="afp-panel__head">
                <span className="afp-panel__icon" aria-hidden="true">
                  <KeyRound size={18} strokeWidth={1.5} />
                </span>
                <div>
                  <p className="afp-panel__title">Vai trò chưa cấp quyền cho phương thức này</p>
                  <p className="afp-panel__desc">{currentOption.guidance}</p>
                </div>
              </div>
            </div>
          ) : (
            <div className="afp-panel">
              <div className="afp-panel__head">
                <span className="afp-panel__icon" aria-hidden="true">
                  <ShieldCheck size={18} strokeWidth={1.5} />
                </span>
                <div>
                  <p className="afp-panel__title">Phiên làm việc tách biệt theo vai trò</p>
                  <p className="afp-panel__desc">
                    Ví, lớp học, đánh giá và quyền đăng nhập được quản lý độc lập cho từng vai trò Gia sư và Học viên.
                  </p>
                </div>
              </div>
            </div>
          )}

          {error && (
            <p className="auth-message auth-message--error" role="alert">
              {error}
            </p>
          )}

          <button
            type="button"
            className="auth-button auth-button--primary"
            disabled={busy}
            data-testid="role-select-submit"
            onClick={handleProceed}
          >
            <span>{busy ? 'Đang mở phiên…' : ctaLabel}</span>
            <ArrowRight size={18} strokeWidth={1.5} aria-hidden="true" />
          </button>

          <p className="auth-form__foot">
            Cần đổi tài khoản khác? <Link to={authPath('/login', redirect)}>Quay lại đăng nhập</Link>
            {auth.user && (
              <>
                {' '}· <Link to="/account/security">Cài đặt bảo mật</Link>
              </>
            )}
          </p>
        </div>
      </section>
    </AuthFrame>
  );
}
