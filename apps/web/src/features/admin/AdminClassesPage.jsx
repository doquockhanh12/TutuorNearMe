import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, BookOpen, Eye, RotateCcw, Search, ShieldAlert, ShieldCheck, X } from 'lucide-react';
import { Link } from 'react-router-dom';
import Badge from '../../components/Badge.jsx';
import Button from '../../components/Button.jsx';
import AdminShell from './AdminShell.jsx';
import AdminApiWorkspace from './AdminApiWorkspace.jsx';
import AdminSlideOver from './AdminSlideOver.jsx';
import useDemoDomain from '../domain/DemoDomainContext.jsx';
import { fetchTutorOfferings, updateTutorOffering } from '../../api/tutorOfferings.js';
import { isApiMode } from '../../api/mode.js';
import { formatRecordCount } from './AdminTutorsPage.jsx';
import TNMIcon from '../../design-system/TNMIcon.jsx';

const TABS = ['Tất cả', 'Đang hiển thị', 'Đã ẩn', 'Đã đóng'];
const isHidden = post => post.moderationStatus === 'rejected';
const visibilityLabel = post => isHidden(post) ? 'Đã ẩn bởi Admin' : post.status === 'closed' ? 'Đã khóa nhận hồ sơ' : 'Đăng trực tiếp';
const cardStyle = { background: '#fff', borderRadius: 12, border: '1px solid #E2E8F0', padding: 16 };
const cellStyle = { padding: '0.9rem 1rem', verticalAlign: 'top' };

