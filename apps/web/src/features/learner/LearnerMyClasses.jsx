import SchedulingStatus from '../scheduling/SchedulingStatus.jsx';
import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, BookOpen, Calendar, CheckCircle2, MapPin, MessageSquare, Plus, Search, ShieldCheck, Users, X } from 'lucide-react';
import useDemoDomain from '../domain/DemoDomainContext.jsx';
import { isApiMode } from '../../api/mode.js';
import { learnerPage, mapApplication } from '../../api/learner.js';
import useDemoAuth from '../auth/DemoAuthContext.jsx';
import LearnerHeader from './LearnerHeader.jsx';
import { PublicFooter } from '../public/PublicChrome.jsx';
import Avatar from '../../components/Avatar.jsx';
import ApiPagination from '../../components/ApiPagination.jsx';
import Badge from '../../components/Badge.jsx';
import Button from '../../components/Button.jsx';
import { financialMoney, wholeCourseAmount } from '../../api/payments.js';
import useDialogFocus from '../../hooks/useDialogFocus.js';
import { isFutureSession, proposalLabel } from '../../data/tutorSchedule.js';
import './learner.css';
import TNMIcon from '../../design-system/TNMIcon.jsx';
import './learner-classes.css';

const money = amount => typeof amount === 'string' && /^\d+$/.test(amount) ? `${BigInt(amount).toLocaleString('vi-VN')} đ / buổi` : Number.isFinite(amount) ? `${amount.toLocaleString('vi-VN')} đ / buổi` : 'Chưa có học phí cố định';
const postStatus = post => post.moderationStatus === 'rejected' ? 'Tin bị Admin ẩn' : post.status === 'open' ? 'Đang mở nhận hồ sơ' : post.status === 'awaiting_deposit' ? 'Đã chọn · Chờ chốt lớp demo' : post.status === 'matched' ? 'Đã chốt gia sư' : 'Đã đóng';

