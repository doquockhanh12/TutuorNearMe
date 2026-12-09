import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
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
import {
  createAppeal as createAppealApi,
  loadAppeals,
  loadAttendanceAppealTargets,
  respondToAppeal,
  submitAttendanceEventAppeal,
  submitNoShowAppeal,
} from '../../api/appeals.js';
import { appealLabels, appealTones, appealReasons, issueTargetId, selectAppeals } from '../domain/appeals.js';
import { defaultDestination } from '../auth/authUtils.js';
import LearnerHeader from '../learner/LearnerHeader.jsx';
import { TutorShell } from '../tutor/TutorPages.jsx';
import { PublicHeader } from '../public/PublicChrome.jsx';
import Badge from '../../components/Badge.jsx';
import Button from '../../components/Button.jsx';
import AppealForm from './AppealForm.jsx';
import AppealEvidence from './AppealEvidence.jsx';
import AccountDisciplineHistory from './AccountDisciplineHistory.jsx';
import TNMIcon from '../../design-system/TNMIcon.jsx';
import { PasswordEyeToggle } from '../../components/PasswordStrengthInput.jsx';
import { ScrollReveal, StaggerGroup, StaggerItem } from '../../design-system/motion/MotionSystem.jsx';
import './appeals.css';
import '../learner/learner-stitch-workspace.css';

function AppealAccess() {
  const { loginForAppeal } = useDemoAuth();
  const [identity, setIdentity] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');

  return (
    <div className="appeal-access-container">
      <ScrollReveal variant="scale-up">
        <form
          className="appeal-form appeal-access-form"
          onSubmit={(e) => {
            e.preventDefault();
            setError(loginForAppeal(identity, password).error || '');
          }}
        >
          <div className="appeal-access-icon-badge">
            <TNMIcon name="account_locked" size={84} animated />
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
            <div className="auth-password">
              <input
                type={showPassword ? 'text' : 'password'}
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                placeholder="••••••••"
              />
              <PasswordEyeToggle
                visible={showPassword}
                onToggle={() => setShowPassword((v) => !v)}
              />
            </div>
          </label>
          {error && <p className="appeal-error" role="alert">{error}</p>}
          <div className="appeal-access-buttons">
            <Button type="submit">Xác thực để kháng cáo</Button>
            <Link className="appeal-login-alt-link" to="/login?redirect=%2Fappeals">
              Đăng nhập thông thường
            </Link>
          </div>
        </form>
      </ScrollReveal>
    </div>
  );
}

const API_APPEAL_LABELS = {
  ...appealLabels,
  under_review: 'Đang xem xét',
};

const API_APPEAL_TONES = {
  ...appealTones,
  under_review: 'info',
};
const emptyAttendance = { ok: true, targets: [] };

function LessonAppealForm({ issues, lessonId, initialReason, onSubmit }) {
  const eligible = issues.filter(issue => issue.lessonId === lessonId && Number.isSafeInteger(issue.expectedRevision)
    && ['teaching_outcome', 'absence', 'attendance', 'termination', 'learning_material', 'financial_calculation'].includes(issue.issueKind || issue.category));
  const [selected, setSelected] = useState('0');
  const [content, setContent] = useState(initialReason);
  const [truthful, setTruthful] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async event => {
    event.preventDefault();
    const issue = eligible[Number(selected)];
    if (!issue || content.trim().length < 20 || !truthful) { setError('Chọn sự cố, nhập ít nhất 20 ký tự và xác nhận nội dung trung thực.'); return; }
    setBusy(true);
    const result = await onSubmit({ issueId: issue.id, reason: 'other', content: content.trim(), truthful: true,
      kind: issue.issueKind || issue.category, expectedRevision: issue.expectedRevision,
      subjectRole: issue.subjectRole, sourceId: issue.sourceId });
    setBusy(false);
    setError(result.error || '');
  };
  return <form className="appeal-form" onSubmit={submit}>
    <h2>Gửi kháng cáo buổi học</h2>
    <p data-testid="appeal-target-context">Buổi học: {lessonId}</p>
    {eligible.length ? <label>Sự cố đủ điều kiện<select value={selected} onChange={event => setSelected(event.target.value)}>
      {eligible.map((issue, index) => <option key={`${issue.id}-${index}`} value={index}>{issue.title}</option>)}
    </select></label> : <p>Chưa có sự cố đủ điều kiện để kháng cáo cho buổi học này.</p>}
    <label>Nội dung giải trình<textarea maxLength={10000} value={content} onChange={event => setContent(event.target.value)} /></label>
    <label><input type="checkbox" checked={truthful} onChange={event => setTruthful(event.target.checked)} /> Tôi xác nhận nội dung trung thực</label>
    {error && <p role="alert">{error}</p>}
    <button type="submit" disabled={!eligible.length || busy}>Gửi kháng cáo</button>
  </form>;
}