export default function AdminClassesPage() { return isApiMode() ? <AdminApiWorkspace kind="classes" /> : <AdminClassesPageDemo />; }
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
      else setOfferingsError(result.error || 'Không tải được gói dạy của gia sư DEMO.');
    });
    return () => { active = false; };
  }, []);

  const selectedPost = classPosts.find(post => post.id === selectedPostId) || null;
  const target = action?.type === 'offering'
    ? tutorOfferings.find(item => item.id === action?.postId) || null
    : classPosts.find(post => post.id === action?.postId) || null;
  const filtered = useMemo(() => classPosts.filter(post => {
    if (activeTab === 'Đang hiển thị' && (isHidden(post) || post.status === 'closed')) return false;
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
    if (!['restore', 'restore-offering'].includes(action.kind) && reason.trim().length < 10) {
      setError('Ghi rõ lý do xử lý tối thiểu 10 ký tự để có căn cứ đối chiếu.');
      return;
    }
    const details = reason.trim() || 'Khôi phục sau khi Admin đối chiếu và xử lý rủi ro.';
    if (action.type === 'offering') {
      const result = await updateTutorOffering(target.id, { published: action.kind === 'restore-offering', adminHidden: action.kind === 'hide-offering' });
      if (!result.ok) { setError(result.error || 'Không cập nhật được gói dạy.'); return; }
      const latest = await fetchTutorOfferings();
      if (latest.ok) setTutorOfferings(latest.data || []);
      logAudit({ actorId: 'demo-admin', actorName: 'Quản trị viên', role: 'admin',
        action: action.kind === 'restore-offering' ? 'ADMIN_RESTORE_TUTOR_OFFERING' : 'ADMIN_HIDE_TUTOR_OFFERING',
        targetType: 'tutor_offering', targetId: target.id,
        details: `${details} · Gói dạy: ${target.title || target.subjectName} (${target.id})` });
      setFeedback(action.kind === 'restore-offering' ? 'Đã khôi phục gói dạy trong DEMO.' : 'Đã ẩn gói dạy của gia sư trong DEMO.');
      setAction(null);
      return;
    }
    if (action.kind === 'hide') moderateClass(target.id, 'rejected');
    else if (action.kind === 'restore') moderateClass(target.id, 'approved');
    else if (action.kind === 'lock') setClassPostStatus(target.id, 'closed');

    const actionName = action.kind === 'hide' ? 'ADMIN_HIDE_CLASS_POST'
      : action.kind === 'restore' ? 'ADMIN_RESTORE_CLASS_POST' : 'ADMIN_LOCK_CLASS_POST';
    logAudit({ actorId: 'demo-admin', actorName: 'Quản trị viên', role: 'admin',
      action: actionName, targetType: 'class_post', targetId: target.id,
      details: `${details} · Tin: ${target.subject} (${target.id})` });
    setFeedback(action.kind === 'hide' ? 'Đã ẩn tin khỏi danh sách tìm lớp trong DEMO.'
      : action.kind === 'restore' ? 'Đã khôi phục hiển thị tin trong DEMO.'
        : 'Đã khóa tiếp nhận ứng tuyển mới cho lớp trong DEMO.');
    setAction(null);
    setSelectedPostId(null);
  };

  const actions = post => <div style={{ display: 'flex', gap: 7, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
    <Button variant="secondary" size="xs" onClick={() => setSelectedPostId(post.id)}><Eye size={15} /> Chi tiết</Button>
    {isHidden(post)
      ? <Button variant="secondary" size="xs" onClick={() => startAction(post, 'restore')}><RotateCcw size={15} /> Hiện lại</Button>
      : <Button variant="secondary" size="xs" onClick={() => startAction(post, 'hide')}><X size={15} /> Ẩn tin</Button>}
    {post.status === 'open' && <Button variant="secondary" size="xs" onClick={() => startAction(post, 'lock')}><ShieldAlert size={15} /> Khóa nhận hồ sơ</Button>}
  </div>;

  return (
    <AdminShell title="Giám sát lớp học">
      <div className="admin-page-container">
        <div className="admin-page-header">
          <div className="admin-page-head__title-group">
            <div className="admin-page-head__avatar-badge">
              <TNMIcon name="my_classes" size={42} />
            </div>
            <div>
              <h1 className="admin-page-title">Giám sát & xử lý lớp học</h1>
              <p className="admin-page-subtitle">
                Học viên đăng tin tìm gia sư và gia sư tạo lớp/gói dạy trực tiếp, không chờ Admin phê duyệt.
                Admin chỉ ẩn tin hoặc khóa nhận hồ sơ khi có báo cáo, vi phạm hay nguy cơ mất an toàn.
              </p>
            </div>
          </div>
        </div>

        <div style={{ ...cardStyle, marginBottom: 16, background: '#EFF6FF', display: 'flex', gap: 12, alignItems: 'start' }}>
          <ShieldCheck size={22} color="#1D4ED8" aria-hidden="true" />
          <div>
            <strong style={{ color: '#1E3A8A' }}>Không có hàng đợi duyệt bài đăng mới</strong>
            <p style={{ margin: '6px 0 0', color: '#334155', lineHeight: 1.6 }}>
              Tin được hiển thị ngay sau khi đăng hợp lệ. Các thao tác xử lý ở đây là hậu kiểm,
              không thay thế quy trình tạo lớp của người dùng. Xem <Link to="/admin/issues">báo cáo và sự cố</Link> để kiểm tra bằng chứng trước khi can thiệp.
            </p>
          </div>
        </div>

        {feedback && <div role="status" className="admin-feedback-banner is-success" style={{ padding: 14, marginBottom: 15, background: '#ECFDF5', color: '#065F46', borderRadius: 8 }}>{feedback}</div>}

        <div className="admin-controls-card" style={{ ...cardStyle, display: 'flex', flexWrap: 'wrap', gap: 16, justifyContent: 'space-between', marginBottom: 16 }}>
          <div className="admin-tabs" role="tablist" aria-label="Lọc trạng thái hiển thị lớp">
            {TABS.map(tab => <button key={tab} type="button" role="tab" aria-selected={activeTab === tab}
              className={`admin-tab-btn ${activeTab === tab ? 'is-active' : ''}`}
              onClick={() => setActiveTab(tab)} style={{ marginRight: 6 }}>{tab}</button>)}
          </div>
          <div className="admin-search-wrap" style={{ position: 'relative', minWidth: 260 }}>
            <Search size={16} style={{ position: 'absolute', left: 12, top: 13, color: '#64748B' }} />
            <input type="search" aria-label="Tìm lớp theo môn, người đăng hoặc địa chỉ cụ thể" placeholder="Môn học, người đăng, địa chỉ..."
              value={searchQuery} onChange={event => setSearchQuery(event.target.value)}
              style={{ padding: '0.65rem 0.75rem 0.65rem 2.25rem', borderRadius: 8, border: '1px solid #CBD5E1', width: '100%' }} />
          </div>
        </div>

        <p style={{ fontSize: '0.875rem', color: '#64748B' }}>{formatRecordCount(filtered.length, classPosts.length)}</p>

        <div className="admin-table-container admin-table-scroll" style={{ ...cardStyle, padding: 0 }} tabIndex="0" role="region" aria-label="Bảng lớp học">
          <table className="admin-table" style={{ width: '100%', borderCollapse: 'collapse', minWidth: 790 }}>
            <thead style={{ background: '#F8FAFC' }}>
              <tr><th style={cellStyle}>Lớp học</th><th style={cellStyle}>Người đăng</th><th style={cellStyle}>Hình thức / Địa chỉ</th>
                <th style={cellStyle}>Trạng thái hiển thị</th><th style={{ ...cellStyle, textAlign: 'right' }}>Xử lý khi có rủi ro</th></tr>
            </thead>
            <tbody>
              {filtered.map(post => <tr key={post.id}>
                <td style={cellStyle}><strong>{post.subject} {post.grade}</strong><div style={{ color: '#64748B', fontSize: '0.8rem' }}>ID: {post.id}</div></td>
                <td style={cellStyle}>{post.learnerName || 'Người dùng'}</td>
                <td style={cellStyle}><Badge tone={post.format === 'online' ? 'info' : 'neutral'}>{post.format === 'online' ? 'Trực tuyến' : 'Tại nhà'}</Badge>
                  <div style={{ marginTop: 5, color: '#64748B', fontSize: '0.8rem' }}>{post.format === 'online' ? 'Không cần địa chỉ' : post.address || post.location || 'Chưa có địa chỉ cụ thể'}</div></td>
                <td style={cellStyle}><Badge tone={isHidden(post) ? 'danger' : post.status === 'closed' ? 'neutral' : 'success'}>{visibilityLabel(post)}</Badge></td>
                <td style={{ ...cellStyle, textAlign: 'right' }}>{actions(post)}</td>
              </tr>)}
              {!filtered.length && <tr><td colSpan={5} style={{ padding: '2.5rem', textAlign: 'center', color: '#64748B' }}>
                <div className="admin-empty-wrap">
                  <TNMIcon name="empty_classes" size={48} />
                  <p>Không có lớp học phù hợp.</p>
                </div>
              </td></tr>}
            </tbody>
          </table>
        </div>

        <section style={{ ...cardStyle, marginTop: 20, marginBottom: 20 }} aria-labelledby="admin-tutor-offering-heading">
          <h2 id="admin-tutor-offering-heading" style={{ marginTop: 0 }}>Gói dạy do gia sư đăng trực tiếp</h2>
          <p style={{ color: '#64748B', lineHeight: 1.6 }}>
            Gia sư tự đăng và công bố gói dạy, không gửi chờ Admin duyệt. Đây là dữ liệu gói dạy DEMO;
            Admin có thể ẩn hoặc khôi phục nội dung khi có báo cáo hay nguy cơ mất an toàn.
          </p>
          {isApiMode() ? <p>Chưa có API quản trị gói dạy trên backend.</p>
            : offeringsError ? <p role="alert" className="admin-form-error">{offeringsError}</p>
              : <div style={{ display: 'grid', gap: 12 }}>
                {tutorOfferings.map(offering => <div key={offering.id} style={{ border: '1px solid #E2E8F0', borderRadius: 9, padding: 14, display: 'flex', gap: 12, justifyContent: 'space-between', flexWrap: 'wrap', alignItems: 'center' }}>
                  <div><strong>{offering.title || offering.subjectName || 'Gói dạy gia sư'}</strong>
                    <p style={{ margin: '5px 0 0', color: '#64748B' }}>Gia sư DEMO · {offering.adminHidden ? 'Admin đã ẩn' : offering.published === false ? 'Bản nháp hoặc đã lưu trữ' : 'Đang công khai'}</p></div>
                  {offering.adminHidden
                    ? <Button size="xs" variant="secondary" onClick={() => startAction(offering, 'restore-offering', 'offering')}><RotateCcw size={15} /> Khôi phục</Button>
                    : offering.published !== false
                      ? <Button size="xs" variant="secondary" onClick={() => startAction(offering, 'hide-offering', 'offering')}><X size={15} /> Ẩn gói dạy</Button>
                      : <span style={{ color: '#64748B', fontSize: '0.875rem' }}>Do gia sư quản lý</span>}
                </div>)}
                {!tutorOfferings.length && <p style={{ color: '#64748B' }}>Chưa có gói dạy trong DEMO.</p>}
              </div>}
        </section>

        <AdminSlideOver open={Boolean(selectedPost)} onClose={() => setSelectedPostId(null)} title={selectedPost ? `Lớp ${selectedPost.subject} ${selectedPost.grade}` : 'Chi tiết lớp'}>
          {selectedPost && <div style={{ display: 'grid', gap: 15 }}>
            <Badge tone={isHidden(selectedPost) ? 'danger' : 'success'}>{visibilityLabel(selectedPost)}</Badge>
            <div style={cardStyle}><strong>Người đăng</strong><p>{selectedPost.learnerName}</p><strong>Hình thức / địa chỉ</strong>
              <p>{selectedPost.format === 'online' ? 'Trực tuyến' : selectedPost.address || selectedPost.location || 'Chưa cung cấp'}</p>
              <strong>Mục tiêu học tập</strong><p>{selectedPost.learningGoal || 'Chưa cung cấp'}</p>
              <strong>Lịch mong muốn</strong><p>{selectedPost.scheduleDesc || 'Chưa cung cấp'}</p></div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>{actions(selectedPost)}</div>
            <p style={{ color: '#64748B', fontSize: '0.875rem' }}>Ẩn tin hoặc khóa tiếp nhận không tự động hủy các buổi học đã xác nhận.</p>
          </div>}
        </AdminSlideOver>

        {action && target && <div className="admin-modal-backdrop" style={{ position: 'fixed', inset: 0, zIndex: 1500, background: 'rgba(15,23,42,.55)', display: 'grid', placeItems: 'center', padding: 20 }}>
          <form onSubmit={confirmAction} role="dialog" aria-modal="true" aria-labelledby="admin-class-confirm-title"
            style={{ ...cardStyle, width: 'min(100%, 520px)', boxShadow: '0 20px 56px rgba(15,23,42,.2)' }}>
            <h2 id="admin-class-confirm-title" style={{ marginTop: 0, display: 'flex', gap: 9, alignItems: 'center' }}>
              <AlertTriangle color="#B45309" size={22} />
              {['hide', 'hide-offering'].includes(action.kind) ? 'Ẩn lớp/gói dạy vì lý do an toàn' : action.kind === 'lock' ? 'Khóa tiếp nhận ứng tuyển' : 'Khôi phục hiển thị'}
            </h2>
            <p style={{ color: '#475569', lineHeight: 1.6 }}>
              {target.subject || target.title || target.subjectName} — {target.learnerName || 'Gia sư DEMO'}. Đây là biện pháp hậu kiểm; tài khoản và lịch học đã chốt không bị xóa.
            </p>
            {!['restore', 'restore-offering'].includes(action.kind) && <><label htmlFor="admin-class-action-reason" style={{ display: 'block', fontWeight: 600, marginBottom: 8 }}>Lý do / bằng chứng xử lý *</label>
              <textarea id="admin-class-action-reason" required minLength={10} rows={4} value={reason}
                onChange={event => { setReason(event.target.value); setError(''); }}
                placeholder="Ví dụ: Nhận được báo cáo lừa đảo hoặc nội dung gây nguy hiểm..."
                style={{ width: '100%', borderRadius: 8, border: '1px solid #CBD5E1', padding: 12 }} /></>}
            {error && <p role="alert" className="admin-form-error">{error}</p>}
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 16 }}>
              <Button type="button" variant="secondary" onClick={() => setAction(null)}>Hủy</Button>
              <Button type="submit" variant="primary">{action.kind === 'restore' ? 'Khôi phục' : 'Xác nhận xử lý'}</Button>
            </div>
          </form>
        </div>}
      </div>
    </AdminShell>
  );
}
