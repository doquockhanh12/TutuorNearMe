import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, BookOpen, Eye, RefreshCw, RotateCcw, Search, ShieldAlert, ShieldCheck, X } from 'lucide-react';
import { Link } from 'react-router-dom';
import Badge from '../../components/Badge.jsx';
import Button from '../../components/Button.jsx';
import AdminShell from './AdminShell.jsx';
import AdminApiWorkspace from './AdminApiWorkspace.jsx';
import AdminModerationQueues from './AdminModerationQueues.jsx';
import AdminSlideOver from './AdminSlideOver.jsx';
import useDemoDomain from '../domain/DemoDomainContext.jsx';
import { fetchTutorOfferings, updateTutorOffering } from '../../api/tutorOfferings.js';
import { isApiMode } from '../../api/mode.js';
import { formatRecordCount } from './AdminTutorsPage.jsx';
import TNMIcon from '../../design-system/TNMIcon.jsx';

const TABS = ['Tất cả', 'Đang hiển thị', 'Giữ công bố / Ngoại lệ', 'Đã ẩn', 'Đã đóng'];
const isHidden = post => post.moderationStatus === 'rejected';
const isExceptionPost = post =>
  ['pending', 'held', 'flagged'].includes(post.moderationStatus) ||
  Boolean(post.flaggedForReview || post.heldReason);
const visibilityLabel = post =>
  isHidden(post)
    ? 'Đã ẩn bởi Admin'
    : isExceptionPost(post)
      ? 'Giữ công bố / Ngoại lệ'
      : post.status === 'closed'
        ? 'Đã khóa nhận hồ sơ'
        : 'Đăng trực tiếp';
const cellStyle = { padding: '0.9rem 1rem', verticalAlign: 'top' };

export default function AdminClassesPage() {
  return isApiMode() ? <AdminClassesApiPage /> : <AdminClassesPageDemo />;
}

