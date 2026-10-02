import RequestSelectionDetails from './RequestSelectionDetails.jsx';
import { useState } from 'react';
import { Link, Navigate, useParams, useSearchParams } from 'react-router-dom';
import { ArrowLeft, ArrowRight, CalendarDays } from 'lucide-react';
import useDemoStorage from '../../hooks/useDemoStorage.js';
import { PublicDialog, PublicFooter, PublicHeader } from '../public/PublicChrome.jsx';
import { money, publicTutors } from '../../data/public.js';
import { initialLearnerRequests } from '../../data/learner.js';

function LearnerShell({ children, title, intro }) {
  const [info, setInfo] = useState(null);
  return <div className="public-page learner-flow"><PublicHeader kind="learner" onInfo={(heading, message) => setInfo({ heading, message })}/><div className="learner-flow__band"><div className="public-wrap"><span className="public-kicker">KHÔNG GIAN NGƯỜI HỌC · DEMO</span><h1>{title}</h1><p>{intro}</p></div></div><main className="public-wrap learner-flow__main">{children}</main><PublicFooter/>{info && <PublicDialog title={info.heading} text={info.message} onClose={() => setInfo(null)}/>}</div>;
}

export function NewRequest() {
  const [params] = useSearchParams();
  const tutorId = params.get('tutor') || publicTutors[0].id;
  return <Navigate replace to={`/tutors/${encodeURIComponent(tutorId)}?${params.toString()}#profile-request`} />;
}

export function MyRequests() {
  const [requests] = useDemoStorage('tnm.learnerRequests', initialLearnerRequests);
  const [filter, setFilter] = useState('Tất cả');
  const visible = filter === 'Tất cả' ? requests : requests.filter((item) => item.status === filter);
  return <LearnerShell title="Yêu cầu học của tôi" intro="Theo dõi trạng thái kết nối và lịch học trong bản demo."><div className="flow-toolbar"><div className="flow-tabs">{['Tất cả','Chờ phản hồi','Đã xác nhận','Hoàn tất'].map((item) => <button className={filter === item ? 'is-active' : ''} onClick={() => setFilter(item)} key={item}>{item}</button>)}</div><Link className="public-btn public-btn--blue" to="/requests/new">Tạo yêu cầu mới</Link></div><div className="flow-list">{visible.map((request) => { const tutor = publicTutors.find((t) => t.id === request.tutorId); return <Link key={request.id} to={`/requests/${request.id}`} className="flow-row"><span className="flow-row__icon"><CalendarDays size={21}/></span><span><strong>{request.subject} với {tutor?.name || 'Gia sư demo'}</strong><small>{request.goal} · {request.schedule}</small></span><span className="flow-status">{request.status}</span><ArrowRight size={18}/></Link>; })}{!visible.length && <div className="public-empty"><h3>Chưa có yêu cầu trong nhóm này</h3><p>Chọn trạng thái khác hoặc tạo yêu cầu học mới.</p></div>}</div></LearnerShell>;
}

export function RequestDetail() {
  const { id } = useParams();
  const [requests, setRequests] = useDemoStorage('tnm.learnerRequests', initialLearnerRequests);
  const request = requests.find((item) => item.id === id);
  const tutor = publicTutors.find((item) => item.id === request?.tutorId);
  const [rating, setRating] = useState(5);
  const [review, setReview] = useState('');
  if (!request) return <LearnerShell title="Không tìm thấy yêu cầu" intro="Yêu cầu này không có trong dữ liệu demo."><Link to="/requests">Xem các yêu cầu</Link></LearnerShell>;
  const update = (patch) => setRequests(requests.map((item) => item.id === id ? { ...item, ...patch } : item));
  return <LearnerShell title="Chi tiết yêu cầu học" intro={`Mã ${request.id} · ${request.status}`}><Link className="flow-back" to="/requests"><ArrowLeft size={17}/> Tất cả yêu cầu</Link><div className="flow-detail-panel"><div><span className="flow-status">{request.status}</span><h2>{request.subject} với {tutor?.name}</h2><p>{request.goal}</p><dl><div><dt>Thời gian</dt><dd>{request.schedule}</dd></div><div><dt>Hình thức</dt><dd>{request.format || 'Tại nhà'}</dd></div><div><dt>Khu vực gia sư</dt><dd>{tutor?.area}</dd></div><div><dt>Học phí tham khảo</dt><dd>{money(tutor?.fee || 0)}đ / buổi</dd></div></dl><RequestSelectionDetails request={request} /></div><aside><h3>Bước tiếp theo</h3><p>{request.status === 'Chờ phản hồi' ? 'Gia sư sẽ xem yêu cầu trong luồng demo.' : request.status === 'Đã xác nhận' ? 'Lịch học đã được xác nhận. Bạn có thể xem chi tiết buổi học.' : request.status === 'Hoàn tất' ? 'Buổi học đã hoàn tất. Bạn có thể để lại đánh giá.' : 'Yêu cầu đã hủy trong bản demo.'}</p>{request.status === 'Đã xác nhận' && <button className="public-btn public-btn--blue" onClick={() => update({status:'Hoàn tất'})}>Đánh dấu đã học xong</button>}{request.status === 'Chờ phản hồi' && <button className="public-btn public-btn--outline-blue" onClick={() => update({status:'Đã hủy'})}>Hủy yêu cầu demo</button>}</aside></div>{request.status === 'Hoàn tất' && <form className="flow-form flow-review" onSubmit={(e) => { e.preventDefault(); update({rating,review}); }}><h2>Đánh giá gia sư</h2>{request.review ? <p role="status">Cảm ơn bạn đã đánh giá {request.rating}/5 sao: “{request.review}”</p> : <><label>Đánh giá<select value={rating} onChange={(e) => setRating(Number(e.target.value))}>{[5,4,3,2,1].map((n) => <option key={n} value={n}>{n} sao</option>)}</select></label><label>Nhận xét<textarea required rows="3" value={review} onChange={(e) => setReview(e.target.value)} placeholder="Buổi học giúp bạn tiến bộ ra sao?"/></label><button className="public-btn public-btn--blue" type="submit">Gửi đánh giá demo</button></>}</form>}</LearnerShell>;
}

