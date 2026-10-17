import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, ArrowRight, BookOpen, Calendar, CheckCircle2, Clock, Download, FileText, Laptop, MapPin, MessageSquare, ShieldCheck } from 'lucide-react';
import useDemoAuth from '../auth/DemoAuthContext.jsx';
import useDemoDomain from '../domain/DemoDomainContext.jsx';
import { isApiMode } from '../../api/mode.js';
import { learnerPage, mapApplication } from '../../api/learner.js';
import { validLocalFile } from '../domain/learning.js';
import LearnerHeader from './LearnerHeader.jsx';
import { PublicFooter } from '../public/PublicChrome.jsx';
import Avatar from '../../components/Avatar.jsx';
import ApiPagination from '../../components/ApiPagination.jsx';
import Badge from '../../components/Badge.jsx';
import Button from '../../components/Button.jsx';
import { isFutureSession, proposalLabel } from '../../data/tutorSchedule.js';
import './learner.css';
import './learner-classes.css';

const fee = amount => typeof amount === 'string' && /^\d+$/.test(amount) ? `${BigInt(amount).toLocaleString('vi-VN')} đ / buổi` : Number.isFinite(amount) ? `${amount.toLocaleString('vi-VN')} đ / buổi` : 'Chưa có học phí cố định';
const lessonStatus = { confirmed: 'Đã xác nhận', upcoming: 'Sắp học', completed: 'Hoàn tất', cancelled: 'Đã hủy' };

