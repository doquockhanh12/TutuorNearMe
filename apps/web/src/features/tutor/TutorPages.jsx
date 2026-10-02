import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, ArrowRight, CalendarDays, SlidersHorizontal } from 'lucide-react';
import Badge from '../../components/Badge.jsx';
import TutorHeader from './TutorHeader.jsx';
import useDemoStorage from '../../hooks/useDemoStorage.js';
import { initialTutorProfile } from '../../data/tutorDashboard.js';
import TutorSidebar from './TutorSidebar.jsx';
import useTutorWorkspace from './TutorWorkspaceState.jsx';
import { proposedLessons, timeLabel } from '../../data/tutorSchedule.js';

export function TutorShell({ title, subtitle, children }) {
  const [open, setOpen] = useState(false);
  const { requests } = useTutorWorkspace();
  return <div className="workspace tutor-workspace density-standard"><TutorSidebar open={open} onClose={() => setOpen(false)} pendingCount={requests.filter((item) => item.status === 'pending').length}/>{open && <button className="workspace-scrim" aria-label="Đóng điều hướng" onClick={() => setOpen(false)}/>}<div className="workspace__main"><TutorHeader onOpen={() => setOpen(true)}/><main className="tutor-main tutor-flow"><div className="tutor-page-head"><div><span className="eyebrow">KHÔNG GIAN GIA SƯ · DEMO</span><h1>{title}</h1><p>{subtitle}</p></div></div>{children}</main></div></div>;
}

export function TutorProfile() {
  const [profile, setProfile] = useDemoStorage('tnm.tutorProfile', initialTutorProfile);
  const [draft, setDraft] = useState(() => ({ ...profile, sessionMinutes: profile.sessionMinutes === 90 ? 90 : 45 }));
  const [saved, setSaved] = useState(false);
  const change = (key, value) => { setDraft({ ...draft, [key]:value }); setSaved(false); };
  return <TutorShell title="Hồ sơ gia sư" subtitle="Xem và chỉnh thông tin hiển thị trong hồ sơ demo."><div className="tutor-flow__grid"><form className="flow-form" onSubmit={(e) => { e.preventDefault(); setProfile(draft); setSaved(true); }}><h2>Thông tin chuyên môn</h2><label>Họ và tên<input required value={draft.name} onChange={(e) => change('name',e.target.value)}/></label><label>Môn có thể dạy<input required value={draft.subjects} onChange={(e) => change('subjects',e.target.value)}/></label><label>Khu vực dạy<input required value={draft.area} onChange={(e) => change('area',e.target.value)}/></label><label>Mức phí mỗi buổi<input required type="number" min="0" value={draft.fee} onChange={(e) => change('fee',e.target.value)}/></label><label>Thời gian dạy cho một buổi<select value={draft.sessionMinutes} onChange={(e) => change('sessionMinutes', Number(e.target.value))}><option value="45">45 phút</option><option value="90">90 phút</option></select></label><label>Giới thiệu cách dạy<textarea rows="4" value={draft.bio} onChange={(e) => change('bio',e.target.value)}/></label><button className="button button--primary" type="submit">Lưu hồ sơ demo</button>{saved && <p className="flow-success" role="status">Đã lưu hồ sơ trong trình duyệt.</p>}</form><aside className="flow-summary"><span className="eyebrow">XEM TRƯỚC HỒ SƠ</span><h3>{draft.name}</h3><p>{draft.subjects} · {draft.area}</p><strong>{new Intl.NumberFormat('vi-VN').format(Number(draft.fee) || 0)}đ / buổi</strong><p>Thời lượng: {draft.sessionMinutes} phút / buổi</p><p>{draft.bio}</p><Link className="text-link" to="/tutor/timetable">Tiếp tục: lịch dạy học <ArrowRight size={16}/></Link></aside></div></TutorShell>;
}

