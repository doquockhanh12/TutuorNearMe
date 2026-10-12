import { useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowLeft, ArrowRight, BookOpen, Calendar, CheckCircle2, Clock, Home, Laptop, MapPin, Minus, Plus, ShieldCheck, X } from 'lucide-react';
import useDemoDomain from '../domain/DemoDomainContext.jsx';
import LearnerHeader from './LearnerHeader.jsx';
import { PublicFooter } from '../public/PublicChrome.jsx';
import Button from '../../components/Button.jsx';
import useDialogFocus from '../../hooks/useDialogFocus.js';
import { isFutureSession, localDateKey, proposalLabel } from '../../data/tutorSchedule.js';
import { classOperation, fixedClassFee } from './learnerClassForm.js';
import './learner.css';
import './learner-classes.css';

const GRADES = ['Mầm non', ...Array.from({ length: 12 }, (_, index) => `Lớp ${index + 1}`), 'Đại học', 'Người đi làm'];
const feeLabel = amount => Number(amount || 0).toLocaleString('vi-VN');

export default function LearnerPostClass() {
  const navigate = useNavigate();
  const { subjects = [], locations = [], postClass } = useDemoDomain();
  const [subject, setSubject] = useState('Toán');
  const [grade, setGrade] = useState('Lớp 8');
  const [format, setFormat] = useState('offline');
  const [location, setLocation] = useState(locations[0] ? `${locations[0].name}, ${locations[0].city}` : '');
  const [address, setAddress] = useState('');
  const [scheduleDesc, setScheduleDesc] = useState('');
  const [proposals, setProposals] = useState([]);
  const [sessionDate, setSessionDate] = useState('');
  const [sessionTime, setSessionTime] = useState('');
  const [sessionDuration, setSessionDuration] = useState(45);
  const [budgetAmount, setBudgetAmount] = useState('250000');
  const [learningGoal, setLearningGoal] = useState('');
  const [trialLessonRequested, setTrialLessonRequested] = useState(false);
  const [error, setError] = useState('');
  const [confirming, setConfirming] = useState(false);
  const [consent, setConsent] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const operation = useRef(null);
  const submitted = useRef(false);
  const dialogRef = useDialogFocus(() => setConfirming(false), confirming);
  const previewTitle = `${subject} – ${grade}`;
  const activeSubjects = subjects.filter(item => item.isActive !== false);

  const addSession = () => {
    const [hours, minutes] = sessionTime.split(':').map(Number);
    const session = { date: sessionDate, start: hours * 60 + minutes, end: hours * 60 + minutes + sessionDuration };
    if (!isFutureSession(session) || session.start > 1320 || session.end > 1440) { setError('Chọn ngày giờ tương lai hợp lệ, bắt đầu trước hoặc lúc 22:00.'); return; }
    if (proposals.some(item => item.date === session.date && item.start < session.end && item.end > session.start)) { setError('Buổi này trùng với lịch đã chọn.'); return; }
    setProposals([...proposals, session].sort((a, b) => a.date.localeCompare(b.date) || a.start - b.start)); setError('');
  };
  const review = event => {
    event.preventDefault();
    if (!subject.trim() || !learningGoal.trim()) { setError('Nhập môn học và mục tiêu học tập, không chỉ khoảng trắng.'); return; }
    if (fixedClassFee(budgetAmount) === null) { setError('Nhập học phí cố định là số nguyên dương, tối đa 100.000.000 đ / buổi.'); return; }
    if (!proposals.length && !scheduleDesc.trim()) { setError('Thêm buổi học cụ thể hoặc nhập lịch học mong muốn.'); return; }
    if (proposals.some(session => !isFutureSession(session))) { setError('Có buổi học đã qua. Hãy xóa và chọn lịch tương lai.'); return; }
    setError(''); setConsent(false); setConfirming(true);
  };
  const submit = () => {
    if (!consent || submitted.current) return;
    const amount = fixedClassFee(budgetAmount);
    if (amount === null || proposals.some(session => !isFutureSession(session))) { setError('Học phí hoặc lịch học không còn hợp lệ. Kiểm tra lại trước khi đăng tin.'); setConfirming(false); return; }
    const payload = { subject: subject.trim(), grade, format, location: format === 'online' ? 'Trực tuyến' : location, address: format === 'online' ? '' : address.trim(), scheduleDesc: proposals.length ? proposals.map(proposalLabel).join(' · ') : scheduleDesc.trim(), proposals, budgetMode: 'fixed', budgetAmount: amount, minBudget: null, maxBudget: null, allowNegotiation: false, learningGoal: learningGoal.trim(), trialLessonRequested };
    // shortcut: local state has no API receipt; keep the UUID stable for same-payload retries until an API adapter is added.
    operation.current = classOperation(operation.current, payload);
    submitted.current = true; setSubmitting(true);
    try {
      const result = postClass({ ...payload, operationId: operation.current.id });
      if (result?.error || !result?.postId) { setError(result?.error || 'Chưa lưu được tin. Hãy thử lại.'); submitted.current = false; setSubmitting(false); setConfirming(false); return; }
      navigate(`/learner/classes/${encodeURIComponent(result.postId)}`);
    } catch { setError('Chưa lưu được tin. Hãy thử lại với thông tin hiện tại.'); submitted.current = false; setSubmitting(false); setConfirming(false); }
  };
  return <div className="public-page public-page--learner learner-flow learner-stitch learner-class-page">
    <LearnerHeader stitch />
    <main id="main-content" tabIndex={-1} className="learner-class-container">
      <Link className="learner-class-back" to="/learner/my-classes"><ArrowLeft size={16} /> Lớp học của tôi</Link>
      <div className="learner-class-intro"><h1>Đăng tin tìm gia sư &amp; Tạo lớp học mới</h1><p>Chia sẻ nhu cầu học tập, chọn lịch phù hợp và đặt mức học phí cho lớp của bạn.</p></div>
      <p className="learner-class-demo"><ShieldCheck size={18} /> Sandbox demo: tin và ứng tuyển chỉ lưu trên trình duyệt. Bản thật yêu cầu xác minh danh tính trước khi tạo lớp.</p>
      <div className="learner-class-layout">
        <form className="learner-post-form" onSubmit={review}>
          {error && <p className="learner-class-error" role="alert">{error}</p>}
          <section className="learner-class-panel">
            <h2><span className="learner-post-number">1</span> Thông tin lớp học</h2>
            <label htmlFor="class-name">Tên lớp học</label><input id="class-name" value={previewTitle} readOnly /><p className="learner-post-hint">Tên lớp được tạo từ môn học và khối lớp bạn chọn.</p>
            <div className="learner-post-two-fields">
              <div><label htmlFor="class-subject">Môn học cần tìm gia sư <span>*</span></label><input id="class-subject" value={subject} onChange={event => setSubject(event.target.value)} maxLength={80} required list="learner-class-subjects" /><datalist id="learner-class-subjects">{activeSubjects.map(item => <option key={item.id} value={item.name} />)}</datalist></div>
              <div><label htmlFor="class-grade">Khối lớp học viên <span>*</span></label><select id="class-grade" value={grade} onChange={event => setGrade(event.target.value)}>{GRADES.map(item => <option key={item}>{item}</option>)}</select></div>
            </div>
            <div className="learner-post-chips">{activeSubjects.slice(0, 8).map(item => <button className={subject === item.name ? 'is-selected' : ''} aria-pressed={subject === item.name} key={item.id} type="button" onClick={() => setSubject(item.name)}>{item.name}</button>)}</div>
          </section>
          <section className="learner-class-panel">
            <h2><span className="learner-post-number">2</span> Hình thức học tập mong muốn</h2>
            <div className="learner-post-formats">{[['offline', Home, 'Tại nhà (Trực tiếp)', 'Gia sư đến địa điểm bạn chọn'], ['online', Laptop, 'Trực tuyến (Online)', 'Học qua phòng học trực tuyến']].map(([value, Icon, label, description]) => <button key={value} type="button" className={format === value ? 'is-selected' : ''} aria-pressed={format === value} onClick={() => setFormat(value)}><Icon size={24} /><strong>{label}</strong><span>{description}</span>{format === value && <CheckCircle2 size={18} />}</button>)}</div>
            {format === 'offline' && <div className="learner-post-two-fields"><div><label htmlFor="class-location">Khu vực quận / huyện <span>*</span></label><select id="class-location" value={location} onChange={event => setLocation(event.target.value)} required>{!locations.length && <option value="">Chưa có khu vực demo</option>}{locations.map(item => <option key={item.id} value={`${item.name}, ${item.city}`}>{item.name} ({item.city})</option>)}</select></div><div><label htmlFor="class-address">Địa chỉ chi tiết <span>*</span></label><input id="class-address" value={address} onChange={event => setAddress(event.target.value)} maxLength={240} required placeholder="Số nhà, đường, phường" /></div></div>}
            <p className="learner-post-hint">Khu vực ở đây là dữ liệu demo, chưa có tìm kiếm khoảng cách hoặc bản đồ thật.</p>
          </section>
          <section className="learner-class-panel">
            <h2><span className="learner-post-number">3</span> Đặt lịch học &amp; Số buổi</h2><p>Chọn ngày giờ cụ thể để gia sư hiểu lịch mong muốn của bạn. Lịch sẽ được xác nhận khi chốt lớp.</p>
            <div className="learner-post-session-fields"><div><label htmlFor="post-session-date">Ngày học mong muốn</label><input id="post-session-date" type="date" min={localDateKey(new Date())} value={sessionDate} onChange={event => setSessionDate(event.target.value)} /></div><div><label htmlFor="post-session-time">Giờ bắt đầu</label><input id="post-session-time" type="time" max="22:00" value={sessionTime} onChange={event => setSessionTime(event.target.value)} /></div><div><label htmlFor="post-session-duration">Thời lượng buổi học</label><select id="post-session-duration" value={sessionDuration} onChange={event => setSessionDuration(Number(event.target.value))}><option value="45">45 phút</option><option value="90">90 phút</option></select></div></div>
            <Button variant="secondary" icon={Plus} onClick={addSession}>Thêm buổi học</Button>
            {proposals.length > 0 && <ul className="learner-post-session-list">{proposals.map((session, index) => <li key={`${session.date}-${session.start}`}><Calendar size={16} /><span>{proposalLabel(session)}</span><button type="button" aria-label={`Xóa buổi ${index + 1}`} onClick={() => setProposals(proposals.filter((_, position) => index !== position))}><X size={16} /></button></li>)}</ul>}
            <label htmlFor="class-schedule">Lịch học mong muốn {proposals.length ? '(bổ sung)' : '*'}</label><input id="class-schedule" value={scheduleDesc} onChange={event => setScheduleDesc(event.target.value)} maxLength={240} placeholder="Ví dụ: 2 buổi mỗi tuần, vào các buổi tối" required={!proposals.length} />
            <label className="learner-post-checkbox"><input type="checkbox" checked={trialLessonRequested} onChange={event => setTrialLessonRequested(event.target.checked)} /><span>Yêu cầu học thử 45 phút (gia sư cần xác nhận)</span></label>
          </section>
          <section className="learner-class-panel learner-post-fee-panel">
            <h2><span className="learner-post-number">4</span> Mức học phí cố định đề xuất</h2><p>Bạn quyết định học phí cho mỗi buổi. Gia sư ứng tuyển theo mức phí này.</p>
            <label htmlFor="class-budget">Học phí cố định (đ / buổi) <span>*</span></label><div className="learner-post-fee-control"><button type="button" aria-label="Giảm học phí 10.000 đồng" onClick={() => setBudgetAmount(String(Math.max(10000, (Number(budgetAmount) || 0) - 10000)))}><Minus size={18} /></button><input id="class-budget" type="number" min="1" max="100000000" step="1" value={budgetAmount} onChange={event => setBudgetAmount(event.target.value)} required /><span>đ / buổi</span><button type="button" aria-label="Tăng học phí 10.000 đồng" onClick={() => setBudgetAmount(String(Math.min(100000000, (Number(budgetAmount) || 0) + 10000)))}><Plus size={18} /></button></div>
            <div className="learner-post-chips">{[150000, 200000, 250000, 300000].map(amount => <button key={amount} type="button" onClick={() => setBudgetAmount(String(amount))}>{feeLabel(amount)} đ</button>)}</div>
          </section>
          <section className="learner-class-panel"><h2><span className="learner-post-number">5</span> Ghi chú cho gia sư &amp; Mục tiêu học tập</h2><label htmlFor="class-goal">Mục tiêu học tập cụ thể <span>*</span></label><textarea id="class-goal" rows={5} maxLength={2000} value={learningGoal} onChange={event => setLearningGoal(event.target.value)} placeholder="Kiến thức cần củng cố, mục tiêu và điều bạn mong muốn ở gia sư..." required /></section>
          <div className="learner-post-actions"><Link to="/learner/my-classes">Hủy bỏ</Link><Button type="submit" icon={ArrowRight}>Tiếp tục: Kiểm tra &amp; Đăng tin</Button></div>
        </form>
        <aside className="learner-post-sidebar">
          <section className="learner-class-panel learner-post-preview"><div className="learner-post-preview-heading"><h2>Bản xem trước tin đăng</h2><span>DEMO</span></div><div className="learner-post-preview-body"><span className="learner-post-preview-subject">{subject} · {grade}</span><h3>{previewTitle}</h3><ul><li><MapPin size={16} />{format === 'online' ? 'Trực tuyến' : location || 'Chưa chọn khu vực'}</li><li><Clock size={16} />{proposals.length ? `${proposals.length} buổi đã chọn` : scheduleDesc || 'Chưa chọn lịch học'}</li><li><BookOpen size={16} />{trialLessonRequested ? 'Có yêu cầu học thử 45 phút' : 'Không yêu cầu học thử'}</li></ul><div className="learner-post-preview-fee"><span>Học phí cố định</span><strong>{feeLabel(budgetAmount)} đ <small>/ buổi</small></strong></div></div></section>
          <section className="learner-class-panel learner-post-process"><h2>Quy trình kết nối 3 bước</h2><ol><li><strong>Đăng tin tìm gia sư</strong><span>Tin demo chờ kiểm duyệt trước khi mở ứng tuyển.</span></li><li><strong>Xem hồ sơ ứng tuyển</strong><span>So sánh thông tin đã có và chọn gia sư phù hợp.</span></li><li><strong>Xác nhận lịch học</strong><span>Theo dõi các buổi học được liên kết với lớp.</span></li></ol></section>
          <section className="learner-post-sandbox"><ShieldCheck size={22} /><h2>Thông tin minh bạch</h2><p>Chưa gửi tin tới API, chưa xác minh danh tính thật và chưa phát sinh thanh toán. Mã thao tác được giữ cho cùng nội dung khi thử lại.</p><Link to="/help">Xem hướng dẫn &amp; hỗ trợ <ArrowRight size={14} /></Link></section>
        </aside>
      </div>
    </main>
    {confirming && <div className="learner-post-modal-scrim" onClick={() => !submitting && setConfirming(false)}><div ref={dialogRef} className="learner-post-modal" role="dialog" aria-modal="true" aria-labelledby="learner-post-confirm-title" tabIndex={-1} onClick={event => event.stopPropagation()}><h2 id="learner-post-confirm-title">Kiểm tra thông tin trước khi đăng tin</h2><p>Thông tin dưới đây sẽ được lưu vào lớp demo của bạn.</p><dl><div><dt>Tên lớp</dt><dd>{previewTitle}</dd></div><div><dt>Môn &amp; Khối lớp</dt><dd>{subject} · {grade}</dd></div><div><dt>Hình thức</dt><dd>{format === 'online' ? 'Trực tuyến' : `Tại nhà · ${location}`}</dd></div><div><dt>Lịch mong muốn</dt><dd>{proposals.length ? proposals.map(proposalLabel).join(' · ') : scheduleDesc}</dd></div><div><dt>Học phí cố định</dt><dd>{feeLabel(budgetAmount)} đ / buổi</dd></div></dl><label className="learner-post-checkbox"><input type="checkbox" checked={consent} onChange={event => setConsent(event.target.checked)} /><span>Tôi đã kiểm tra thông tin và đồng ý lưu tin trong sandbox demo.</span></label><div className="learner-post-modal-actions"><Button variant="secondary" disabled={submitting} onClick={() => setConfirming(false)}>Kiểm tra lại (Chỉnh sửa)</Button><Button disabled={!consent || submitting} onClick={submit}>{submitting ? 'Đang lưu...' : 'Xác nhận & Đăng tin ngay'}</Button></div></div></div>}
    <PublicFooter />
  </div>;
}