export default function LearnerClassDetail() {
  const { id } = useParams();
  const { user } = useDemoAuth();
  const { classPosts = [], lessons = [], requests = [], proposals = [], profiles = [], openConversation, cancelClass, editClass } = useDemoDomain();
  const navigate = useNavigate();
  const [notice, setNotice] = useState('');
  const [editGoal, setEditGoal] = useState('');
  const [actionBusy, setActionBusy] = useState(false);
  const post = classPosts.find(item => item.id === id && user?.id && item.learnerId === user.id);
  const request = post && requests.find(item => item.id === post.requestId && item.learnerId === user?.id);
  const linked = request ? lessons.filter(item => item.requestId === request.id && item.learnerId === user?.id).sort((a, b) => a.date.localeCompare(b.date) || a.start - b.start) : [];
  const current = linked.filter(item => item.status !== 'cancelled');
  const completed = current.filter(item => item.status === 'completed').length;
  const upcoming = current.filter(item => ['confirmed', 'upcoming'].includes(item.status) && isFutureSession(item));
  const next = upcoming[0];
  const [liveApplications, setLiveApplications] = useState(null);
  const [applicationsError, setApplicationsError] = useState('');
  const [applicationsPage, setApplicationsPage] = useState(1);
  const [applicationsMeta, setApplicationsMeta] = useState(null);
  useEffect(() => { setApplicationsPage(1); }, [id]);
  useEffect(() => {
    if (!isApiMode() || !post) return;
    let active = true;
    setLiveApplications(null); setApplicationsError('');
    learnerPage(`/classes/${post.id}/applications`, { page: applicationsPage, limit: 20 }).then(result => { if (active) { setLiveApplications(result.data.map(mapApplication)); setApplicationsMeta(result.meta); } })
      .catch(error => { if (active) setApplicationsError(error.message); });
    return () => { active = false; };
  }, [post?.id, post?.status, applicationsPage]);
  const applications = isApiMode() ? liveApplications || [] : proposals.filter(item => item.classPostId === post?.id);
  const selected = applications.find(item => item.id === post?.selectedProposalId);
  const tutor = profiles.find(item => item.id === request?.tutorId || item.id === selected?.tutorId || item.accountId === selected?.tutorId);
  const materialLessons = linked.filter(lesson => lesson.materials?.some(validLocalFile));
  const recordLessons = linked.filter(lesson => lesson.progress || lesson.notes || lesson.submissions?.length);
  const room = next?.meeting && /^https:\/\//.test(next.meeting) ? next.meeting : null;
  const openChat = async () => {
    if (!tutor || !post) return;
    const result = await openConversation(tutor.id, post.id);
    if (result?.error) { setNotice(result.error); return; }
    navigate(`/messages?thread=${encodeURIComponent(result.threadId)}`);
  };
  const status = !post ? '' : post.moderationStatus === 'rejected' ? 'Tin đã bị Admin ẩn' : post.status === 'matched' ? 'Đã chốt gia sư' : post.status === 'awaiting_deposit' ? 'Chờ chốt lớp demo' : post.status === 'open' ? 'Đang tìm gia sư' : 'Đã đóng';
  return <div className="public-page public-page--learner learner-flow learner-stitch learner-class-page">
    <LearnerHeader stitch />
    <main id="main-content" tabIndex={-1} className="learner-class-container">
      <Link className="learner-class-back" to="/learner/my-classes"><ArrowLeft size={16} /> Lớp học của tôi</Link>
      {!post ? <section className="learner-class-panel learner-class-empty"><BookOpen size={40} /><h1>Không tìm thấy lớp học</h1><p>Lớp không tồn tại hoặc không thuộc tài khoản của bạn.</p><Link to="/learner/my-classes" className="button button--primary button--md">Về lớp học của tôi</Link></section> : <>
        <section className="learner-class-detail-summary"><div className="learner-class-detail-identity"><Avatar name={tutor?.name || post.subject} initials={(tutor?.name || post.subject).split(' ').slice(-2).map(value => value[0]).join('')} size="lg" /><div><div className="learner-class-inline-actions"><Badge tone={post.status === 'matched' ? 'success' : 'warning'}>{status}</Badge><span className="learner-class-id">Mã lớp: {post.id}</span></div><h1>{post.subject} – {post.grade}</h1><p>{tutor?.name || 'Chưa chốt gia sư'}{tutor?.university ? ` · ${tutor.university}` : ''}</p><span className="learner-owned-meta"><MapPin size={15} />{post.format === 'offline' ? `Tại nhà · ${post.address || post.location || 'Chưa có địa chỉ'}` : 'Trực tuyến'}</span></div></div><div className="learner-class-inline-actions"><Link to="/learner/schedule" className="button button--secondary button--md"><Calendar size={17} /> Xem lịch học</Link>{tutor && <Button icon={MessageSquare} onClick={openChat}>Nhắn tin gia sư</Button>}</div></section>
        <p className="learner-class-demo"><ShieldCheck size={18} /> {isApiMode() ? 'Lớp học từ API local. Phòng học chỉ khả dụng khi máy chủ cung cấp URL; thanh toán và thay đổi sau xác nhận chưa được hỗ trợ.' : 'Lớp trong sandbox demo. Tiến độ lấy từ buổi học đã lưu; chưa xác minh danh tính thật, chưa kết nối video hay thanh toán.'}</p>
        {notice && <p role="status" className="learner-class-notice">{notice}</p>}
        {isApiMode() && post.status === 'open' && <section className="learner-class-panel"><h2>Quản lý tin đăng</h2><Button variant="secondary" disabled={actionBusy} onClick={async () => {
          if (!window.confirm('Hủy tin đăng này? Lịch đã xác nhận không được thay đổi.')) return;
          setActionBusy(true); const result = await cancelClass(post.id); setActionBusy(false); setNotice(result.error || 'Đã hủy tin đăng trên máy chủ.');
        }}>Hủy tin trước xác nhận</Button>{post.moderationStatus !== 'rejected' && (!isApiMode() || liveApplications !== null) && !applications.length && (!isApiMode() || applicationsMeta?.page === 1 && !applicationsMeta?.hasMore) && <form onSubmit={async event => {
          event.preventDefault(); setActionBusy(true); const result = await editClass(post.id, { learningGoal: editGoal.trim() }); setActionBusy(false); setNotice(result.error || 'Đã lưu mục tiêu học tập.');
        }}><label>Mục tiêu học tập mới<textarea minLength={2} maxLength={5000} required value={editGoal} onChange={event => setEditGoal(event.target.value)} /></label><Button type="submit" disabled={actionBusy}>Lưu mục tiêu học tập</Button><p>Chỉ sửa nội dung khi tin còn mở và chưa có hồ sơ ứng tuyển. Học phí và lịch cố định được giữ nguyên.</p></form>}</section>}

        <div className="learner-class-layout learner-class-detail-layout">
          <div className="learner-class-detail-main">
            <section className="learner-class-panel"><div className="learner-class-section-heading"><h2>Tiến độ học tập khóa học</h2><span>{completed} / {current.length} buổi</span></div>{current.length ? <div className="learner-class-progress"><progress max={current.length} value={completed} aria-label={`${completed} trong ${current.length} buổi đã hoàn tất`} /><div><span>Buổi đầu tiên</span><span>Hoàn thành lịch đã xác nhận</span></div></div> : <p>Chưa có buổi học liên kết. Lịch và tiến độ xuất hiện sau khi lớp được chốt.</p>}<div className="learner-class-detail-counts"><div><CheckCircle2 size={20} /><strong>{completed} buổi</strong><span>Đã hoàn tất</span></div><div><Calendar size={20} /><strong>{upcoming.length} buổi</strong><span>Sắp tới</span></div><div><Clock size={20} /><strong>{linked.filter(lesson => lesson.status === 'cancelled').length} buổi</strong><span>Đã hủy</span></div></div><h3>Chi tiết các buổi học</h3>{linked.length ? <ul className="learner-class-lesson-list">{linked.map(lesson => <li key={lesson.id}><Calendar size={19} /><div><strong>{proposalLabel(lesson)}</strong><span>{fee(isApiMode() ? lesson.feePerSessionMinor : lesson.sessionFee)}</span></div><Badge tone={lesson.status === 'completed' ? 'success' : lesson.status === 'cancelled' ? 'danger' : 'info'}>{lessonStatus[lesson.status] || 'Chưa rõ trạng thái'}</Badge><Link to={`/requests/${encodeURIComponent(lesson.requestId)}`} aria-label={`Xem yêu cầu của buổi ${proposalLabel(lesson)}`}><ArrowRight size={17} /></Link></li>)}</ul> : <p className="learner-post-hint">Lịch mong muốn: {post.scheduleDesc || 'Chưa có thông tin'}</p>}</section>
            <section className="learner-class-panel learner-class-room"><div className="learner-class-room-icon"><Laptop size={27} /></div><div><h2>Phòng học trực tuyến</h2><p>{post.format !== 'online' ? 'Lớp này đăng ký học trực tiếp.' : room ? `Đường dẫn do gia sư cung cấp cho ${proposalLabel(next)}.` : 'Gia sư chưa cung cấp đường dẫn cho buổi học tiếp theo.'}</p>{room && <a className="button button--primary button--md" href={room} target="_blank" rel="noreferrer">Mở phòng học của gia sư <ArrowRight size={16} /></a>}</div></section>
            <section className="learner-class-panel"><h2>Kho tài liệu học tập của lớp</h2><p>Tài liệu do gia sư lưu cho các buổi học liên kết với lớp này.</p>{materialLessons.length ? materialLessons.map(lesson => <div key={lesson.id} className="learner-class-record"><h3>{proposalLabel(lesson)}</h3><ul className="learner-class-material-list">{lesson.materials.filter(validLocalFile).map((file, index) => <li key={`${file.name}-${index}`}><FileText size={19} /><span>{file.name}</span><a download={file.name} href={file.dataUrl || file.data} aria-label={`Tải ${file.name}`}><Download size={18} /></a></li>)}</ul></div>) : <p className="learner-class-empty-copy">Chưa có tài liệu cho lớp này.</p>}</section>
            <section className="learner-class-panel"><h2>Bài tập &amp; Ghi chú học tập</h2>{recordLessons.length ? recordLessons.map(lesson => <div className="learner-class-record" key={lesson.id}><h3>{proposalLabel(lesson)}</h3>{lesson.progress && <p><strong>Tiến độ:</strong> {lesson.progress}</p>}{lesson.notes && <p>{lesson.notes}</p>}{lesson.submissions?.length > 0 && <p>{lesson.submissions.length} tệp bài tập đã nộp.</p>}</div>) : <p>Chưa có ghi chú hoặc bài tập cho lớp này.</p>}<Link className="learner-class-text-link" to="/learner/schedule">Mở lịch để nộp bài hoặc quản lý buổi học <ArrowRight size={15} /></Link></section>
          </div>
          <aside className="learner-class-detail-sidebar"><section className="learner-class-panel">{tutor ? <><div className="learner-class-tutor-heading"><Avatar name={tutor.name} initials={tutor.name.split(' ').slice(-2).map(value => value[0]).join('')} size="md" /><div><h2>{tutor.name}</h2><p>Gia sư của lớp</p></div></div><p>{tutor.university || 'Chưa có thông tin học vấn'}</p><Button icon={MessageSquare} onClick={openChat}>Nhắn tin gia sư</Button></> : <><h2>Ứng viên gia sư</h2><p>{isApiMode() ? liveApplications === null ? applicationsError || 'Đang tải hồ sơ ứng tuyển…' : `${applications.length} hồ sơ ứng tuyển trong trang từ máy chủ.` : `${applications.length} hồ sơ ứng tuyển trong demo.`}</p><Link to="/learner/my-classes" className="button button--primary button--md"><BookOpen size={17} /> Xem hồ sơ ứng tuyển</Link></>}{isApiMode() && <ApiPagination meta={applicationsMeta} onPageChange={setApplicationsPage} label="Hồ sơ ứng tuyển" />}{request && <Link className="learner-class-text-link" to={`/requests/${encodeURIComponent(request.id)}`}>Xem yêu cầu học <ArrowRight size={15} /></Link>}</section><section className="learner-class-panel"><h2>Thông tin lớp học</h2><dl className="learner-class-info"><div><dt>Môn học</dt><dd>{post.subject}</dd></div><div><dt>Khối lớp</dt><dd>{post.grade || 'Chưa có'}</dd></div><div><dt>Học phí cố định</dt><dd>{post.budgetMode === 'fixed' ? fee(isApiMode() ? post.feePerSessionMinor : post.budgetAmount) : 'Tin cũ chưa có mức cố định'}</dd></div><div><dt>Lịch mong muốn</dt><dd>{post.scheduleDesc || 'Chưa có lịch'}</dd></div>{post.trialLessonRequested && <div><dt>Học thử yêu cầu</dt><dd>{post.trialMinutes || 45} phút</dd></div>}</dl>{post.learningGoal && <><h3>Mục tiêu học tập</h3><p>{post.learningGoal}</p></>}</section><section className="learner-post-sandbox"><h2>Báo vắng &amp; Xin dời lịch</h2><p>Quản lý từng buổi học trong thời khóa biểu. {isApiMode() ? 'Thay đổi sau xác nhận đang BLOCKED, chưa có chính sách/API được duyệt.' : 'Các thay đổi chỉ được mô phỏng trên dữ liệu demo.'}</p><Link className="button button--secondary button--md" to="/learner/schedule"><Calendar size={17} /> Quản lý lịch học</Link></section></aside>
        </div>
      </>}
    </main>
    <PublicFooter />
  </div>;
}