export function TutorRequests() {
  const { requests } = useTutorWorkspace();
  const [status, setStatus] = useState('all');
  const [query, setQuery] = useState('');
  const visible = requests.filter((item) => (status === 'all' || item.status === status) && `${item.learner} ${item.subject} ${item.area}`.toLocaleLowerCase('vi-VN').includes(query.toLocaleLowerCase('vi-VN')));
  return <TutorShell title="Yêu cầu học" subtitle="Lọc và phản hồi những yêu cầu đang chờ trong bản demo."><div className="tutor-flow__panel"><div className="flow-toolbar"><div className="flow-tabs">{[['all','Tất cả'],['pending','Chờ phản hồi'],['accepted','Đã nhận'],['rejected','Đã từ chối']].map(([value,label]) => <button className={status === value ? 'is-active' : ''} key={value} onClick={() => setStatus(value)}>{label}</button>)}</div><label className="flow-search"><SlidersHorizontal size={17}/><input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Tìm yêu cầu..."/></label></div><div className="flow-list">{visible.map((item) => <Link className="flow-row" to={`/tutor/requests/${item.id}`} key={item.id}><span className="flow-row__icon"><CalendarDays size={20}/></span><span><strong>{item.subject} · {item.learner}</strong><small>{item.area} · {item.schedule} · {item.received}</small></span><Badge tone={item.status === 'pending' ? 'warning' : item.status === 'accepted' ? 'success' : 'danger'}>{item.status === 'pending' ? 'Chờ phản hồi' : item.status === 'accepted' ? 'Đã nhận' : 'Đã từ chối'}</Badge><ArrowRight size={17}/></Link>)}{!visible.length && <p className="empty-line">Không có yêu cầu khớp bộ lọc.</p>}</div></div></TutorShell>;
}

export function TutorRequestDetail() {
  const { id } = useParams();
  const { requests, decide } = useTutorWorkspace();
  const [error, setError] = useState('');
  const request = requests.find((item) => item.id === id);
  if (!request) return <TutorShell title="Không tìm thấy yêu cầu" subtitle="Yêu cầu này không có trong dữ liệu demo."><Link to="/tutor/requests">Về danh sách</Link></TutorShell>;
  const proposals = proposedLessons(request);
  return <TutorShell title="Chi tiết yêu cầu" subtitle={`Mã ${request.id} · ${request.received}`}><Link className="flow-back" to="/tutor/requests"><ArrowLeft size={17}/> Danh sách yêu cầu</Link><div className="flow-detail-panel"><div><Badge tone={request.status === 'pending' ? 'warning' : request.status === 'accepted' ? 'success' : 'danger'}>{request.status === 'pending' ? 'Chờ phản hồi' : request.status === 'accepted' ? 'Đã nhận' : 'Đã từ chối'}</Badge><h2>{request.subject}</h2><p>“{request.note}”</p><dl><div><dt>Người học</dt><dd>{request.learner}</dd></div><div><dt>Khu vực</dt><dd>{request.area}</dd></div><div><dt>Thời gian mong muốn</dt><dd>{request.schedule}</dd></div></dl></div><aside>{error && <p className="flow-error" role="alert">{error}</p>}{proposals.length > 0 && <p>{proposals.map((lesson) => `${lesson.date} ${timeLabel(lesson.start)}-${timeLabel(lesson.end)}`).join(", ")}</p>}<h3>Phản hồi yêu cầu</h3><p>Nhận yêu cầu sẽ tự thêm các buổi dạy vào thời khoá biểu demo trong trình duyệt.</p>{request.status === 'pending' ? <div className="flow-action-stack"><button className="button button--primary" onClick={() => setError(decide(id, 'accepted'))}>Nhận yêu cầu</button><button className="button button--secondary" onClick={() => setError(decide(id, 'rejected'))}>Từ chối</button></div> : <p className="flow-success" role="status">Đã cập nhật trạng thái: {request.status === 'accepted' ? 'Đã nhận' : 'Đã từ chối'}.</p>}</aside></div></TutorShell>;
}
