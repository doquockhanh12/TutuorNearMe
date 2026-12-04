import { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Clock,
  Eye,
  FileCheck2,
  Lock,
  RotateCcw,
  Search,
  ShieldAlert,
  Unlock,
  X,
} from 'lucide-react';
import Avatar from '../../components/Avatar.jsx';
import Badge from '../../components/Badge.jsx';
import Button from '../../components/Button.jsx';
import AdminShell from './AdminShell.jsx';
import AdminApiWorkspace from './AdminApiWorkspace.jsx';
import AdminBlindMediaPanel from './AdminBlindMediaPanel.jsx';
import { isApiMode } from '../../api/mode.js';
import AdminSlideOver from './AdminSlideOver.jsx';
import AdminSuspensionConfirmation from './AdminSuspensionConfirmation.jsx';
import TNMIcon from '../../design-system/TNMIcon.jsx';
import {
  useAdminTutors,
  tutorModerationLabels,
  tutorModerationTones,
} from '../domain/useAdminDomain.js';

export function formatRecordCount(visibleCount, totalCount) {
  return `Hiển thị ${visibleCount} / ${totalCount} bản ghi`;
}

export function formatAdminDate(dateStr, fallback = 'Chưa xác định') {
  if (!dateStr) return fallback;
  if (typeof dateStr === 'string' && (dateStr.includes('/') || dateStr.includes('trước') || dateStr.startsWith('Hôm'))) {
    return dateStr;
  }
  try {
    const d = new Date(dateStr);
    if (!isNaN(d.getTime())) {
      return d.toLocaleDateString('vi-VN', {
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      });
    }
  } catch {
    /* fallback */
  }
  return dateStr;
}

function formatLeaseCountdown(expiresAt, nowMs) {
  if (!expiresAt) return '15:00';
  const remainingSec = Math.max(0, Math.floor((expiresAt - nowMs) / 1000));
  const mins = String(Math.floor(remainingSec / 60)).padStart(2, '0');
  const secs = String(remainingSec % 60).padStart(2, '0');
  return `${mins}:${secs}`;
}

const DIRECTORY_TABS = ['Tất cả', 'Đã xác minh', 'Cần bổ sung', 'Tạm khóa'];

export default function AdminTutorsPage() {
  return isApiMode() ? <AdminTutorsApiWorkspace /> : <AdminTutorsPageDemo />;
}

function AdminTutorsApiWorkspace() {
  const [section, setSection] = useState('credentials');

  return (
    <AdminShell title="Gia sư & Kiểm duyệt nội dung">
      <div className="admin-page-head">
        <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
          <div className="admin-header-icon-box">
            <TNMIcon name="tutor_profile" size={32} />
          </div>
          <div>
            <h1>Gia sư &amp; Hàng chờ kiểm duyệt ẩn danh</h1>
            <p>
              Kiểm duyệt chứng chỉ và video giới thiệu theo phiên 15 phút ẩn danh tính, tách biệt với danh sách gia sư và xác thực thật giả.
            </p>
          </div>
        </div>
      </div>

      <div className="admin-tabs" role="tablist" aria-label="Phân khu quản lý gia sư">
        <button
          type="button"
          role="tab"
          aria-selected={section === 'credentials'}
          className={`admin-tab ${section === 'credentials' ? 'is-active' : ''}`}
          onClick={() => setSection('credentials')}
        >
          Hàng chờ chứng chỉ (Blind)
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={section === 'videos'}
          className={`admin-tab ${section === 'videos' ? 'is-active' : ''}`}
          onClick={() => setSection('videos')}
        >
          Hàng chờ video (Blind)
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={section === 'directory'}
          className={`admin-tab ${section === 'directory' ? 'is-active' : ''}`}
          onClick={() => setSection('directory')}
        >
          Danh bạ gia sư
        </button>
      </div>

      {section === 'credentials' && <AdminBlindMediaPanel kind="credentials" />}
      {section === 'videos' && <AdminBlindMediaPanel kind="videos" />}
      {section === 'directory' && (
        <>
          <div className="admin-info-callout" role="status" style={{ marginTop: 14, marginBottom: 12 }}>
            <ShieldAlert size={20} aria-hidden="true" />
            <div>
              <strong>Duyệt hồ sơ chờ qua hàng đợi ẩn danh</strong>
              <p>
                Các chứng chỉ và video giới thiệu đang chờ duyệt được phân phối tự động qua tab Hàng chờ chứng chỉ (Blind) và Hàng chờ video (Blind) để bảo đảm công bằng và ẩn danh tính.
              </p>
            </div>
          </div>
          <AdminApiWorkspace kind="tutors" embedded hidePendingTutorActions />
        </>
      )}
    </AdminShell>
  );
}