function isPendingAppealStatus(status) {
  return ['pending', 'in_review', 'under_review'].includes(status);
}

export default function UserAppealsPage() {
  const { user, logout } = useDemoAuth();
  const domain = useDemoDomain();
  const apiMode = isApiMode();
  const attendanceAvailable = user?.accessScope !== 'limited';
  const [searchParams] = useSearchParams();
  const paramSource = (searchParams.get('source') || '').trim();
  const paramTargetType = (searchParams.get('targetType') || '').trim();
  const paramTargetId = (searchParams.get('targetId') || '').trim();
  const paramTitle = (searchParams.get('title') || '').trim();
  const paramReason = (searchParams.get('reason') || '').trim();
  const scopedLessonId = paramTargetType === 'lesson' ? paramTargetId : '';
  const [feedback, setFeedback] = useState('');
  const [responseId, setResponseId] = useState(null);
  const [filterTab, setFilterTab] = useState('all');
  const [appealKindTab, setAppealKindTab] = useState('issue');
  const [apiState, setApiState] = useState({
    loading: false,
    error: '',
    appeals: [],
    issues: [],
    attendanceTargets: [],
    attendanceError: '',
  });
  const [selectedLessonId, setSelectedLessonId] = useState('');
  const [attendanceType, setAttendanceType] = useState('event');
  const [selectedEventId, setSelectedEventId] = useState('');
  const [attendanceReason, setAttendanceReason] = useState('');
  const [attendanceFormError, setAttendanceFormError] = useState('');
  const [attendanceSubmitting, setAttendanceSubmitting] = useState(false);

  const issueOpRef = useRef({ key: '', id: '' });
  const responseOpRef = useRef({ key: '', id: '' });
  const attendanceOpRef = useRef({ key: '', id: '' });

  const resolveOpId = (ref, key) => {
    if (ref.current.key !== key || !ref.current.id) {
      ref.current = { key, id: crypto.randomUUID() };
    }
    return ref.current.id;
  };

  const resetOpOnSettled = (ref, result) => {
    if (result?.ok || (result?.status && result.status >= 400 && result.status < 500)) {
      ref.current = { key: '', id: '' };
    }
  };

  const refreshApi = useCallback(async () => {
    setApiState((current) => ({ ...current, loading: true, error: '' }));
    const [appealsResult, targetsResult] = await Promise.all([
      loadAppeals(scopedLessonId),
      attendanceAvailable ? loadAttendanceAppealTargets() : emptyAttendance,
    ]);
    setApiState((current) => ({
      loading: false,
      error: appealsResult.ok ? '' : (appealsResult.error || current.error),
      appeals: appealsResult.ok ? appealsResult.appeals : current.appeals,
      issues: appealsResult.ok ? appealsResult.issues : current.issues,
      attendanceTargets: targetsResult.ok ? targetsResult.targets : current.attendanceTargets,
      attendanceError: targetsResult.ok ? '' : (targetsResult.error || ''),
    }));
    return appealsResult;
  }, [attendanceAvailable, scopedLessonId]);

  useEffect(() => {
    if (!apiMode || !user || !['learner', 'tutor'].includes(user.role)) return undefined;
    let active = true;
    setApiState((current) => ({ ...current, loading: true, error: '' }));
    Promise.all([loadAppeals(scopedLessonId), attendanceAvailable ? loadAttendanceAppealTargets() : emptyAttendance])
      .then(([appealsResult, targetsResult]) => {
        if (!active) return;
        setApiState((current) => ({
          loading: false,
          error: appealsResult.ok ? '' : (appealsResult.error || ''),
          appeals: appealsResult.ok ? appealsResult.appeals : current.appeals,
          issues: appealsResult.ok ? appealsResult.issues : current.issues,
          attendanceTargets: targetsResult.ok ? targetsResult.targets : current.attendanceTargets,
          attendanceError: targetsResult.ok ? '' : (targetsResult.error || ''),
        }));
      })
      .catch((error) => {
        if (active) setApiState((current) => ({ ...current, loading: false, error: error.message }));
      });
    return () => {
      active = false;
    };
  }, [apiMode, user?.id, user?.role, attendanceAvailable, scopedLessonId]);

  const attendanceTargets = attendanceAvailable ? apiState.attendanceTargets : emptyAttendance.targets;
  useEffect(() => {
    if (paramTargetType !== 'lesson' || !paramTargetId || !attendanceTargets.length) return;
    if (attendanceTargets.some((item) => item.lessonId === paramTargetId)) {
      setSelectedLessonId((prev) => prev || paramTargetId);
      setAppealKindTab('attendance');
    }
  }, [paramTargetType, paramTargetId, attendanceTargets]);
  const selectedAttendanceTarget = useMemo(
    () => attendanceTargets.find((item) => item.lessonId === selectedLessonId) || attendanceTargets[0] || null,
    [attendanceTargets, selectedLessonId]
  );

  const effectiveAttendanceType = useMemo(() => {
    if (!selectedAttendanceTarget) return 'event';
    if (attendanceType === 'event' && selectedAttendanceTarget.events?.length) return 'event';
    if (attendanceType === 'no-show' && selectedAttendanceTarget.noShowDecisions?.length) return 'no-show';
    return selectedAttendanceTarget.events?.length ? 'event' : 'no-show';
  }, [selectedAttendanceTarget, attendanceType]);

  const effectiveEventId = useMemo(() => {
    const events = selectedAttendanceTarget?.events || [];
    if (!events.length) return '';
    const matched = events.find((ev) => (ev.attendanceId || ev.id) === selectedEventId);
    return matched ? (matched.attendanceId || matched.id) : (events[0].attendanceId || events[0].id || '');
  }, [selectedAttendanceTarget, selectedEventId]);

  const handleAttendanceSubmit = async (event) => {
    event.preventDefault();
    if (!selectedAttendanceTarget) {
      setAttendanceFormError('Chưa có buổi học phù hợp để gửi kháng cáo.');
      return;
    }
    const trimmed = attendanceReason.trim();
    if (trimmed.length < 10 || trimmed.length > 2000) {
      setAttendanceFormError('Nội dung kháng cáo phải từ 10 đến 2.000 ký tự.');
      return;
    }
    if (effectiveAttendanceType === 'event' && !effectiveEventId) {
      setAttendanceFormError('Chọn sự kiện điểm danh cần kháng cáo.');
      return;
    }
    const key = JSON.stringify([
      effectiveAttendanceType,
      selectedAttendanceTarget.lessonId,
      effectiveEventId,
      trimmed,
    ]);
    const operationId = resolveOpId(attendanceOpRef, key);
    setAttendanceSubmitting(true);
    setAttendanceFormError('');
    try {
      const result = effectiveAttendanceType === 'event'
        ? await submitAttendanceEventAppeal(selectedAttendanceTarget.lessonId, effectiveEventId, {
            operationId,
            reason: trimmed,
          })
        : await submitNoShowAppeal(selectedAttendanceTarget.lessonId, {
            operationId,
            reason: trimmed,
          });
      resetOpOnSettled(attendanceOpRef, result);
      if (!result.ok) {
        setAttendanceFormError(result.error || 'Không gửi được kháng cáo điểm danh / vắng mặt.');
        return;
      }
      setAttendanceReason('');
      setFeedback(
        effectiveAttendanceType === 'event'
          ? `Đã gửi kháng cáo sự kiện điểm danh cho buổi ${selectedAttendanceTarget.subject}.`
          : `Đã gửi kháng cáo quyết định vắng mặt cho buổi ${selectedAttendanceTarget.subject}.`
      );
      await refreshApi();
    } catch (failure) {
      setAttendanceFormError(failure.message || 'Không gửi được kháng cáo.');
    } finally {
      setAttendanceSubmitting(false);
    }
  };

  const issues = apiMode ? apiState.issues : domain.issues.filter((i) => issueTargetId(domain, i) === user?.id);
  const appeals = apiMode ? apiState.appeals : selectAppeals(domain, user);

  const pendingCount = appeals.filter((a) => isPendingAppealStatus(a.status)).length;
  const resolvedCount = appeals.filter((a) => ['accepted', 'rejected'].includes(a.status)).length;

  const visibleAppeals = appeals.filter((a) => {
    if (filterTab === 'pending') return isPendingAppealStatus(a.status);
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
          <ShieldAlert size={18} /> Bạn có thể xem lịch sử vi phạm, gửi và theo dõi kháng cáo tại đây.
        </p>
      )}

      {apiMode && ['learner', 'tutor'].includes(user?.role) && user.accessScope !== 'onboarding' &&
        <AccountDisciplineHistory key={user.context} />}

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
          <StaggerGroup as="section" stagger={0.06} className="appeal-stats-grid" aria-label="Thống kê kháng cáo">
            <StaggerItem as="div">
              <div className="appeal-stat-card">
                <div className="appeal-stat-icon-wrap">
                  <TNMIcon name="report_issue" size={44} animated />
                </div>
                <div className="appeal-stat-content">
                  <div className="appeal-stat-label">Sự cố liên quan</div>
                  <div className="appeal-stat-value">{issues.length}</div>
                  <div className="appeal-stat-desc">Sự cố cần giải trình</div>
                </div>
              </div>
            </StaggerItem>

            <StaggerItem as="div">
              <div className="appeal-stat-card">
                <div className="appeal-stat-icon-wrap">
                  <TNMIcon name="user_appeal" size={44} animated />
                </div>
                <div className="appeal-stat-content">
                  <div className="appeal-stat-label">Kháng cáo đã gửi</div>
                  <div className="appeal-stat-value">{appeals.length}</div>
                  <div className="appeal-stat-desc">Tổng số hồ sơ</div>
                </div>
              </div>
            </StaggerItem>

            <StaggerItem as="div">
              <div className="appeal-stat-card">
                <div className="appeal-stat-icon-wrap">
                  <TNMIcon name="schedule" size={44} animated />
                </div>
                <div className="appeal-stat-content">
                  <div className="appeal-stat-label">Đang chờ xử lý</div>
                  <div className="appeal-stat-value">{pendingCount}</div>
                  <div className="appeal-stat-desc">Admin đang đối soát</div>
                </div>
              </div>
            </StaggerItem>

            <StaggerItem as="div">
              <div className="appeal-stat-card">
                <div className="appeal-stat-icon-wrap">
                  <TNMIcon name="success_badge" size={44} animated confirmed={true} />
                </div>
                <div className="appeal-stat-content">
                  <div className="appeal-stat-label">Đã có kết quả</div>
                  <div className="appeal-stat-value">{resolvedCount}</div>
                  <div className="appeal-stat-desc">Đã xử lý xong</div>
                </div>
              </div>
            </StaggerItem>
          </StaggerGroup>

          {/* 2-Column Working Area */}
          <ScrollReveal variant="fade-up">
            {apiMode && apiState.loading && <p role="status">Đang tải kháng cáo…</p>}
            {apiMode && apiState.error && <p role="alert" className="appeal-error">{apiState.error}</p>}
            <div className="appeal-page-grid">
              <div className="appeal-form-column">
                {apiMode && attendanceAvailable && (
                  <div className="appeal-mode-tabs" role="tablist" aria-label="Loại kháng cáo">
                    <button
                      type="button"
                      role="tab"
                      aria-selected={appealKindTab === 'issue'}
                      className={`appeal-filter-btn ${appealKindTab === 'issue' ? 'is-active' : ''}`}
                      onClick={() => setAppealKindTab('issue')}
                    >
                      Kháng cáo sự cố ({issues.length})
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={appealKindTab === 'attendance'}
                      className={`appeal-filter-btn ${appealKindTab === 'attendance' ? 'is-active' : ''}`}
                      onClick={() => setAppealKindTab('attendance')}
                    >
                      Điểm danh / Vắng mặt ({attendanceTargets.length})
                    </button>
                  </div>
                )}

                {apiMode && scopedLessonId ? <LessonAppealForm key={scopedLessonId} issues={issues} lessonId={scopedLessonId} initialReason={paramReason}
                  onSubmit={async values => {
                    const issue = apiState.issues.find(item => item.id === values.issueId && item.lessonId === scopedLessonId
                      && item.expectedRevision === values.expectedRevision && (item.issueKind || item.category) === values.kind);
                    if (!issue) return { error: 'Sự cố không còn đủ điều kiện.' };
                    const operationId = resolveOpId(issueOpRef, JSON.stringify(values));
                    const result = await createAppealApi({ ...values, operationId });
                    resetOpOnSettled(issueOpRef, result);
                    if (!result.ok) return { error: result.error };
                    setFeedback('Đã gửi kháng cáo.');
                    await refreshApi();
                    return {};
                  }} /> : (!apiMode || !attendanceAvailable || appealKindTab === 'issue') ? (
                  <AppealForm
                    issues={issues}
                    allowFiles={!apiMode}
                    initialReason={paramReason}
                    initialTargetId={paramTargetId}
                    initialTargetTitle={paramTitle}
                    initialTargetType={paramTargetType}
                    initialSource={paramSource}
                    onSubmit={async (values) => {
                      const targetType = values.targetType || paramTargetType || undefined;
                      const targetId = values.targetId || paramTargetId || undefined;
                      const targetTitle = values.targetTitle || paramTitle || undefined;
                      const source = values.source || paramSource || undefined;
                      if (!apiMode) {
                        if (
                          !values.issueId &&
                          targetType === 'class_post' &&
                          targetId &&
                          typeof domain.reportSuspiciousClass === 'function'
                        ) {
                          const reportResult = domain.reportSuspiciousClass({
                            classPostId: targetId,
                            reason: values.content,
                          });
                          if (reportResult?.error) return { error: reportResult.error };
                          setFeedback(`Đã gửi báo cáo tin lớp ${targetId} (${reportResult.issueId}) đến Admin.`);
                          return {};
                        }
                        const result = domain.createAppeal({
                          ...values,
                          ...(targetType ? { targetType } : {}),
                          ...(targetId ? { targetId } : {}),
                          ...(targetTitle ? { targetTitle } : {}),
                          ...(source ? { source } : {}),
                        });
                        if (result.id) setFeedback(`Đã gửi kháng cáo ${result.id}.`);
                        return result;
                      }
                      const opKey = JSON.stringify([
                        values.issueId,
                        targetType || '',
                        targetId || '',
                        values.reason,
                        values.content,
                      ]);
                      const selectedIssue = scopedLessonId && apiState.issues.find(issue => issue.id === values.issueId && issue.lessonId === scopedLessonId);
                      if (scopedLessonId && (!selectedIssue || !Number.isSafeInteger(selectedIssue.expectedRevision))) {
                        return { error: 'Chọn sự cố đủ điều kiện của buổi học này.' };
                      }
                      const operationId = resolveOpId(issueOpRef, opKey);
                      const result = await createAppealApi({
                        ...values,
                        ...(selectedIssue ? { kind: selectedIssue.issueKind || selectedIssue.category,
                          expectedRevision: selectedIssue.expectedRevision, subjectRole: selectedIssue.subjectRole,
                          sourceId: selectedIssue.sourceId } : {}),
                        ...(targetType ? { targetType } : {}),
                        ...(targetId ? { targetId } : {}),
                        ...(targetTitle ? { targetTitle } : {}),
                        ...(source ? { source } : {}),
                        operationId,
                      });
                      resetOpOnSettled(issueOpRef, result);
                      if (!result.ok) return { error: result.error };
                      setFeedback(`Đã gửi kháng cáo ${result.data.id}.`);
                      await refreshApi();
                      return {};
                    }}
                  />
                ) : (
                  <form className="appeal-form" onSubmit={handleAttendanceSubmit} noValidate>
                    <div className="appeal-form-header">
                      <div className="appeal-form-header__top">
                        <TNMIcon name="schedule" size={38} animated />
                        <h2>Kháng cáo điểm danh & Vắng mặt</h2>
                      </div>
                      <p>
                        Gửi giải trình khi ảnh/GPS điểm danh bị từ chối hoặc có quyết định vắng mặt (no-show) cần Admin xem xét lại.
                      </p>
                    </div>

                    {apiState.attendanceError && (
                      <p className="appeal-error" role="alert">{apiState.attendanceError}</p>
                    )}

                    {!attendanceTargets.length ? (
                      <p className="appeal-field-hint">
                        Chưa có buổi học nào có sự kiện điểm danh hoặc quyết định vắng mặt để kháng cáo.
                      </p>
                    ) : (
                      <>
                        <label>
                          Buổi học liên quan
                          <select
                            value={selectedAttendanceTarget?.lessonId || ''}
                            onChange={(e) => {
                              setSelectedLessonId(e.target.value);
                              setSelectedEventId('');
                              setAttendanceFormError('');
                            }}
                          >
                            {attendanceTargets.map((target) => (
                              <option key={target.lessonId} value={target.lessonId}>
                                {target.subject} · {target.startsAt ? new Date(target.startsAt).toLocaleString('vi-VN') : target.lessonId}
                              </option>
                            ))}
                          </select>
                        </label>

                        <label>
                          Hạng mục kháng cáo
                          <select
                            value={effectiveAttendanceType}
                            onChange={(e) => {
                              setAttendanceType(e.target.value);
                              setAttendanceFormError('');
                            }}
                          >
                            {selectedAttendanceTarget?.events?.length > 0 && (
                              <option value="event">
                                Sự kiện điểm danh ({selectedAttendanceTarget.events.length})
                              </option>
                            )}
                            {selectedAttendanceTarget?.noShowDecisions?.length > 0 && (
                              <option value="no-show">
                                Quyết định vắng mặt / No-show ({selectedAttendanceTarget.noShowDecisions.length})
                              </option>
                            )}
                          </select>
                        </label>

                        {effectiveAttendanceType === 'event' && (
                          <label>
                            Sự kiện điểm danh
                            <select
                              value={effectiveEventId}
                              onChange={(e) => {
                                setSelectedEventId(e.target.value);
                                setAttendanceFormError('');
                              }}
                            >
                              {(selectedAttendanceTarget?.events || []).map((ev) => {
                                const evId = ev.attendanceId || ev.id;
                                return (
                                  <option key={evId} value={evId}>
                                    {ev.eventType === 'check_out' ? 'Check-out' : 'Check-in'} · {ev.verificationResult || 'recorded'} · {ev.recordedAt ? new Date(ev.recordedAt).toLocaleString('vi-VN') : evId}
                                  </option>
                                );
                              })}
                            </select>
                          </label>
                        )}

                        {effectiveAttendanceType === 'no-show' && selectedAttendanceTarget?.noShowDecisions?.length > 0 && (
                          <div className="appeal-admin-response">
                            <p>
                              <strong>Quyết định mới nhất:</strong>{' '}
                              {selectedAttendanceTarget.noShowDecisions[0].decision} (rev {selectedAttendanceTarget.noShowDecisions[0].revision})
                              {selectedAttendanceTarget.noShowDecisions[0].reason
                                ? ` — ${selectedAttendanceTarget.noShowDecisions[0].reason}`
                                : ''}
                            </p>
                          </div>
                        )}

                        <div className="appeal-textarea-wrapper">
                          <label>
                            Nội dung giải trình điểm danh / vắng mặt
                            <textarea
                              value={attendanceReason}
                              onChange={(e) => setAttendanceReason(e.target.value)}
                              rows={5}
                              minLength={10}
                              maxLength={2000}
                              placeholder="Mô tả lý do, thời điểm tại lớp, lỗi thiết bị/GPS hoặc hoàn cảnh cần đối chiếu..."
                            />
                          </label>
                          <div className="appeal-textarea-meta">
                            <span>Từ 10 đến 2.000 ký tự</span>
                            <span>{attendanceReason.trim().length}/2.000 ký tự</span>
                          </div>
                        </div>

                        {attendanceFormError && (
                          <p className="appeal-error" role="alert">{attendanceFormError}</p>
                        )}

                        <Button type="submit" disabled={attendanceSubmitting || !selectedAttendanceTarget}>
                          {attendanceSubmitting
                            ? 'Đang gửi...'
                            : effectiveAttendanceType === 'no-show'
                              ? 'Gửi kháng cáo vắng mặt'
                              : 'Gửi kháng cáo điểm danh'}
                        </Button>
                      </>
                    )}
                  </form>
                )}
              </div>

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
                    <TNMIcon name="trusted_support" size={76} animated />
                    <p className="appeal-history-empty">Bạn chưa gửi kháng cáo.</p>
                  </div>
                )}

                {appeals.length > 0 && visibleAppeals.length === 0 && (
                  <p className="appeal-history-empty">Không có hồ sơ kháng cáo nào trong mục này.</p>
                )}

                <StaggerGroup as="div" stagger={0.05} className="appeal-records-list">
                  {visibleAppeals.map((a) => (
                    <StaggerItem key={a.id} as="div">
                      <article className="appeal-record">
                        <header>
                          <strong>
                            {a.issueId} · {a.id}
                          </strong>
                          <Badge tone={API_APPEAL_TONES[a.status] || 'neutral'}>
                            {API_APPEAL_LABELS[a.status] || a.status}
                          </Badge>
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
                          {appealReasons[a.reason] || a.reason}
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

                        {isPendingAppealStatus(a.status) && !(apiMode && a.responses.some((r) => r.accountId === user?.id)) && (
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
                                const opKey = JSON.stringify([a.id, values.content]);
                                const operationId = resolveOpId(responseOpRef, opKey);
                                const result = await respondToAppeal(a.id, { ...values, operationId });
                                resetOpOnSettled(responseOpRef, result);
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
                    </StaggerItem>
                  ))}
                </StaggerGroup>
                {apiMode && attendanceTargets.some((t) => t.noShowAppeals?.length > 0) && (
                  <div className="appeal-attendance-history">
                    <h3>Kháng cáo điểm danh / vắng mặt gần đây</h3>
                    <div className="appeal-records-list">
                      {attendanceTargets.flatMap((t) =>
                        (t.noShowAppeals || []).map((item) => (
                          <article key={item.id} className="appeal-record">
                            <header>
                              <strong>{t.subject}</strong>
                              <Badge tone="info">No-show</Badge>
                            </header>
                            <div className="appeal-record-body">
                              <p className="appeal-prose">{item.reason}</p>
                            </div>
                            <small className="appeal-record-time">
                              <Clock size={13} /> {item.createdAt ? new Date(item.createdAt).toLocaleString('vi-VN') : t.lessonId}
                            </small>
                          </article>
                        ))
                      )}
                    </div>
                  </div>
                )}
              </section>
            </div>
          </ScrollReveal>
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
        <ScrollReveal variant="fade-up">
          <header className="appeal-hero-header">
            <div className="appeal-hero-header__top">
              <TNMIcon name="user_appeal" size={76} animated />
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
        </ScrollReveal>
        {content}
      </main>
    </div>
  );
}