export default function LearnerMyClasses() {
  const { user } = useDemoAuth();
  const { classPosts = [], proposals: domainProposals = [], lessons = [], profiles = [], requests = [], selectProposal, rejectProposal, openConversation, setListQuery } = useDemoDomain();
  const navigate = useNavigate();
  const [activeTab, setActiveTab] = useState('all');
  const [query, setQuery] = useState('');
  const [selectedPost, setSelectedPost] = useState(null);
  const [actionNotice, setActionNotice] = useState('');
  const [scheduling, setScheduling] = useState(null);
  const [depositThreadId, setDepositThreadId] = useState(null);
  const [applicationCache, setApplicationCache] = useState({});
  const [applicationsLoading, setApplicationsLoading] = useState(false);
  const [paymentConsent, setPaymentConsent] = useState(false), [paymentBusy, setPaymentBusy] = useState(false);
  const paymentInFlight = useRef(false);
  const applicationRequest = useRef(0);
  const proposals = isApiMode() ? Object.values(applicationCache).flatMap(result => result.rows) : domainProposals;
  const loadApplications = async (post, force = false, page = 1) => {
    if (selectedPost?.id !== post.id) setPaymentConsent(false);
    setSelectedPost(post);
    if (!isApiMode() || (!force && applicationCache[post.id]?.meta?.page === page)) return;
    const revision = ++applicationRequest.current;
    setApplicationsLoading(true); setActionNotice('');
    try {
      const result = await learnerPage(`/classes/${post.id}/applications`, { page, limit: 20 });
      if (revision === applicationRequest.current) setApplicationCache(current => ({ ...current, [post.id]: { rows: result.data.map(mapApplication), meta: result.meta } }));
    } catch (error) { if (revision === applicationRequest.current) setActionNotice(error.message); }
    finally { if (revision === applicationRequest.current) setApplicationsLoading(false); }
  };
  const close = () => { if (!paymentInFlight.current) { setSelectedPost(null); setPaymentConsent(false); } };
  const panelRef = useDialogFocus(close, Boolean(selectedPost));
  const owned = classPosts.filter(post => user?.id && post.learnerId === user.id);
  const ownedLessons = lessons.filter(lesson => user?.id && lesson.learnerId === user.id);
  const upcoming = ownedLessons.filter(lesson => ['confirmed', 'upcoming'].includes(lesson.status) && isFutureSession(lesson)).sort((a, b) => a.date.localeCompare(b.date) || a.start - b.start);
  const groups = { all: owned, open: owned.filter(post => ['open', 'awaiting_deposit'].includes(post.status)), matched: owned.filter(post => post.status === 'matched'), closed: owned.filter(post => ['closed', 'expired', 'cancelled'].includes(post.status)) };
  useEffect(() => {
    if (!isApiMode()) return;
    const timer = setTimeout(() => setListQuery?.('classes', { q: query || undefined, status: ['open', 'matched'].includes(activeTab) ? activeTab : undefined, statuses: activeTab === 'closed' ? ['closed', 'expired', 'cancelled'] : undefined, page: 1 }), 250);
    return () => clearTimeout(timer);
  }, [activeTab, query, setListQuery]);
  const visible = isApiMode() ? owned : groups[activeTab].filter(post => `${post.subject} ${post.grade}`.toLocaleLowerCase('vi').includes(query.trim().toLocaleLowerCase('vi')));
  const candidates = selectedPost ? proposals.filter(proposal => proposal.classPostId === selectedPost.id) : [];
  const canSelect = (post, candidate) => post.status === 'open' && post.moderationStatus !== 'rejected' && candidate.status === 'pending' && post.budgetMode === 'fixed' && (isApiMode() ? candidate.feePerSessionMinor === post.feePerSessionMinor : Number.isFinite(post.budgetAmount) && candidate.proposedFee === post.budgetAmount);
  const select = async candidate => {
    if (!selectedPost || !canSelect(selectedPost, candidate)) return;
    if (paymentInFlight.current || isApiMode() && !paymentConsent) return;
    paymentInFlight.current = true; setPaymentBusy(true);
    let result;
    try { result = await selectProposal(candidate.id, candidate.classPostId, { paymentConsent }); }
    finally { paymentInFlight.current = false; setPaymentBusy(false); }
    if (result?.error) { setActionNotice(result.error); return; }
    if (isApiMode()) setApplicationCache(current => { const next = { ...current }; delete next[candidate.classPostId]; return next; });
    if (isApiMode() && result.requestId && result.batchId) { setScheduling(result); setActionNotice(''); close(); return; }
    setActionNotice(result.apiRecord || result.ok ? 'Máy chủ đã nhận thao tác. Tải lại để kiểm tra kết quả ghép lớp.' : 'Đã chọn ứng viên trong demo. Mở hội thoại để xác nhận lịch và chốt lớp demo.'); setDepositThreadId(result.threadId); close();
  };
  const chat = async (candidate, post) => {
    const result = await openConversation(candidate.tutorId, post.id);
    if (result?.error) { setActionNotice(result.error); return; }
    navigate(`/messages?thread=${encodeURIComponent(result.threadId)}`);
  };
  return <div className="public-page public-page--learner learner-flow learner-stitch learner-class-page">
    <LearnerHeader stitch />
    <main id="main-content" tabIndex={-1} className="learner-class-container">
      <Link className="learner-class-back" to="/learner/search"><BookOpen size={16} /> Tìm gia sư</Link>
      <div className="learner-classes-heading"><div className="learner-class-intro"><div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}><TNMIcon name="my_classes" size={56} animated className="learner-heading-illustration" /><div><h1>Lớp học của tôi</h1><p>Theo dõi lịch học, tin tìm gia sư và hồ sơ ứng tuyển của bạn.</p></div></div></div><div className="learner-class-inline-actions"><Link className="button button--secondary button--md" to="/learner/post-class"><Plus size={17} /> Đăng tin tìm gia sư</Link><Link className="button button--primary button--md" to="/learner/schedule"><Calendar size={17} /> Xem thời khóa biểu</Link></div></div>
      <p className="learner-class-demo"><ShieldCheck size={18} /> {isApiMode() ? 'Trạng thái lớp và ứng tuyển từ API local. Chọn ứng viên cần xác nhận giữ toàn bộ học phí và lịch học trên máy chủ.' : 'Sandbox demo: trạng thái và ứng tuyển lưu trên trình duyệt. Xác minh danh tính thật và thanh toán chưa kết nối.'}</p>
      {scheduling && <SchedulingStatus key={scheduling.batchId} receipt={scheduling} />}{actionNotice && <div className="learner-class-notice" role="status"><span>{actionNotice}</span>{depositThreadId && <Link to={`/messages?thread=${encodeURIComponent(depositThreadId)}`}>Mở hội thoại demo <ArrowRight size={15} /></Link>}</div>}
      {isApiMode() && <p>Thống kê trong trang dữ liệu hiện tại.</p>}
      <div className="learner-classes-stats"><div><TNMIcon name="class_matched" confirmed={groups.matched.length > 0} size={36} /><span>Lớp đã chốt<strong>{groups.matched.length}</strong></span></div><div><TNMIcon name="post_class" size={36} /><span>Tin đang tìm gia sư<strong>{groups.open.length}</strong></span></div><div><TNMIcon name="schedule" size={36} /><span>Buổi học kế tiếp<strong>{upcoming[0] ? proposalLabel(upcoming[0]) : 'Chưa có lịch'}</strong></span></div><div><TNMIcon name="completed_lesson" confirmed={ownedLessons.some(l => l.status === 'completed')} size={36} /><span>Buổi đã hoàn tất<strong>{ownedLessons.filter(lesson => lesson.status === 'completed').length}</strong></span></div></div>
      <div className="learner-class-layout learner-classes-layout">
        <div className="learner-classes-main">
          {isApiMode() && <ApiPagination resource="classes" label="Lớp học của tôi" />}
          <div className="learner-classes-toolbar"><div className="learner-classes-filters" aria-label="Lọc lớp học">{[['all', 'Tất cả lớp'], ['matched', 'Đã chốt gia sư'], ['open', 'Đang tìm gia sư (Mở)'], ['closed', 'Đã đóng / Hết hạn']].map(([value, label]) => <button key={value} type="button" aria-pressed={activeTab === value} className={activeTab === value ? 'is-selected' : ''} onClick={() => setActiveTab(value)}>{label}{!isApiMode() && ` (${groups[value].length})`}</button>)}</div><label className="learner-classes-search"><Search size={17} /><span className="sr-only">Tìm môn học hoặc khối lớp</span><input aria-label="Tìm môn học hoặc khối lớp" value={query} onChange={event => setQuery(event.target.value)} placeholder="Tìm môn, khối lớp..." /></label></div>
          {!visible.length && <section className="learner-class-panel learner-class-empty"><TNMIcon name="empty_classes" size={96} animated className="learner-empty-illustration" /><h2>{query ? 'Không có lớp phù hợp' : 'Chưa có lớp trong nhóm này'}</h2><p>{query ? 'Thử tìm bằng môn học hoặc khối lớp khác.' : 'Đăng tin với lịch học và mức học phí cố định để bắt đầu.'}</p><Link to="/learner/post-class" className="button button--primary button--md">Đăng tin tìm gia sư ngay</Link></section>}
          {visible.map(post => {
            const applications = proposals.filter(proposal => proposal.classPostId === post.id);
            const request = requests.find(item => item.id === post.requestId && item.learnerId === user?.id);
            const linked = ownedLessons.filter(lesson => request && lesson.requestId === request.id);
            const tutor = profiles.find(profile => profile.id === request?.tutorId);
            const completed = linked.filter(lesson => lesson.status === 'completed').length;
            const planned = linked.filter(lesson => lesson.status !== 'cancelled').length;
            return <article key={post.id} className="learner-class-panel learner-owned-card">
              <div className="learner-owned-card-top"><Badge tone={post.status === 'matched' ? 'success' : post.moderationStatus === 'rejected' ? 'danger' : 'warning'}>{postStatus(post)}</Badge><strong className="learner-owned-fee">{post.budgetMode === 'fixed' ? money(isApiMode() ? post.feePerSessionMinor : post.budgetAmount) : 'Tin cũ chưa có học phí cố định'}</strong></div>
              <div className="learner-owned-card-title"><Avatar name={tutor?.name || post.subject} initials={(tutor?.name || post.subject).split(' ').slice(-2).map(value => value[0]).join('')} size="md" /><div><h2><Link to={`/learner/classes/${encodeURIComponent(post.id)}`}>{post.subject} – {post.grade}</Link></h2><p>{tutor?.name || 'Chưa chốt gia sư'}{tutor?.university ? ` · ${tutor.university}` : ''}</p></div></div>
              <div className="learner-owned-meta"><span><MapPin size={15} />{post.format === 'offline' ? post.address || post.location || 'Chưa có địa chỉ' : 'Trực tuyến'}</span><span><Calendar size={15} />{post.scheduleDesc || 'Chưa có lịch học'}</span></div>
              {planned > 0 && <div className="learner-class-progress"><div><span>Tiến độ buổi học</span><strong>{completed} / {planned} buổi</strong></div><progress max={planned} value={completed} aria-label={`${completed} trong ${planned} buổi đã hoàn tất`} /></div>}
              {post.learningGoal && <p className="learner-owned-goal">{post.learningGoal}</p>}
              {post.trialLessonRequested && <span className="learner-owned-trial">Yêu cầu học thử {post.trialMinutes || 45} phút</span>}
              <div className="learner-owned-card-bottom"><button type="button" className="learner-applicants-link" onClick={() => loadApplications(post)}><Users size={17} />{isApiMode() && !Object.hasOwn(applicationCache, post.id) ? 'Xem hồ sơ ứng tuyển' : `${applications.length} hồ sơ${isApiMode() ? ' trong trang' : ' ứng tuyển'}`}{applications.length > 1 ? ' · So sánh các ứng viên' : ''}</button><Link className="button button--primary button--sm" to={`/learner/classes/${encodeURIComponent(post.id)}`}>Xem chi tiết lớp <ArrowRight size={16} /></Link></div>
              {applications.length > 0 && <div className="myclass-proposals-list" style={{ marginTop: '12px' }}>{applications.map(prop => <div key={prop.id} className={`myclass-proposal-card ${prop.status === 'selected' ? 'is-selected' : ''}`}><div className="myclass-proposal-tutor"><Avatar initials={prop.tutorName?.split(' ').slice(-2).map(s => s[0]).join('') || 'GS'} name={prop.tutorName} size="sm" /><div><strong>{prop.tutorName}</strong><p style={{ margin: 0, fontSize: '0.8rem', color: '#64748b' }}>{prop.tutorUniversity}</p></div></div><div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}><span style={{ fontSize: '0.82rem', color: '#b45309' }}>★ {Number.isFinite(prop.tutorRating) ? `${prop.tutorRating}/${isApiMode() ? 10 : 5}` : 'Chưa có đánh giá'}</span><span style={{ fontSize: '0.82rem', color: '#059669' }}>{Number.isFinite(prop.tutorPunctualityRate) ? `${prop.tutorPunctualityRate}% đúng giờ` : 'Chưa có dữ liệu'}</span></div></div>)}</div>}
            </article>;
          })}
        </div>
        <aside className="learner-classes-sidebar"><section className="learner-class-panel"><h2><Calendar size={20} /> Lịch học sắp tới</h2>{upcoming.length ? <ul className="learner-class-agenda">{upcoming.slice(0, 4).map(lesson => <li key={lesson.id}><strong>{lesson.subject}</strong><span>{proposalLabel(lesson)}</span><Link to={`/requests/${encodeURIComponent(lesson.requestId)}`}>Xem yêu cầu học <ArrowRight size={14} /></Link></li>)}</ul> : <p>Chưa có buổi học sắp tới được xác nhận.</p>}<Link className="learner-class-text-link" to="/learner/schedule">Xem toàn bộ lịch học <ArrowRight size={15} /></Link></section><section className="learner-post-sandbox"><ShieldCheck size={23} /><h2>{isApiMode() ? 'Thông tin lớp từ máy chủ' : 'Thông tin lớp từ demo'}</h2><p>Tiến độ tính từ các buổi học liên kết. Tin đang chờ duyệt chưa mở nhận ứng tuyển.</p><Link to="/requests">Theo dõi yêu cầu học <ArrowRight size={15} /></Link></section><section className="learner-classes-cta"><h2>Cần tìm gia sư cho môn mới?</h2><p>Đặt học phí cố định và cho gia sư biết mục tiêu của bạn.</p><Link to="/learner/post-class" className="button button--secondary button--md"><Plus size={17} /> Đăng tin tìm gia sư</Link></section></aside>
      </div>
    </main>
    {selectedPost && <div className="learner-post-modal-scrim" onClick={close}><section ref={panelRef} role="dialog" aria-modal="true" aria-labelledby="comparison-title" className="learner-applications-modal" tabIndex={-1} onClick={event => event.stopPropagation()}><div className="learner-applications-heading"><div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}><TNMIcon name="my_classes" size={44} animated /><div><h2 id="comparison-title">Ứng viên gia sư · {selectedPost.subject} – {selectedPost.grade}</h2><p>{isApiMode() ? 'So sánh hồ sơ ứng tuyển do máy chủ trả về.' : 'So sánh các ứng viên bằng thông tin có trong sandbox demo.'}</p></div></div><button className="icon-button" aria-label="Đóng bảng so sánh" onClick={close}><X size={20} /></button></div>{actionNotice && <p className="learner-class-notice" role="status">{actionNotice}</p>}<p className="learner-class-demo">Học phí lớp: {selectedPost.budgetMode === 'fixed' ? money(isApiMode() ? selectedPost.feePerSessionMinor : selectedPost.budgetAmount) : 'Dữ liệu cũ chưa có mức cố định'}. Không xác minh danh tính thật trong demo.</p>{applicationsLoading && <p role="status">Đang tải hồ sơ ứng tuyển…</p>}{!candidates.length && (!isApiMode() || Object.hasOwn(applicationCache, selectedPost.id)) && <div className="learner-empty-inline" style={{ textAlign: 'center', padding: '24px 16px' }}><TNMIcon name="no_applications" size={72} animated /><p style={{ margin: '12px 0 0', fontWeight: 600 }}>Chưa có gia sư nào ứng tuyển vào lớp này.</p></div>}{isApiMode() && <ApiPagination meta={applicationCache[selectedPost.id]?.meta} onPageChange={page => loadApplications(selectedPost, false, page)} disabled={applicationsLoading} label="Hồ sơ ứng tuyển" />}<div>{isApiMode() && <><p>{selectedPost.proposals.length} buổi · Tổng học phí: <strong>{financialMoney(wholeCourseAmount(selectedPost.feePerSessionMinor, selectedPost.proposals.length))}</strong></p><label><input type="checkbox" checked={paymentConsent} disabled={paymentBusy} onChange={event => setPaymentConsent(event.target.checked)} /> Tôi đồng ý giữ toàn bộ học phí từ số dư khả dụng khi chọn gia sư. Máy chủ chỉ xác nhận lịch khi giữ tiền thành công.</label><Link to="/learner/wallet">Mở ví</Link></>}</div><div className="learner-applications-grid">{candidates.map(candidate => { const candidateProfile = profiles.find(profile => profile.id === candidate.tutorId || profile.accountId === candidate.tutorId); return <article className="learner-application" key={candidate.id}><Avatar name={candidate.tutorName} initials={candidate.tutorName?.split(' ').slice(-2).map(value => value[0]).join('') || 'GS'} size="md" /><h3>{candidate.tutorName}</h3><p>{candidate.tutorUniversity || 'Chưa có thông tin học vấn'}</p><dl><div><dt>Học phí trong hồ sơ</dt><dd>{money(isApiMode() ? candidate.feePerSessionMinor : candidate.proposedFee)}</dd></div><div><dt>Đánh giá mẫu</dt><dd>{Number.isFinite(candidate.tutorRating) ? `${candidate.tutorRating} / ${isApiMode() ? 10 : 5}` : 'Chưa có đánh giá'}</dd></div><div><dt>Dữ liệu đúng giờ mẫu</dt><dd>{Number.isFinite(candidate.tutorPunctualityRate) ? `${candidate.tutorPunctualityRate}%` : 'Chưa có dữ liệu'}</dd></div><div><dt>Trạng thái</dt><dd>{candidate.status === 'selected' ? 'Đã chọn gia sư này' : candidate.status === 'matched' ? 'Đã chốt lớp' : candidate.status === 'pending' ? 'Chờ lựa chọn' : candidate.status === 'withdrawn' ? 'Đã rút đơn' : 'Không chọn'}</dd></div></dl><p className="learner-application-note">{candidate.coverNote || 'Gia sư chưa gửi thư giới thiệu.'}</p>{(isApiMode() ? candidate.feePerSessionMinor !== selectedPost.feePerSessionMinor : candidate.proposedFee !== selectedPost.budgetAmount) && <p className="learner-post-hint">Hồ sơ cũ có học phí khác mức cố định của lớp; chưa thể chọn trong luồng này.</p>}{(candidateProfile || isApiMode() && candidate.tutorId) && <Link className="button button--secondary button--md" to={`/tutors/${encodeURIComponent(isApiMode() ? candidate.tutorId : candidateProfile.id)}?classPost=${encodeURIComponent(selectedPost.id)}`}>Xem hồ sơ chi tiết</Link>}<Button disabled={paymentBusy || !canSelect(selectedPost, candidate) || isApiMode() && (!paymentConsent || !wholeCourseAmount(selectedPost.feePerSessionMinor, selectedPost.proposals.length))} onClick={() => select(candidate)}>{candidate.status === 'selected' ? 'Đã chọn gia sư này' : (isApiMode() ? paymentBusy ? 'Đang xác nhận…' : 'Xác nhận giữ học phí & chọn gia sư' : 'Chọn gia sư này')}</Button><Button variant="secondary" icon={MessageSquare} onClick={() => chat(candidate, selectedPost)}>Nhắn tin phỏng vấn</Button>{isApiMode() && candidate.status === 'pending' && <Button variant="secondary" onClick={async () => { const result = await rejectProposal(candidate.id, candidate.classPostId); if (!result.error) await loadApplications(selectedPost, true); setActionNotice(result.error || 'Đã từ chối hồ sơ ứng tuyển.'); }}>Từ chối ứng viên</Button>}</article>; })}</div></section></div>}
    <PublicFooter />
  </div>;
}