function AdminClassesApiPage() {
  const [activeQueue, setActiveQueue] = useState(null);
  const [listVersion, setListVersion] = useState(0);
  const [queueReloadVersion, setQueueReloadVersion] = useState(0);
  const [queueStatus, setQueueStatus] = useState({ loading: false, submitting: false });
  const classesButtonRef = useRef(null);
  const offeringsButtonRef = useRef(null);

  const collapseQueue = () => {
    const lastKind = activeQueue;
    setActiveQueue(null);
    setQueueStatus({ loading: false, submitting: false });
    requestAnimationFrame(() => {
      const target = lastKind === 'offerings' ? offeringsButtonRef.current : classesButtonRef.current;
      target?.focus();
    });
  };

  const toggleQueue = kind => {
    if (queueStatus.submitting) return;
    if (activeQueue === kind) {
      collapseQueue();
      return;
    }
    setActiveQueue(kind);
  };

  const handleModerationApplied = kind => {
    if (kind === 'classes') {
      setListVersion(v => v + 1);
    }
  };

  return (
    <AdminShell title="Lớp học">
      <div className="admin-page-container">
        <div className="admin-page-head">
          <div className="admin-page-head__title-group">
            <div className="admin-header-icon-box">
              <TNMIcon name="my_classes" size={30} />
            </div>
            <div>
              <h1>Lớp học &amp; Kiểm duyệt nội dung công khai</h1>
              <p>
                Theo dõi danh sách lớp học và rà soát bài đăng lớp hoặc gói dạy gia sư trong hàng chờ.
              </p>
            </div>
          </div>
        </div>

        <section
          className="admin-section"
          style={{ marginBottom: 20, boxShadow: 'none' }}
          aria-labelledby="admin-moderation-launcher-heading"
        >
          <div className="admin-section__heading" style={{ padding: '16px 20px', minHeight: 0 }}>
            <div>
              <h2 id="admin-moderation-launcher-heading" style={{ margin: 0, fontSize: '1.05rem', fontWeight: 600 }}>
                Hàng chờ kiểm duyệt
              </h2>
              <p className="admin-api-muted" style={{ margin: '4px 0 0' }}>
                {activeQueue === 'offerings'
                  ? 'Đang mở hàng chờ gói dạy gia sư.'
                  : activeQueue === 'classes'
                    ? 'Đang mở hàng chờ bài đăng tìm lớp.'
                    : 'Chọn loại nội dung cần rà soát.'}
              </p>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <div
                role="group"
                aria-label="Chọn hàng chờ kiểm duyệt"
                style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}
              >
                <Button
                  ref={classesButtonRef}
                  type="button"
                  size="sm"
                  variant={activeQueue === 'classes' ? 'primary' : 'secondary'}
                  aria-expanded={activeQueue === 'classes'}
                  aria-controls={activeQueue === 'classes' ? 'admin-moderation-queue-panel' : undefined}
                  disabled={queueStatus.submitting}
                  style={{ boxShadow: 'none' }}
                  onClick={() => toggleQueue('classes')}
                >
                  Kiểm duyệt bài đăng lớp
                </Button>
                <Button
                  ref={offeringsButtonRef}
                  type="button"
                  size="sm"
                  variant={activeQueue === 'offerings' ? 'primary' : 'secondary'}
                  aria-expanded={activeQueue === 'offerings'}
                  aria-controls={activeQueue === 'offerings' ? 'admin-moderation-queue-panel' : undefined}
                  disabled={queueStatus.submitting}
                  style={{ boxShadow: 'none' }}
                  onClick={() => toggleQueue('offerings')}
                >
                  Kiểm duyệt gói dạy gia sư
                </Button>
              </div>
              {activeQueue && (
                <>
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    disabled={queueStatus.loading || queueStatus.submitting}
                    style={{ boxShadow: 'none' }}
                    onClick={() => setQueueReloadVersion(v => v + 1)}
                  >
                    <RefreshCw size={15} aria-hidden="true" /> Tải lại hàng chờ
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="quiet"
                    disabled={queueStatus.submitting}
                    style={{ boxShadow: 'none' }}
                    onClick={collapseQueue}
                  >
                    Thu gọn
                  </Button>
                </>
              )}
            </div>
          </div>

          {activeQueue && (
            <AdminModerationQueues
              panelId="admin-moderation-queue-panel"
              embedded
              queueKind={activeQueue}
              reloadVersion={queueReloadVersion}
              onStatusChange={setQueueStatus}
              onClose={collapseQueue}
              onModerationApplied={handleModerationApplied}
            />
          )}
        </section>

        <AdminApiWorkspace key={listVersion} kind="classes" embedded />
      </div>
    </AdminShell>
  );
}
function AdminClassesPageDemo() {
  const { classPosts = [], moderateClass, setClassPostStatus, logAudit } = useDemoDomain();
  const [activeTab, setActiveTab] = useState('Tất cả');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedPostId, setSelectedPostId] = useState(null);
  const [action, setAction] = useState(null);
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');
  const [tutorOfferings, setTutorOfferings] = useState([]);
  const [offeringsError, setOfferingsError] = useState('');

  useEffect(() => {
    if (isApiMode()) return;
    let active = true;
    fetchTutorOfferings().then(result => {
      if (!active) return;
      if (result.ok) setTutorOfferings(Array.isArray(result.data) ? result.data : []);
      else setOfferingsError(result.error || 'Không tải được gói dạy của gia sư.');
    });
    return () => { active = false; };
  }, []);

  const selectedPost = classPosts.find(post => post.id === selectedPostId) || null;
  const target = action?.type === 'offering'
    ? tutorOfferings.find(item => item.id === action?.postId) || null
    : classPosts.find(post => post.id === action?.postId) || null;
  const filtered = useMemo(() => classPosts.filter(post => {
    if (activeTab === 'Đang hiển thị' && (isHidden(post) || isExceptionPost(post) || post.status === 'closed')) return false;
    if (activeTab === 'Giữ công bố / Ngoại lệ' && !isExceptionPost(post)) return false;
    if (activeTab === 'Đã ẩn' && !isHidden(post)) return false;
    if (activeTab === 'Đã đóng' && post.status !== 'closed') return false;
    const q = searchQuery.trim().toLocaleLowerCase('vi-VN');
    return !q || [post.subject, post.grade, post.learnerName, post.address, post.location, post.learningGoal]
      .some(value => String(value || '').toLocaleLowerCase('vi-VN').includes(q));
  }), [activeTab, classPosts, searchQuery]);

  const startAction = (post, kind, type = 'class') => {
    setAction({ postId: post.id, kind, type });
    setReason('');
    setError('');
  };

  const confirmAction = async event => {
    event.preventDefault();
    if (!target) return;
    const reasonOptional = ['restore', 'restore-offering', 'approve-exception'].includes(action.kind);
    if (!reasonOptional && reason.trim().length < 10) {
      setError('Ghi rõ lý do xử lý tối thiểu 10 ký tự để có căn cứ đối chiếu.');
      return;
    }
    const details = reason.trim() || (
      action.kind === 'approve-exception'
        ? 'Phê duyệt công bố sau khi Admin đối chiếu ngoại lệ.'
        : 'Khôi phục sau khi Admin đối chiếu và xử lý rủi ro.'
    );
    if (action.type === 'offering') {
      const result = await updateTutorOffering(target.id, { published: action.kind === 'restore-offering', adminHidden: action.kind === 'hide-offering' });
      if (!result.ok) { setError(result.error || 'Không cập nhật được gói dạy.'); return; }
      const latest = await fetchTutorOfferings();
      if (latest.ok) setTutorOfferings(latest.data || []);
      logAudit({ actorId: 'demo-admin', actorName: 'Quản trị viên', role: 'admin',
        action: action.kind === 'restore-offering' ? 'ADMIN_RESTORE_TUTOR_OFFERING' : 'ADMIN_HIDE_TUTOR_OFFERING',
        targetType: 'tutor_offering', targetId: target.id,
        details: `${details} · Gói dạy: ${target.title || target.subjectName} (${target.id})` });
      setFeedback(action.kind === 'restore-offering' ? 'Đã khôi phục hiển thị gói dạy của gia sư.' : 'Đã ẩn gói dạy của gia sư.');
      setAction(null);
      return;
    }
    if (action.kind === 'hide' || action.kind === 'reject-exception') moderateClass(target.id, 'rejected');
    else if (action.kind === 'restore' || action.kind === 'approve-exception') moderateClass(target.id, 'approved');
    else if (action.kind === 'lock') setClassPostStatus(target.id, 'closed');

    const actionName = action.kind === 'hide' ? 'ADMIN_HIDE_CLASS_POST'
      : action.kind === 'reject-exception' ? 'ADMIN_REJECT_CLASS_POST'
        : action.kind === 'approve-exception' ? 'ADMIN_APPROVE_CLASS_POST'
          : action.kind === 'restore' ? 'ADMIN_RESTORE_CLASS_POST' : 'ADMIN_LOCK_CLASS_POST';
    logAudit({ actorId: 'demo-admin', actorName: 'Quản trị viên', role: 'admin',
      action: actionName, targetType: 'class_post', targetId: target.id,
      details: `${details} · Tin: ${target.subject} (${target.id})` });
    setFeedback(
      action.kind === 'hide' ? 'Đã ẩn tin khỏi danh sách tìm lớp.'
        : action.kind === 'reject-exception' ? 'Đã từ chối công bố tin giữ kiểm tra.'
          : action.kind === 'approve-exception' ? 'Đã phê duyệt công bố tin tìm lớp.'
            : action.kind === 'restore' ? 'Đã khôi phục hiển thị tin tìm lớp.'
              : 'Đã khóa tiếp nhận ứng tuyển mới cho lớp học.'
    );
    setAction(null);
    setSelectedPostId(null);
  };

  const actions = post => <div style={{ display: 'flex', gap: 7, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
    <Button variant="secondary" size="xs" onClick={() => setSelectedPostId(post.id)}><Eye size={15} /> Chi tiết</Button>
    {isExceptionPost(post) ? (
      <>
        <Button variant="primary" size="xs" onClick={() => startAction(post, 'approve-exception')}><ShieldCheck size={15} /> Phê duyệt công bố</Button>
        <Button variant="secondary" size="xs" onClick={() => startAction(post, 'reject-exception')}><X size={15} /> Từ chối</Button>
      </>
    ) : isHidden(post) ? (
      <Button variant="secondary" size="xs" onClick={() => startAction(post, 'restore')}><RotateCcw size={15} /> Hiện lại</Button>
    ) : (
      <Button variant="secondary" size="xs" onClick={() => startAction(post, 'hide')}><X size={15} /> Ẩn tin</Button>
    )}
    {post.status === 'open' && !isHidden(post) && <Button variant="secondary" size="xs" onClick={() => startAction(post, 'lock')}><ShieldAlert size={15} /> Khóa nhận hồ sơ</Button>}
  </div>;

  return (
    <AdminShell title="Giám sát lớp học">
      <div className="admin-page-container">
        <div className="admin-page-header">
          <div className="admin-page-head__title-group">
            <div className="admin-page-head__avatar-badge">
              <TNMIcon name="my_classes" size={30} />
            </div>
            <div>
              <span className="eyebrow">GIÁM SÁT NỘI DUNG</span>
              <h1 className="admin-page-title">Giám sát & xử lý lớp học</h1>
              <p className="admin-page-subtitle">
                Học viên đăng tin tìm gia sư và gia sư tạo lớp/gói dạy trực tiếp, không chờ Admin phê duyệt.
                Admin chỉ ẩn tin hoặc khóa nhận hồ sơ khi có báo cáo, vi phạm hay nguy cơ mất an toàn.
              </p>
            </div>
          </div>
        </div>

        <div className="admin-info-callout">
          <ShieldCheck size={22} aria-hidden="true" />
          <div>
            <strong>Đăng trực tiếp &amp; Hàng đợi ngoại lệ</strong>
            <p>
              Tin hợp lệ được công bố ngay sau khi đăng không cần duyệt trước. Các tin bị giữ kiểm tra, gắn cờ rủi ro hoặc có báo cáo
              sẽ nằm tại thẻ Giữ công bố / Ngoại lệ để Admin phê duyệt công bố hoặc từ chối. Xem <Link to="/admin/issues">báo cáo và sự cố</Link> để kiểm tra bằng chứng trước khi can thiệp.
            </p>
          </div>
        </div>

        {feedback && <div role="status" className="admin-feedback-banner admin-feedback-banner--success is-success">{feedback}</div>}

        <div className="admin-card admin-controls-card">
          <div className="admin-tabs" role="tablist" aria-label="Lọc trạng thái hiển thị lớp">
            {TABS.map(tab => <button key={tab} type="button" role="tab" aria-selected={activeTab === tab}
              className={`admin-tab-btn ${activeTab === tab ? 'is-active' : ''}`}
              onClick={() => setActiveTab(tab)}>{tab}</button>)}
          </div>
          <label className="admin-filter-bar__search">
            <Search size={16} aria-hidden="true" />
            <input type="search" aria-label="Tìm lớp theo môn, người đăng hoặc địa chỉ cụ thể" placeholder="Môn học, người đăng, địa chỉ..."
              value={searchQuery} onChange={event => setSearchQuery(event.target.value)} />
          </label>
        </div>

        <p className="admin-record-counter">{formatRecordCount(filtered.length, classPosts.length)}</p>

        <div className="admin-table-container admin-table-scroll" tabIndex="0" role="region" aria-label="Bảng lớp học">
          <table className="admin-table" style={{ width: '100%', borderCollapse: 'collapse', minWidth: 790 }}>
            <thead>
              <tr><th style={cellStyle}>Lớp học</th><th style={cellStyle}>Người đăng</th><th style={cellStyle}>Hình thức / Địa chỉ</th>
                <th style={cellStyle}>Trạng thái hiển thị</th><th style={{ ...cellStyle, textAlign: 'right' }}>Xử lý khi có rủi ro</th></tr>
            </thead>
            <tbody>
              {filtered.map(post => <tr key={post.id}>
                <td style={cellStyle}><strong>{post.subject} {post.grade}</strong><div style={{ color: 'var(--color-text-muted)', fontSize: '0.8rem' }}>ID: {post.id}</div></td>
                <td style={cellStyle}>{post.learnerName || 'Người dùng'}</td>
                <td style={cellStyle}><Badge tone={post.format === 'online' ? 'info' : 'neutral'}>{post.format === 'online' ? 'Trực tuyến' : 'Tại nhà'}</Badge>
                  <div style={{ marginTop: 5, color: 'var(--color-text-muted)', fontSize: '0.8rem' }}>{post.format === 'online' ? 'Không cần địa chỉ' : post.address || post.location || 'Chưa có địa chỉ cụ thể'}</div></td>
                <td style={cellStyle}><Badge tone={isHidden(post) ? 'danger' : isExceptionPost(post) ? 'warning' : post.status === 'closed' ? 'neutral' : 'success'}>{visibilityLabel(post)}</Badge></td>
                <td style={{ ...cellStyle, textAlign: 'right' }}>{actions(post)}</td>
              </tr>)}
              {!filtered.length && <tr><td colSpan={5} style={{ padding: '2.5rem', textAlign: 'center', color: 'var(--color-text-muted)' }}>
                <div className="admin-empty-wrap">
                  <TNMIcon name="empty_classes" size={48} />
                  <p>Không có lớp học phù hợp.</p>
                </div>
              </td></tr>}
            </tbody>
          </table>
        </div>

        <section className="admin-card" style={{ marginTop: 20, marginBottom: 20 }} aria-labelledby="admin-tutor-offering-heading">
          <h2 id="admin-tutor-offering-heading" style={{ marginTop: 0 }}>Gói dạy do gia sư đăng trực tiếp</h2>
          <p style={{ color: 'var(--color-text-secondary)', lineHeight: 1.6 }}>
            Gia sư tự đăng và công bố gói dạy, không gửi chờ Admin duyệt.
            Admin có thể ẩn hoặc khôi phục nội dung khi có báo cáo hay nguy cơ mất an toàn.
          </p>
          {isApiMode() ? <p>Chưa có API quản trị gói dạy trên backend.</p>
            : offeringsError ? <p role="alert" className="admin-form-error">{offeringsError}</p>
              : <div style={{ display: 'grid', gap: 12 }}>
                {tutorOfferings.map(offering => <div key={offering.id} className="admin-history-record" style={{ marginBottom: 0, padding: 14, display: 'flex', gap: 12, justifyContent: 'space-between', flexWrap: 'wrap', alignItems: 'center' }}>
                  <div><strong>{offering.title || offering.subjectName || 'Gói dạy gia sư'}</strong>
                    <p style={{ margin: '5px 0 0', color: 'var(--color-text-muted)' }}>{offering.tutorName || 'Gia sư'} · {offering.adminHidden ? 'Admin đã ẩn' : offering.published === false ? 'Bản nháp hoặc đã lưu trữ' : 'Đang công khai'}</p></div>
                  {offering.adminHidden
                    ? <Button size="xs" variant="secondary" onClick={() => startAction(offering, 'restore-offering', 'offering')}><RotateCcw size={15} /> Khôi phục</Button>
                    : offering.published !== false
                      ? <Button size="xs" variant="secondary" onClick={() => startAction(offering, 'hide-offering', 'offering')}><X size={15} /> Ẩn gói dạy</Button>
                      : <span style={{ color: 'var(--color-text-muted)', fontSize: '0.875rem' }}>Do gia sư quản lý</span>}
                </div>)}
                {!tutorOfferings.length && <p style={{ color: 'var(--color-text-muted)' }}>Chưa có gói dạy được công bố.</p>}
              </div>}
        </section>

        <AdminSlideOver open={Boolean(selectedPost)} onClose={() => setSelectedPostId(null)} title={selectedPost ? `Lớp ${selectedPost.subject} ${selectedPost.grade}` : 'Chi tiết lớp'}>
          {selectedPost && <div style={{ display: 'grid', gap: 15 }}>
            <Badge tone={isHidden(selectedPost) ? 'danger' : isExceptionPost(selectedPost) ? 'warning' : 'success'}>{visibilityLabel(selectedPost)}</Badge>
            <div className="admin-card"><strong>Người đăng</strong><p>{selectedPost.learnerName}</p><strong>Hình thức / địa chỉ</strong>
              <p>{selectedPost.format === 'online' ? 'Trực tuyến' : selectedPost.address || selectedPost.location || 'Chưa cung cấp'}</p>
              <strong>Mục tiêu học tập</strong><p>{selectedPost.learningGoal || 'Chưa cung cấp'}</p>
              <strong>Lịch mong muốn</strong><p>{selectedPost.scheduleDesc || 'Chưa cung cấp'}</p></div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>{actions(selectedPost)}</div>
            <p style={{ color: 'var(--color-text-muted)', fontSize: '0.875rem' }}>Ẩn tin hoặc khóa tiếp nhận không tự động hủy các buổi học đã xác nhận.</p>
          </div>}
        </AdminSlideOver>

        {action && target && <div className="admin-modal-backdrop" style={{ position: 'fixed', inset: 0, zIndex: 1500, background: 'rgba(15,23,42,.55)', display: 'grid', placeItems: 'center', padding: 20 }}>
          <form onSubmit={confirmAction} role="dialog" aria-modal="true" aria-labelledby="admin-class-confirm-title"
            className="admin-card modal-card"
            style={{ width: 'min(100%, 520px)', boxShadow: '0 20px 56px rgba(15,23,42,.2)' }}>
            <h2 id="admin-class-confirm-title" style={{ marginTop: 0, display: 'flex', gap: 9, alignItems: 'center' }}>
              <AlertTriangle color="#B45309" size={22} />
              {['hide', 'hide-offering'].includes(action.kind)
                ? 'Ẩn lớp/gói dạy vì lý do an toàn'
                : action.kind === 'reject-exception'
                  ? 'Từ chối công bố tin giữ kiểm tra'
                  : action.kind === 'approve-exception'
                    ? 'Phê duyệt công bố tin tìm lớp'
                    : action.kind === 'lock'
                      ? 'Khóa tiếp nhận ứng tuyển'
                      : 'Khôi phục hiển thị'}
            </h2>
            <p style={{ color: 'var(--color-text-secondary)', lineHeight: 1.6 }}>
              {target.subject || target.title || target.subjectName} — {target.learnerName || target.tutorName || 'Gia sư'}. Đây là biện pháp hậu kiểm; tài khoản và lịch học đã chốt không bị xóa.
            </p>
            {!['restore', 'restore-offering', 'approve-exception'].includes(action.kind) && <><label htmlFor="admin-class-action-reason" style={{ display: 'block', fontWeight: 600, marginBottom: 8 }}>Lý do / bằng chứng xử lý *</label>
              <textarea id="admin-class-action-reason" className="admin-textarea" required minLength={10} rows={4} value={reason}
                onChange={event => { setReason(event.target.value); setError(''); }}
                placeholder="Ví dụ: Nhận được báo cáo lừa đảo hoặc nội dung gây nguy hiểm..." /></>}
            {error && <p role="alert" className="admin-form-error">{error}</p>}
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 16 }}>
              <Button type="button" variant="secondary" onClick={() => setAction(null)}>Hủy</Button>
              <Button type="submit" variant="primary">
                {action.kind === 'restore' ? 'Khôi phục' : action.kind === 'approve-exception' ? 'Phê duyệt công bố' : 'Xác nhận xử lý'}
              </Button>
            </div>
          </form>
        </div>}
      </div>
    </AdminShell>
  );
}
