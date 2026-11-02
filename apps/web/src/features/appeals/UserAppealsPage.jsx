import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  LogOut,
  ShieldCheck,
  ShieldAlert,
  Clock,
  CheckCircle2,
} from 'lucide-react';
import useDemoAuth from '../auth/DemoAuthContext.jsx';
import useDemoDomain from '../domain/DemoDomainContext.jsx';
import { isApiMode } from '../../api/mode.js';
import { createAppeal as createAppealApi, loadAppeals, respondToAppeal } from '../../api/appeals.js';
import { appealLabels, appealTones, appealReasons, issueTargetId, selectAppeals } from '../domain/appeals.js';
import { defaultDestination } from '../auth/authUtils.js';
import LearnerHeader from '../learner/LearnerHeader.jsx';
import { TutorShell } from '../tutor/TutorPages.jsx';
import { PublicHeader } from '../public/PublicChrome.jsx';
import Badge from '../../components/Badge.jsx';
import Button from '../../components/Button.jsx';
import AppealForm from './AppealForm.jsx';
import AppealEvidence from './AppealEvidence.jsx';
import TNMIcon from '../../design-system/TNMIcon.jsx';
import './appeals.css';
import '../learner/learner-stitch-workspace.css';

function AppealAccess() {
  const { loginForAppeal } = useDemoAuth();
  const [identity, setIdentity] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');

  return (
    <div className="appeal-access-container">
      <form
        className="appeal-form appeal-access-form"
        onSubmit={(e) => {
          e.preventDefault();
          setError(loginForAppeal(identity, password).error || '');
        }}
      >
        <div className="appeal-access-icon-badge">
          <TNMIcon name="account_locked" size={54} animated />
        </div>
        <h2>Xác thực tài khoản</h2>
        <p>
          Tài khoản bị tạm khóa vẫn có thể xác thực tại đây để gửi kháng cáo. Phiên này không mở quyền sử dụng các khu vực khác.
        </p>
        <label>
          Tài khoản
          <input
            autoComplete="username"
            value={identity}
            onChange={(e) => setIdentity(e.target.value)}
            required
            placeholder="Username / Email / SĐT"
          />
        </label>
        <label>
          Mật khẩu
          <input
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
            placeholder="••••••••"
          />
        </label>
        {error && <p className="appeal-error" role="alert">{error}</p>}
        <div className="appeal-access-buttons">
          <Button type="submit">Xác thực để kháng cáo</Button>
          <Link className="appeal-login-alt-link" to="/login?redirect=%2Fappeals">
            Đăng nhập thông thường
          </Link>
        </div>
      </form>
    </div>
  );
}