function AdminTutorsPageDemo() {
  const { tutors, approveTutor, rejectTutor, setTutorSuspension } = useAdminTutors();

  const [section, setSection] = useState('blind_queue');
  const [activeTab, setActiveTab] = useState('Tất cả');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedTutorId, setSelectedTutorId] = useState(null);
  const [rejecting, setRejecting] = useState(false);
  const [rejectionReason, setRejectionReason] = useState('');
  const [rejectError, setRejectError] = useState('');

  const [feedback, setFeedback] = useState(null);
  const [suspensionTarget, setSuspensionTarget] = useState(null);
  const [reviewLease, setReviewLease] = useState(null);
  const [leaseExpired, setLeaseExpired] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [lastDecision, setLastDecision] = useState(null);
  const [verifiedDocsByTutor, setVerifiedDocsByTutor] = useState({});

  const pendingQueue = useMemo(() => {
    const pending = tutors.filter((t) => t.moderationStatus === 'pending');
    return [...pending].sort((a, b) => {
      const ta = Date.parse(a.submissionDate || a.submittedAt || 0) || 0;
      const tb = Date.parse(b.submissionDate || b.submittedAt || 0) || 0;
      return ta - tb;
    });
  }, [tutors]);

  useEffect(() => {
    if (!reviewLease) return undefined;
    const checkExpiry = () => {
      const now = Date.now();
      setNowMs(now);
      if (reviewLease.expiresAt <= now) {
        setReviewLease(null);
        setLeaseExpired(true);
        setRejecting(false);
        setRejectError('');
      }
    };
    checkExpiry();
    const timer = setInterval(checkExpiry, 500);
    return () => clearInterval(timer);
  }, [reviewLease]);

  const claimedTutor = useMemo(() => {
    if (!reviewLease?.tutorId) return null;
    return tutors.find((t) => t.id === reviewLease.tutorId && t.moderationStatus === 'pending') || null;
  }, [reviewLease, tutors]);

  const selectedTutor = useMemo(
    () => tutors.find((t) => t.id === selectedTutorId) || null,
    [tutors, selectedTutorId]
  );

  const getDocKey = (doc, idx) => doc?.id || `${doc?.type || 'doc'}-${doc?.side || idx}`;
  const isLeaseActiveFor = (tutorId) =>
    Boolean(tutorId && reviewLease?.tutorId === tutorId && reviewLease.expiresAt > nowMs);
  const isDocVerified = (tutorId, doc, idx) =>
    doc?.verified === true || Boolean(verifiedDocsByTutor[tutorId]?.[getDocKey(doc, idx)]);
  const allDocsVerified = (tutor) => {
    const docs = tutor?.verificationDocuments || [];
    if (!docs.length) return true;
    return docs.every((doc, idx) => isDocVerified(tutor.id, doc, idx));
  };

  const handleClaimNextBlind = () => {
    if (!pendingQueue.length) {
      setFeedback({ type: 'info', message: 'Hiện không còn hồ sơ gia sư nào đang chờ duyệt trong hàng đợi.' });
      return;
    }
    const nextTutor = pendingQueue[0];
    const claimedAt = Date.now();
    setNowMs(claimedAt);
    setLeaseExpired(false);
    setLastDecision(null);
    setRejecting(false);
    setRejectionReason('');
    setRejectError('');
    setFeedback(null);
    setReviewLease({
      tutorId: nextTutor.id,
      queueNumber: 1,
      claimedAt,
      expiresAt: claimedAt + 15 * 60 * 1000,
    });
  };

  const handleReturnToQueue = () => {
    setReviewLease(null);
    setLeaseExpired(false);
    setRejecting(false);
    setRejectionReason('');
    setRejectError('');
    setFeedback({ type: 'info', message: 'Đã trả hồ sơ về hàng đợi duyệt ẩn danh.' });
  };

  const handleTriggerLeaseExpiry = () => {
    if (!reviewLease) return;
    setReviewLease((prev) => (prev ? { ...prev, expiresAt: Date.now() - 1000 } : null));
  };

  const handleVerifyDoc = (tutorId, doc, idx) => {
    if (!isLeaseActiveFor(tutorId)) return;
    const key = getDocKey(doc, idx);
    setVerifiedDocsByTutor((prev) => ({
      ...prev,
      [tutorId]: { ...(prev[tutorId] || {}), [key]: true },
    }));
  };

  const directoryTutors = useMemo(() => {
    return tutors.filter((t) => {
      if (t.moderationStatus === 'pending') return false;
      if ((activeTab === 'Đã duyệt' || activeTab === 'Đã xác minh') && t.moderationStatus !== 'approved') return false;
      if ((activeTab === 'Cần bổ sung' || activeTab === 'Đã từ chối') && t.moderationStatus !== 'rejected') return false;
      if (activeTab === 'Tạm khóa' && t.moderationStatus !== 'suspended') return false;

      if (!searchQuery.trim()) return true;
      const q = searchQuery.trim().toLocaleLowerCase('vi-VN');
      const nameMatch = t.name?.toLocaleLowerCase('vi-VN').includes(q);
      const uniMatch = (t.university || t.school)?.toLocaleLowerCase('vi-VN').includes(q);
      const subjectsMatch = t.subjects?.some((s) => s.toLocaleLowerCase('vi-VN').includes(q));
      const emailMatch = t.email?.toLocaleLowerCase('vi-VN').includes(q);
      return nameMatch || uniMatch || subjectsMatch || emailMatch;
    });
  }, [tutors, activeTab, searchQuery]);

  const handleOpenDrawer = (tutorId) => {
    setSelectedTutorId(tutorId);
    setRejecting(false);
    setRejectionReason('');
    setRejectError('');
  };

  const handleCloseDrawer = () => {
    setSelectedTutorId(null);
    setRejecting(false);
    setRejectionReason('');
    setRejectError('');
  };

  const handleApprove = (id) => {
    const target = tutors.find((t) => t.id === id);
    const queueNum = reviewLease?.queueNumber || 1;
    approveTutor(id);
    setRejecting(false);
    if (reviewLease?.tutorId === id) {
      setReviewLease(null);
      setLastDecision({ status: 'approved', queueNumber: queueNum, tutorName: target?.name || '' });
    }
    setFeedback({
      type: 'success',
      message: `Đã phê duyệt hồ sơ gia sư chờ duyệt #${queueNum}${target?.name ? ` (${target.name})` : ''} thành công!`,
    });
  };

  const handleStartReject = () => {
    setRejecting(true);
    setRejectionReason('');
    setRejectError('');
  };

  const handleConfirmReject = (id) => {
    if (!rejectionReason || !rejectionReason.trim()) {
      setRejectError('Vui lòng cung cấp lý do từ chối hồ sơ.');
      return;
    }
    const target = tutors.find((t) => t.id === id);
    const queueNum = reviewLease?.queueNumber || 1;
    rejectTutor(id, rejectionReason.trim());
    setRejecting(false);
    setRejectionReason('');
    setRejectError('');
    if (reviewLease?.tutorId === id) {
      setReviewLease(null);
      setLastDecision({ status: 'rejected', queueNumber: queueNum, tutorName: target?.name || '' });
    }
    setFeedback({
      type: 'danger',
      message: `Đã từ chối hồ sơ gia sư chờ duyệt #${queueNum}${target?.name ? ` (${target.name})` : ''}.`,
    });
  };

  const handleToggleSuspend = (id) => {
    const target = tutors.find((t) => t.id === id);
    setSelectedTutorId(null);
    setSuspensionTarget(target);
  };

  const confirmSuspension = (id, willSuspend, reason) => {
    const result = setTutorSuspension(id, willSuspend, reason);
    if (result?.error) return result;
    const target = tutors.find((t) => t.id === id);
    setFeedback({
      type: willSuspend ? 'danger' : 'info',
      message: willSuspend
        ? `Đã tạm khóa tài khoản của gia sư ${target?.name || ''}.`
        : `Đã mở khóa tài khoản của gia sư ${target?.name || ''}.`,
    });
    return result;
  };

  const nonPendingCount = tutors.filter((t) => t.moderationStatus !== 'pending').length;

  return (
    <AdminShell title="Quản lý gia sư">
      <div className="admin-page-head">
        <div className="admin-page-head__title-group">
          <div className="admin-page-head__avatar-badge">
            <TNMIcon name="tutor_profile" size={42} />
          </div>
          <div>
            <span className="eyebrow">KIỂM DUYỆT ẨN DANH &amp; DANH BẠ</span>
            <h1>Quản lý Gia sư</h1>
            <p>Đối chiếu hồ sơ chờ duyệt theo hàng đợi ẩn danh FIFO (giữ phiên 15 phút) và tra cứu danh bạ gia sư đã xử lý.</p>
          </div>
        </div>
      </div>

      <div className="admin-tabs" role="tablist" aria-label="Phân khu quản lý gia sư" style={{ marginBottom: 16 }}>
        <button
          type="button"
          role="tab"
          aria-selected={section === 'blind_queue'}
          className={`admin-tab ${section === 'blind_queue' ? 'is-active' : ''}`}
          onClick={() => setSection('blind_queue')}
        >
          Hàng đợi duyệt ẩn danh ({pendingQueue.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={section === 'directory'}
          className={`admin-tab ${section === 'directory' ? 'is-active' : ''}`}
          onClick={() => setSection('directory')}
        >
          Danh bạ gia sư ({nonPendingCount})
        </button>
      </div>

      {feedback && (
        <div className={`admin-feedback-banner admin-feedback-banner--${feedback.type}`} role="status">
          <span>{feedback.message}</span>
          <button type="button" onClick={() => setFeedback(null)} aria-label="Đóng thông báo">✕</button>
        </div>
      )}

      {section === 'blind_queue' ? (
        <section className="admin-card admin-blind-queue" aria-label="Hàng đợi duyệt ẩn danh">
          <div className="admin-blind-queue__header">
            <div>
              <h2>Hàng đợi duyệt ẩn danh (FIFO)</h2>
              <p className="admin-blind-queue__subtitle">
                Quản trị viên nhận tuần tự từng hồ sơ vào phiên đối chiếu 15 phút; họ tên, email và số điện thoại được ẩn cho đến khi hoàn tất quyết định.
              </p>
            </div>
            {!claimedTutor && (
              <div className="admin-blind-queue__actions">
                <Button
                  type="button"
                  variant="primary"
                  data-testid="claim-next-blind-tutor-btn"
                  disabled={pendingQueue.length === 0}
                  onClick={handleClaimNextBlind}
                >
                  {lastDecision ? 'Chuyển hồ sơ tiếp theo' : 'Nhận hồ sơ tiếp theo'}
                </Button>
              </div>
            )}
          </div>

          <div className="admin-kpi-row">
            <div className="admin-api-detail-card">
              <span className="admin-api-detail-label">Số hồ sơ chờ duyệt</span>
              <strong className="admin-api-detail-value">{pendingQueue.length} hồ sơ</strong>
            </div>
            <div className="admin-api-detail-card">
              <span className="admin-api-detail-label">SLA phiên đối chiếu</span>
              <strong className="admin-api-detail-value">15 phút / hồ sơ</strong>
            </div>
            <div className="admin-api-detail-card">
              <span className="admin-api-detail-label">Trạng thái phiên hiện tại</span>
              <strong className="admin-api-detail-value">
                {claimedTutor
                  ? `Đang giữ #${reviewLease.queueNumber} (${formatLeaseCountdown(reviewLease.expiresAt, nowMs)})`
                  : leaseExpired
                    ? 'Phiên đã hết hạn'
                    : 'Chưa nhận phiên'}
              </strong>
            </div>
          </div>

          {leaseExpired && !claimedTutor && (
            <div className="admin-feedback-banner admin-feedback-banner--danger" role="status" data-testid="blind-lease-expired-banner">
              <span>Phiên đối chiếu 15 phút đã hết hạn — hồ sơ đã tự động trả về hàng đợi</span>
              <Button
                type="button"
                variant="primary"
                size="sm"
                data-testid="claim-next-blind-tutor-btn"
                disabled={pendingQueue.length === 0}
                onClick={handleClaimNextBlind}
              >
                Nhận hồ sơ tiếp theo
              </Button>
            </div>
          )}

          {lastDecision && !claimedTutor && !leaseExpired && (
            <div className="admin-blind-empty" role="status">
              <div className="admin-blind-empty__icon">
                <FileCheck2 size={28} aria-hidden="true" />
              </div>
              <h3>
                {lastDecision.status === 'approved'
                  ? `Đã phê duyệt Hồ sơ gia sư chờ duyệt #${lastDecision.queueNumber}`
                  : `Đã từ chối Hồ sơ gia sư chờ duyệt #${lastDecision.queueNumber}`}
              </h3>
              <p className="admin-api-muted" style={{ marginBottom: 14 }}>
                {pendingQueue.length > 0
                  ? `Còn ${pendingQueue.length} hồ sơ đang chờ trong hàng đợi ẩn danh.`
                  : 'Tất cả hồ sơ chờ duyệt trong hàng đợi đã được xử lý.'}
              </p>
              <Button
                type="button"
                variant="primary"
                data-testid="claim-next-blind-tutor-btn"
                disabled={pendingQueue.length === 0}
                onClick={handleClaimNextBlind}
              >
                Chuyển hồ sơ tiếp theo
              </Button>
            </div>
          )}

          {!claimedTutor && !lastDecision && !leaseExpired && (
            <div className="admin-blind-empty">
              <div className="admin-blind-empty__icon">
                <FileCheck2 size={28} aria-hidden="true" />
              </div>
              {pendingQueue.length > 0 ? (
                <>
                  <h3>Sẵn sàng đối chiếu hồ sơ tiếp theo</h3>
                  <p className="admin-api-muted" style={{ marginBottom: 14 }}>
                    Hệ thống sẽ cấp ngẫu nhiên theo thứ tự FIFO 1 hồ sơ đã ẩn danh tính trong 15 phút.
                  </p>
                  <Button
                    type="button"
                    variant="primary"
                    data-testid="claim-next-blind-tutor-btn"
                    onClick={handleClaimNextBlind}
                  >
                    Nhận hồ sơ tiếp theo
                  </Button>
                </>
              ) : (
                <>
                  <h3>Hàng đợi duyệt ẩn danh đang trống</h3>
                  <p className="admin-api-muted">Không có hồ sơ gia sư mới cần đối chiếu.</p>
                </>
              )}
            </div>
          )}

          {claimedTutor && reviewLease && (
            <div className="admin-blind-task-grid" data-testid="blind-dossier-card">
              <div className="admin-blind-preview-card">
                <div className="admin-blind-task-meta">
                  <div>
                    <span className="admin-blind-kicker">PHIÊN ĐỐI CHIẾU ẨN DANH</span>
                    <h3>Hồ sơ gia sư chờ duyệt #{reviewLease.queueNumber}</h3>
                  </div>
                  <div className="admin-blind-badges">
                    <Badge tone="warning" dot>
                      <Clock size={13} style={{ marginRight: 4 }} aria-hidden="true" />
                      {formatLeaseCountdown(reviewLease.expiresAt, nowMs)}
                    </Badge>
                    <Badge tone="info">Thông tin cá nhân đã ẩn</Badge>
                  </div>
                </div>

                <dl className="admin-blind-specs">
                  <div>
                    <dt>Trường Đại học / Đơn vị</dt>
                    <dd>{claimedTutor.university || claimedTutor.school || 'Chưa cập nhật'}</dd>
                  </div>
                  <div>
                    <dt>Môn đăng ký dạy</dt>
                    <dd>{claimedTutor.subjects?.join(', ') || 'Chưa có'}</dd>
                  </div>
                  <div>
                    <dt>Cấp độ giảng dạy</dt>
                    <dd>{claimedTutor.levels?.join(', ') || 'Chưa cung cấp'}</dd>
                  </div>
                  <div>
                    <dt>Học phí đề xuất</dt>
                    <dd>{claimedTutor.price ? `${claimedTutor.price.toLocaleString('vi-VN')} đ / buổi` : 'Chưa định giá'}</dd>
                  </div>
                </dl>

                <div className="admin-detail-group" style={{ marginBottom: 14 }}>
                  <h4 className="admin-detail-group__title">Giới thiệu chuyên môn (ẩn danh)</h4>
                  <p className="admin-detail-text">
                    {claimedTutor.intro || claimedTutor.bio || 'Chưa có nội dung tự giới thiệu.'}
                  </p>
                </div>

                <div className="admin-verification-docs">
                  <h4 className="admin-detail-group__title">
                    <FileCheck2 size={16} aria-hidden="true" /> Tài liệu &amp; Thẻ cần đối chiếu
                  </h4>
                  {!(claimedTutor.verificationDocuments || []).length && (
                    <p className="admin-api-muted">Chưa có tài liệu đính kèm.</p>
                  )}
                  {(claimedTutor.verificationDocuments || []).map((doc, idx) => {
                    const verified = isDocVerified(claimedTutor.id, doc, idx);
                    return (
                      <div className="admin-doc-item" key={doc.id || idx}>
                        <div className="admin-doc-item__icon">
                          <FileCheck2 size={20} />
                        </div>
                        <div className="admin-doc-item__info">
                          <strong>{doc.name || doc.title || 'Tài liệu người dùng cung cấp'}</strong>
                          <small>
                            {doc.side === 'front'
                              ? 'Mặt trước thẻ sinh viên'
                              : doc.side === 'back'
                                ? 'Mặt sau thẻ sinh viên'
                                : 'Tài liệu minh chứng'}
                          </small>
                          {doc.dataUrl?.startsWith('data:image/') && (
                            <a href={doc.dataUrl} target="_blank" rel="noreferrer">
                              <img
                                className="admin-document-preview"
                                src={doc.dataUrl}
                                alt={doc.side === 'back' ? 'Mặt sau thẻ sinh viên' : 'Mặt trước thẻ sinh viên'}
                              />
                            </a>
                          )}
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                          <Badge tone={verified ? 'success' : 'warning'} dot>
                            {verified ? 'Đã đối chiếu' : 'Chờ đối chiếu'}
                          </Badge>
                          {!verified && (
                            <Button
                              type="button"
                              variant="secondary"
                              size="xs"
                              onClick={() => handleVerifyDoc(claimedTutor.id, doc, idx)}
                            >
                              Xác nhận đã đối chiếu
                            </Button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="admin-blind-decision-card">
                <h3>Quyết định kiểm duyệt</h3>
                <p className="admin-blind-decision-card__hint">
                  Đối chiếu đầy đủ tài liệu trước khi phê duyệt, hoặc trả hồ sơ về hàng đợi nếu cần chuyển người xử lý khác.
                </p>

                {rejecting && (
                  <div className="admin-reject-box" role="region" aria-label="Lý do từ chối hồ sơ">
                    <h4>Lý do từ chối hồ sơ</h4>
                    <textarea
                      className="admin-textarea"
                      value={rejectionReason}
                      onChange={(e) => {
                        setRejectionReason(e.target.value);
                        if (rejectError) setRejectError('');
                      }}
                      placeholder="Ví dụ: Ảnh thẻ sinh viên bị mờ, chứng chỉ chưa hợp lệ..."
                      rows={3}
                    />
                    {rejectError && <p className="admin-form-error" role="alert">{rejectError}</p>}
                    <div className="admin-reject-box__actions">
                      <Button
                        type="button"
                        variant="primary"
                        size="xs"
                        onClick={() => handleConfirmReject(claimedTutor.id)}
                      >
                        Xác nhận từ chối
                      </Button>
                      <Button
                        type="button"
                        variant="quiet"
                        size="xs"
                        onClick={() => setRejecting(false)}
                      >
                        Hủy
                      </Button>
                    </div>
                  </div>
                )}

                <div className="admin-blind-submit-row">
                  {!rejecting && (
                    <>
                      <Button
                        type="button"
                        variant="primary"
                        size="sm"
                        disabled={!allDocsVerified(claimedTutor) || !isLeaseActiveFor(claimedTutor.id)}
                        onClick={() => handleApprove(claimedTutor.id)}
                      >
                        <Check size={16} /> Phê duyệt
                      </Button>
                      <Button
                        type="button"
                        variant="danger"
                        size="sm"
                        onClick={handleStartReject}
                      >
                        <X size={16} /> Từ chối
                      </Button>
                    </>
                  )}
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={handleReturnToQueue}
                  >
                    <RotateCcw size={15} /> Trả hồ sơ về hàng đợi
                  </Button>
                  <Button
                    type="button"
                    variant="quiet"
                    size="xs"
                    data-testid="expire-blind-lease-btn"
                    onClick={handleTriggerLeaseExpiry}
                  >
                    Đánh dấu quá hạn phiên
                  </Button>
                </div>

                {!allDocsVerified(claimedTutor) && (
                  <p className="admin-api-muted" style={{ margin: 0, fontSize: '0.82rem' }}>
                    Cần xác nhận đã đối chiếu toàn bộ giấy tờ đính kèm để mở nút Phê duyệt.
                  </p>
                )}
              </div>
            </div>
          )}
        </section>
      ) : (
        <>
          {pendingQueue.length > 0 && (
            <div className="admin-info-callout" role="status" style={{ marginBottom: 14 }}>
              <FileCheck2 size={20} aria-hidden="true" />
              <div>
                <strong>{pendingQueue.length} hồ sơ đang chờ trong hàng đợi duyệt ẩn danh</strong>
                <p>
                  Để bảo đảm công bằng, các hồ sơ chưa nhận phiên chỉ được mở trong Hàng đợi duyệt ẩn danh.{' '}
                  <button
                    type="button"
                    className="admin-link-more"
                    style={{ background: 'none', border: 0, padding: 0, cursor: 'pointer' }}
                    onClick={() => setSection('blind_queue')}
                  >
                    Mở hàng đợi duyệt ẩn danh
                  </button>
                </p>
              </div>
            </div>
          )}

          <div className="admin-filter-bar">
            <div className="admin-tabs" role="tablist" aria-label="Lọc danh bạ gia sư">
              {DIRECTORY_TABS.map((tab) => (
                <button
                  key={tab}
                  type="button"
                  role="tab"
                  aria-selected={activeTab === tab}
                  className={`admin-tab ${activeTab === tab ? 'is-active' : ''}`}
                  onClick={() => setActiveTab(tab)}
                >
                  {tab}
                </button>
              ))}
            </div>

            <div className="admin-filter-bar__search">
              <Search size={16} aria-hidden="true" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Tìm theo tên, trường, môn dạy..."
                aria-label="Tìm kiếm gia sư"
              />
            </div>
          </div>

          <div className="admin-record-counter">
            <span>{formatRecordCount(directoryTutors.length, nonPendingCount)}</span>
          </div>

          <div className="admin-section admin-table-section">
            <div className="admin-table-scroll" tabIndex="0" role="region" aria-label="Bảng danh bạ gia sư">
              <table className="admin-table admin-table--tutors">
                <thead>
                  <tr>
                    <th>Gia sư</th>
                    <th>Môn có thể dạy</th>
                    <th>Học phí</th>
                    <th>Thời gian gửi</th>
                    <th>Trạng thái</th>
                    <th>Thao tác</th>
                  </tr>
                </thead>
                <tbody>
                  {directoryTutors.map((tutor) => {
                    const tone = tutorModerationTones[tutor.moderationStatus] || 'neutral';
                    const label = tutorModerationLabels[tutor.moderationStatus] || tutor.moderationStatus;

                    return (
                      <tr key={tutor.id}>
                        <td>
                          <div className="admin-person">
                            <Avatar
                              initials={tutor.initials || tutor.name.slice(0, 2)}
                              name={tutor.name}
                              tone="blue"
                              size="xs"
                            />
                            <div>
                              <strong title={tutor.name}>{tutor.name}</strong>
                              <small title={tutor.university || tutor.school || 'Chưa cập nhật trường'}>{tutor.university || tutor.school || 'Chưa cập nhật trường'}</small>
                            </div>
                          </div>
                        </td>
                        <td>
                          <span className="admin-tags-cell" title={tutor.subjects?.join(', ') || 'Chưa chọn'}>
                            {tutor.subjects?.join(', ') || 'Chưa chọn'}
                          </span>
                        </td>
                        <td>
                          <strong>{tutor.price ? `${tutor.price.toLocaleString('vi-VN')} đ` : 'Chưa định giá'}</strong>
                          <small>/buổi</small>
                        </td>
                        <td>
                          <span className="admin-cell-truncate" title={formatAdminDate(tutor.submissionDate || tutor.submitted, 'Mới cập nhật')}>
                            {formatAdminDate(tutor.submissionDate || tutor.submitted, 'Mới cập nhật')}
                          </span>
                        </td>
                        <td>
                          <Badge tone={tone} dot>{label}</Badge>
                        </td>
                        <td className="admin-table__actions-cell">
                          <div className="admin-row-actions">
                            <button
                              type="button"
                              onClick={() => handleOpenDrawer(tutor.id)}
                              aria-label={`Xem chi tiết hồ sơ ${tutor.name}`}
                              title="Xem chi tiết"
                            >
                              <Eye size={17} />
                            </button>
                            {tutor.moderationStatus === 'approved' && (
                              <button
                                type="button"
                                onClick={() => handleToggleSuspend(tutor.id)}
                                aria-label={`Tạm khóa tài khoản ${tutor.name}`}
                                title="Tạm khóa tài khoản"
                              >
                                <Lock size={17} />
                              </button>
                            )}
                            {tutor.moderationStatus === 'suspended' && (
                              <button
                                type="button"
                                onClick={() => handleToggleSuspend(tutor.id)}
                                aria-label={`Mở khóa tài khoản ${tutor.name}`}
                                title="Mở khóa tài khoản"
                              >
                                <Unlock size={17} />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                  {directoryTutors.length === 0 && (
                    <tr>
                      <td colSpan="6" className="admin-table__empty">
                        <div className="admin-empty-wrap">
                          <TNMIcon name="no_applications" size={48} />
                          <p>Không có gia sư nào phù hợp với bộ lọc và từ khóa tìm kiếm.</p>
                        </div>
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {/* Slide-over Drawer for Directory Tutor details */}
      <AdminSlideOver
        open={Boolean(selectedTutor)}
        onClose={handleCloseDrawer}
        title={selectedTutor?.name || 'Chi tiết hồ sơ gia sư'}
        subtitle={selectedTutor?.university || selectedTutor?.school}
        badge={
          selectedTutor && (
            <Badge
              tone={tutorModerationTones[selectedTutor.moderationStatus] || 'neutral'}
              dot
            >
              {tutorModerationLabels[selectedTutor.moderationStatus] || selectedTutor.moderationStatus}
            </Badge>
          )
        }
        footer={
          selectedTutor && (
            <div className="admin-drawer-actions">
              {selectedTutor.moderationStatus === 'approved' && (
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => handleToggleSuspend(selectedTutor.id)}
                >
                  <Lock size={16} /> Tạm khóa tài khoản
                </Button>
              )}

              {selectedTutor.moderationStatus === 'suspended' && (
                <Button
                  variant="primary"
                  size="sm"
                  onClick={() => handleToggleSuspend(selectedTutor.id)}
                >
                  <Unlock size={16} /> Mở khóa tài khoản
                </Button>
              )}

              {selectedTutor.moderationStatus === 'rejected' && (
                <Button
                  variant="primary"
                  size="sm"
                  disabled={!allDocsVerified(selectedTutor)}
                  onClick={() => handleApprove(selectedTutor.id)}
                >
                  <Check size={16} /> Xem xét lại &amp; Phê duyệt
                </Button>
              )}
            </div>
          )
        }
      >
        {selectedTutor && (
          <div className="admin-drawer-detail">
            <div className="admin-detail-group">
              <h3 className="admin-detail-group__title">Thông tin giảng dạy</h3>
              <dl className="admin-detail-grid">
                <div>
                  <dt>Trường Đại học</dt>
                  <dd>{selectedTutor.university || selectedTutor.school || 'Chưa cập nhật'}</dd>
                </div>
                <div>
                  <dt>Mức học phí đề xuất</dt>
                  <dd>
                    <strong>
                      {selectedTutor.price ? `${selectedTutor.price.toLocaleString('vi-VN')} đ` : 'Chưa định giá'}
                    </strong> / buổi
                  </dd>
                </div>
                <div>
                  <dt>Môn dạy đăng ký</dt>
                  <dd>{selectedTutor.subjects?.join(', ') || 'Chưa có'}</dd>
                </div>
                <div>
                  <dt>Cấp độ có thể dạy</dt>
                  <dd>{selectedTutor.levels?.join(', ') || 'Chưa cung cấp'}</dd>
                </div>
                <div>
                  <dt>Địa chỉ giảng dạy</dt>
                  <dd>{selectedTutor.location || 'Chưa cung cấp'}</dd>
                </div>
                <div>
                  <dt>Thời lượng chuẩn</dt>
                  <dd>{selectedTutor.sessionMinutes ? `${selectedTutor.sessionMinutes} phút` : 'Chưa cung cấp'}</dd>
                </div>
              </dl>
            </div>

            <div className="admin-detail-group">
              <h3 className="admin-detail-group__title">Giới thiệu &amp; Phương pháp</h3>
              <p className="admin-detail-text">
                {selectedTutor.intro || selectedTutor.bio || 'Chưa có nội dung tự giới thiệu.'}
              </p>
              {selectedTutor.approach && (
                <div className="admin-detail-sub">
                  <strong>Phương pháp giảng dạy:</strong>
                  <p>{selectedTutor.approach}</p>
                </div>
              )}
            </div>

            {selectedTutor.rejectionReason && (
              <div className="admin-detail-group admin-detail-group--warning">
                <h3 className="admin-detail-group__title">Lý do từ chối trước đó</h3>
                <p className="admin-rejection-note">{selectedTutor.rejectionReason}</p>
              </div>
            )}
          </div>
        )}
      </AdminSlideOver>
      <AdminSuspensionConfirmation target={suspensionTarget} onClose={() => setSuspensionTarget(null)} onConfirm={confirmSuspension} />
    </AdminShell>
  );
}