export default function UserAppealsPage() {
  const { user, logout } = useDemoAuth();
  const domain = useDemoDomain();
  const apiMode = isApiMode();
  const [feedback, setFeedback] = useState('');
  const [responseId, setResponseId] = useState(null);
  const [filterTab, setFilterTab] = useState('all');
  const [apiState, setApiState] = useState({ loading: false, error: '', appeals: [], issues: [] });

  const refreshApi = useCallback(async () => {
    setApiState((current) => ({ ...current, loading: true, error: '' }));
    const result = await loadAppeals();
    setApiState(
      result.ok
        ? { loading: false, error: '', appeals: result.appeals, issues: result.issues }
        : (current) => ({ ...current, loading: false, error: result.error })
    );
    return result;
  }, []);

  useEffect(() => {
    if (!apiMode || !user || !['learner', 'tutor'].includes(user.role)) return undefined;
    let active = true;
    setApiState((current) => ({ ...current, loading: true, error: '' }));
    loadAppeals()
      .then((result) => {
        if (!active) return;
        setApiState(
          result.ok
            ? { loading: false, error: '', appeals: result.appeals, issues: result.issues }
            : (current) => ({ ...current, loading: false, error: result.error })
        );
      })
      .catch((error) => {
        if (active) setApiState((current) => ({ ...current, loading: false, error: error.message }));
      });
    return () => {
      active = false;
    };
  }, [apiMode, user?.id, user?.role]);

  const issues = apiMode ? apiState.issues : domain.issues.filter((i) => issueTargetId(domain, i) === user?.id);
  const appeals = apiMode ? apiState.appeals : selectAppeals(domain, user);

  const pendingCount = appeals.filter((a) => ['pending', 'in_review'].includes(a.status)).length;
  const resolvedCount = appeals.filter((a) => ['accepted', 'rejected'].includes(a.status)).length;

  const visibleAppeals = appeals.filter((a) => {
    if (filterTab === 'pending') return ['pending', 'in_review'].includes(a.status);
    if (filterTab === 'resolved') return ['accepted', 'rejected'].includes(a.status);
    return true;
  });

  const actions = user && (
    <>
      <span>@{user.username}</span>
      {!user.appealOnly && <Link to={defaultDestination(user.role)}>Về khu vực của tôi</Link>}
      <button className="learner-logout" onClick={logout} type="button">
        <LogOut size={17} /> Đăng xuất
      </button>
    </>
  );

  const content = (
    <>
      {user?.appealOnly && (
        <p className="appeal-notice">
          <ShieldAlert size={18} /> Phiên này chỉ cho phép gửi và theo dõi kháng cáo.
        </p>
      )}

      {!user ? (
        apiMode ? (
          <p className="appeal-notice" role="status">
            Đăng nhập bằng tài khoản đã xác thực để xem và gửi kháng cáo. Tài khoản bị khóa cần quy trình truy cập kháng cáo riêng.
          </p>
        ) : (
          <AppealAccess />
        )
      ) : user.role === 'admin' ? (
        <div style={{ padding: '32px 0' }}>
          <Link to="/admin/appeals" className="button button--primary">
            Mở trang xét duyệt kháng cáo
          </Link>
        </div>
      ) : (
        <>
          {/* Summary Metric Cards with Coral Bloom Icons */}
          <section className="appeal-stats-grid" aria-label="Thống kê kháng cáo">
            <div className="appeal-stat-card">
              <div className="appeal-stat-icon-wrap">
                <TNMIcon name="report_issue" size={36} animated />
              </div>
              <div className="appeal-stat-content">
                <div className="appeal-stat-label">Sự cố liên quan</div>
                <div className="appeal-stat-value">{issues.length}</div>
                <div className="appeal-stat-desc">Sự cố cần giải trình</div>
              </div>
            </div>

            <div className="appeal-stat-card">
              <div className="appeal-stat-icon-wrap">
                <TNMIcon name="user_appeal" size={36} animated />
              </div>
              <div className="appeal-stat-content">
                <div className="appeal-stat-label">Kháng cáo đã gửi</div>
                <div className="appeal-stat-value">{appeals.length}</div>
                <div className="appeal-stat-desc">Tổng số hồ sơ</div>
              </div>
            </div>

            <div className="appeal-stat-card">
              <div className="appeal-stat-icon-wrap">
                <TNMIcon name="schedule" size={36} animated />
              </div>
              <div className="appeal-stat-content">
                <div className="appeal-stat-label">Đang chờ xử lý</div>
                <div className="appeal-stat-value">{pendingCount}</div>
                <div className="appeal-stat-desc">Admin đang đối soát</div>
              </div>
            </div>

            <div className="appeal-stat-card">
              <div className="appeal-stat-icon-wrap">
                <TNMIcon name="success_badge" size={36} animated />
              </div>
              <div className="appeal-stat-content">
                <div className="appeal-stat-label">Đã có kết quả</div>
                <div className="appeal-stat-value">{resolvedCount}</div>
                <div className="appeal-stat-desc">Đã xử lý xong</div>
              </div>
            </div>
          </section>

          {/* 2-Column Working Area */}
          <div className="appeal-page-grid">
            {apiMode && apiState.loading && <p role="status">Đang tải kháng cáo…</p>}
            {apiMode && apiState.error && <p role="alert" className="appeal-error">{apiState.error}</p>}

            <AppealForm
              issues={issues}
              allowFiles={!apiMode}
              onSubmit={async (values) => {
                if (!apiMode) {
                  const result = domain.createAppeal(values);
                  if (result.id) setFeedback(`Đã gửi kháng cáo ${result.id}.`);
                  return result;
                }
                const result = await createAppealApi(values);
                if (!result.ok) return { error: result.error };
                setFeedback(`Đã gửi kháng cáo ${result.data.id}.`);
                await refreshApi();
                return {};
              }}
            />

            <section className="appeal-history">
              <div className="appeal-history-top">
                <h2>Kháng cáo của tôi</h2>
                {appeals.length > 0 && (
                  <div className="appeal-history-filter-tabs">
                    <button
                      type="button"
                      className={`appeal-filter-btn ${filterTab === 'all' ? 'is-active' : ''}`}
                      onClick={() => setFilterTab('all')}
                    >
                      Tất cả ({appeals.length})
                    </button>
                    <button
                      type="button"
                      className={`appeal-filter-btn ${filterTab === 'pending' ? 'is-active' : ''}`}
                      onClick={() => setFilterTab('pending')}
                    >
                      Đang xử lý ({pendingCount})
                    </button>
                    <button
                      type="button"
                      className={`appeal-filter-btn ${filterTab === 'resolved' ? 'is-active' : ''}`}
                      onClick={() => setFilterTab('resolved')}
                    >
                      Đã xong ({resolvedCount})
                    </button>
                  </div>
                )}
              </div>

              {feedback && (
                <p role="status" className="appeal-feedback-banner">
                  {feedback}
                </p>
              )}

              {!appeals.length && (
                <div className="appeal-history-empty-wrap">
                  <TNMIcon name="trusted_support" size={56} animated />
                  <p className="appeal-history-empty">Bạn chưa gửi kháng cáo.</p>
                </div>
              )}

              {appeals.length > 0 && visibleAppeals.length === 0 && (
                <p className="appeal-history-empty">Không có hồ sơ kháng cáo nào trong mục này.</p>
              )}

              <div className="appeal-records-list">
                {visibleAppeals.map((a) => (
                  <article key={a.id} className="appeal-record">
                    <header>
                      <strong>
                        {a.issueId} · {a.id}
                      </strong>
                      <Badge tone={appealTones[a.status]}>{appealLabels[a.status]}</Badge>
                    </header>

                    <div className="appeal-stepper">
                      <div className="appeal-step is-completed">
                        <CheckCircle2 size={13} /> Gửi hồ sơ
                      </div>
                      <div className={`appeal-step-line ${a.status !== 'pending' ? 'is-completed' : ''}`} />
                      <div className={`appeal-step ${a.status !== 'pending' ? 'is-completed' : 'is-active'}`}>
                        <Clock size={13} /> Thụ lý đối soát
                      </div>
                      <div className={`appeal-step-line ${['accepted', 'rejected'].includes(a.status) ? 'is-completed' : ''}`} />
                      <div className={`appeal-step ${['accepted', 'rejected'].includes(a.status) ? 'is-completed' : ''}`}>
                        <ShieldCheck size={13} /> Kết luận
                      </div>
                    </div>

                    <div className="appeal-record-reason-tag">
                      {appealReasons[a.reason]}
                    </div>

                    <div className="appeal-record-body">
                      <p className="appeal-prose">{a.content}</p>
                    </div>

                    <small className="appeal-record-time">
                      <Clock size={13} /> {new Date(a.createdAt).toLocaleString('vi-VN')}
                    </small>

                    <details>
                      <summary>Xem bằng chứng đã gửi</summary>
                      <AppealEvidence evidence={a.evidence} />
                      {(a.responses || []).map((r, index) => (
                        <section key={r.id || index} style={{ marginTop: '12px' }}>
                          <p className="appeal-prose">{r.content}</p>
                          <AppealEvidence evidence={r.evidence || []} />
                        </section>
                      ))}
                    </details>

                    {a.reviewNote && (
                      <div className="appeal-admin-response">
                        <p>
                          <strong>Phản hồi Admin:</strong> {a.reviewNote}
                        </p>
                      </div>
                    )}

                    {['pending', 'in_review'].includes(a.status) && !(apiMode && a.responses.some((r) => r.accountId === user?.id)) && (
                      <div style={{ marginTop: '14px' }}>
                        <Button
                          variant="secondary"
                          onClick={() => setResponseId(responseId === a.id ? null : a.id)}
                        >
                          {responseId === a.id ? 'Đóng biểu mẫu phản hồi' : 'Bổ sung giải trình'}
                        </Button>
                      </div>
                    )}
                    {apiMode && a.responses.some((r) => r.accountId === user?.id) && (
                      <p className="appeal-field-hint">Bạn đã gửi phản hồi cho hồ sơ này.</p>
                    )}

                    {responseId === a.id && (
                      <div className="appeal-response-form-wrap">
                        <AppealForm
                          response
                          onSubmit={async (values) => {
                            if (!apiMode) {
                              const result = domain.submitAppealEvidence(a.id, values);
                              if (!result?.error) {
                                setFeedback(`Đã bổ sung giải trình cho ${a.id}.`);
                                setResponseId(null);
                              }
                              return result || {};
                            }
                            const result = await respondToAppeal(a.id, values);
                            if (!result.ok) return { error: result.error };
                            setFeedback(`Đã bổ sung giải trình cho ${a.id}.`);
                            setResponseId(null);
                            await refreshApi();
                            return {};
                          }}
                          allowFiles={!apiMode}
                        />
                      </div>
                    )}
                  </article>
                ))}
              </div>
            </section>
          </div>
        </>
      )}
    </>
  );

  if (user?.role === 'tutor' && !user.appealOnly) {
    return (
      <TutorShell
        title="Kháng cáo"
        subtitle="Đề nghị xem xét lại báo cáo khi có hiểu nhầm, tố cáo oan hoặc hoàn cảnh cần được đối chiếu."
      >
        <div className="appeal-workspace">{content}</div>
      </TutorShell>
    );
  }

  return (
    <div className="public-page public-page--learner learner-search-page wallet-page learner-stitch density-comfortable appeal-page-wrapper">
      {user?.role === 'learner' && !user.appealOnly ? (
        <LearnerHeader stitch />
      ) : (
        <PublicHeader kind="learner" navigation={[]} actions={actions} />
      )}
      <main id="main-content" className="learner-container learner-dashboard-main appeal-page">
        <header className="appeal-hero-header">
          <div className="appeal-hero-header__top">
            <TNMIcon name="user_appeal" size={48} animated />
            <div>
              <div className="appeal-hero-kicker">
                <ShieldCheck size={14} /> BẢO VỆ QUYỀN LỢI TÀI KHOẢN
              </div>
              <h1>Kháng cáo</h1>
            </div>
          </div>
          <p className="appeal-hero-desc">
            Đề nghị xem xét lại báo cáo khi có hiểu nhầm, tố cáo oan hoặc hoàn cảnh cần được đối chiếu.
          </p>
        </header>
        {content}
      </main>
    </div>
  );
}
