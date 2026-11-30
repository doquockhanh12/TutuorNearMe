import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowRight,
  Award,
  BookOpen,
  Calendar,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Download,
  FileCheck,
  FileText,
  Lock,
  MapPin,
  MessageSquare,
  ShieldCheck,
  UploadCloud
} from 'lucide-react';
import useDemoAuth from '../auth/DemoAuthContext.jsx';
import useDemoDomain from '../domain/DemoDomainContext.jsx';
import { isApiMode } from '../../api/mode.js';
import { learnerPage, mapApplication } from '../../api/learner.js';
import { validLocalFile } from '../domain/learning.js';
import LessonHomework from '../domain/LessonHomework.jsx';
import LearnerHeader from './LearnerHeader.jsx';
import { PublicFooter } from '../public/PublicChrome.jsx';
import Avatar from '../../components/Avatar.jsx';
import ApiPagination from '../../components/ApiPagination.jsx';
import Badge from '../../components/Badge.jsx';
import Button from '../../components/Button.jsx';
import { proposalLabel } from '../../data/tutorSchedule.js';
import './learner.css';
import './learner-classes.css';

const fee = amount => typeof amount === 'string' && /^\d+$/.test(amount) ? `${BigInt(amount).toLocaleString('vi-VN')} đ / buổi` : Number.isFinite(amount) ? `${amount.toLocaleString('vi-VN')} đ / buổi` : 'Chưa có học phí cố định';

const createDefaultSessions = (post, user) => {
  const subjectName = post?.subject || 'Toán';
  const gradeName = post?.grade || 'Lớp 8';
  return [
    {
      id: `${post?.id || 'post'}-session-1`,
      index: 1,
      title: `Buổi 1: Đại số - Ôn tập phương trình bậc nhất và căn bậc hai`,
      status: 'completed',
      date: '01/10/2026',
      time: '18:30 - 20:00',
      progress: 'Đã hoàn thành 100% nội dung buổi 1: Nắm chắc định lý căn bản và giải bài tập mẫu dạng 1 & 2.',
      notes: 'Học viên tiếp thu nhanh, tương tác tích cực và làm bài tập tại lớp đạt kết quả tốt.',
      topics: ['Phương trình bậc nhất', 'Căn bậc hai số học', 'Biến đổi biểu thức', 'Kỹ thuật rút gọn căn thức'],
      materials: [
        {
          id: 'mat-1-1',
          name: `Slide_BaiGiang_Buoi1_${subjectName}_CanBacHai.pdf`,
          type: 'application/pdf',
          size: '2.4 MB',
          dataUrl: 'data:application/pdf;base64,JVBERi0xLjQKJcTl8uXrCg==',
          description: 'Slide tóm tắt lý thuyết phương trình và ví dụ minh họa'
        },
        {
          id: 'mat-1-2',
          name: `TaiLieu_BoTro_PhuongTrinh_${gradeName}.pdf`,
          type: 'application/pdf',
          size: '1.6 MB',
          dataUrl: 'data:application/pdf;base64,JVBERi0xLjQKJcTl8uXrCg==',
          description: 'Tài liệu tuyển tập bài tập nâng cao và mẹo giải nhanh'
        }
      ],
      homeworkList: [
        {
          id: 'hw-1',
          title: 'Bài tập ôn tập phương trình và rút gọn biểu thức',
          description: 'Hoàn thiện 5 bài tập rút gọn trong phiếu bài tập đính kèm, trình bày rõ từng bước giải.',
          startDate: '01/10/2026',
          dueDate: '03/10/2026',
          assignedMaterial: {
            name: 'DeBai_BTVN_Buoi1.pdf',
            dataUrl: 'data:application/pdf;base64,JVBERi0xLjQKJcTl8uXrCg=='
          },
          submissions: [
            {
              id: 'sub-1',
              learnerId: user?.id || 'demo-learner',
              learnerName: user?.fullName || 'Nguyễn Minh Anh',
              fileName: 'BaiLam_NguyenMinhAnh_Buoi1.pdf',
              fileData: 'data:application/pdf;base64,JVBERi0xLjQKJcTl8uXrCg==',
              submittedAt: '02/10/2026 lúc 20:15',
              score: '9.0 / 10',
              feedback: 'Bài làm rất tốt, trình bày mạch lạc và lập luận chặt chẽ. Cần chú ý điều kiện xác định ở câu 3b.'
            }
          ]
        }
      ]
    },
    {
      id: `${post?.id || 'post'}-session-2`,
      index: 2,
      title: `Buổi 2: Hình học - Hệ thức lượng và phương pháp giải toán hình học`,
      status: 'completed',
      date: '03/10/2026',
      time: '18:30 - 20:00',
      progress: 'Đã hoàn thành các bài tập nâng cao và giải đáp các thắc mắc về phương pháp giải nhanh.',
      notes: 'Học viên cần rèn luyện thêm kỹ năng vẽ hình và ghi giả thiết kết luận cẩn thận.',
      topics: ['Hệ thức lượng trong tam giác', 'Tỉ số lượng giác', 'Ứng dụng đo đạc thực tế'],
      materials: [
        {
          id: 'mat-2-1',
          name: `BaiGiang_Buoi2_${subjectName}_HeThucLuong.pdf`,
          type: 'application/pdf',
          size: '3.1 MB',
          dataUrl: 'data:application/pdf;base64,JVBERi0xLjQKJcTl8uXrCg==',
          description: 'Slide định lý hệ thức lượng và bài toán thực tế'
        }
      ],
      homeworkList: [
        {
          id: 'hw-2',
          title: 'Bài tập nâng cao: Hệ phương trình và ứng dụng thực tế',
          description: 'Giải các bài toán thực tế và lập phương trình theo hướng dẫn buổi học số 2.',
          startDate: '03/10/2026',
          dueDate: '06/10/2026',
          assignedMaterial: {
            name: 'DeBai_BTVN_Buoi2.pdf',
            dataUrl: 'data:application/pdf;base64,JVBERi0xLjQKJcTl8uXrCg=='
          },
          submissions: []
        }
      ]
    },
    {
      id: `${post?.id || 'post'}-session-3`,
      index: 3,
      title: `Buổi 3: ${subjectName} - Chuyên đề nâng cao & Đột phá tư duy`,
      status: 'unopened',
      isLocked: true,
      date: '08/10/2026',
      time: '18:30 - 20:00',
      message: 'Buổi học này chưa mở'
    },
    {
      id: `${post?.id || 'post'}-session-4`,
      index: 4,
      title: `Buổi 4: ${subjectName} - Luyện đề tổng hợp & Kỹ năng làm bài thi`,
      status: 'unopened',
      isLocked: true,
      date: '10/10/2026',
      time: '18:30 - 20:00',
      message: 'Buổi học này chưa mở'
    },
    {
      id: `${post?.id || 'post'}-session-5`,
      index: 5,
      title: `Buổi 5: ${subjectName} - Tổng kết chuyên đề & Đánh giá định kỳ`,
      status: 'unopened',
      isLocked: true,
      date: '15/10/2026',
      time: '18:30 - 20:00',
      message: 'Buổi học này chưa mở'
    }
  ];
};

export default function LearnerClassDetail() {
  const { id } = useParams();
  const apiMode = isApiMode();
  const { user } = useDemoAuth();
  const { classPosts = [], lessons = [], requests = [], proposals = [], profiles = [], listMeta, setListQuery, openConversation, cancelClass, editClass } = useDemoDomain();
  const navigate = useNavigate();
  const [notice, setNotice] = useState('');
  const [editGoal, setEditGoal] = useState('');
  const [actionBusy, setActionBusy] = useState(false);
  const [activeSessionIndex, setActiveSessionIndex] = useState(1);
  const [selectedFiles, setSelectedFiles] = useState({});
  const [submissionNotice, setSubmissionNotice] = useState('');

  const post = classPosts.find(item => item.id === id && (!user?.id || item.learnerId === user.id));
  const request = post && requests.find(item => item.id === post.requestId && item.learnerId === user?.id);
  const linked = request ? lessons.filter(item => item.requestId === request.id && item.learnerId === user?.id).sort((a, b) => a.date.localeCompare(b.date) || a.start - b.start) : [];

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

  // Fallback 5 standard sessions when class has no linked sessions in demo data
  const [customSessions, setCustomSessions] = useState(() => {
    if (apiMode) return null;
    try {
      const saved = localStorage.getItem(`tnm.learner.class.${id}.sessions`);
      if (saved) return JSON.parse(saved);
    } catch {}
    return null;
  });

  const sessionsList = useMemo(() => {
    if (!apiMode && customSessions) return customSessions;
    if (linked.length > 0) {
      return linked.map((l, idx) => ({
        id: l.id,
        index: idx + 1,
        title: l.title || l.topic || `Buổi ${idx + 1}: ${proposalLabel(l)}`,
        status: l.status === 'completed' ? 'completed' : 'unopened',
        isLocked: l.status !== 'completed',
        date: l.date,
        time: `${String(Math.floor(l.start / 60)).padStart(2, '0')}:${String(l.start % 60).padStart(2, '0')} - ${String(Math.floor(l.end / 60)).padStart(2, '0')}:${String(l.end % 60).padStart(2, '0')}`,
        progress: l.progress || 'Đang cập nhật tiến độ học tập.',
        notes: l.notes || 'Chưa có ghi chú từ gia sư.',
        topics: [post?.subject || 'Môn học'],
        materials: l.materials?.filter(validLocalFile) || [],
        homeworkList: apiMode ? [] : l.homeworkList || (l.submissions?.length ? [{
          id: `hw-legacy-${l.id}`,
          title: 'Bài tập về nhà',
          description: 'Bài tập rèn luyện củng cố kiến thức.',
          startDate: l.date,
          dueDate: l.date,
          assignedMaterial: null,
          submissions: l.submissions.map((sub, sIdx) => ({
            id: `sub-${sIdx}`,
            learnerId: sub.submittedBy || user?.id,
            learnerName: user?.fullName || 'Học viên',
            fileName: sub.name || 'BaiLam.pdf',
            fileData: sub.dataUrl || sub.data,
            submittedAt: sub.submittedAt ? new Date(sub.submittedAt).toLocaleString('vi-VN') : 'Đã nộp',
            score: '9.0 / 10',
            feedback: 'Bài làm đầy đủ, đúng yêu cầu.'
          }))
        }] : [])
      }));
    }
    return apiMode ? [] : createDefaultSessions(post, user);
  }, [apiMode, customSessions, linked, post, user]);

  const totalSessions = sessionsList.length;
  const completedCount = sessionsList.filter(s => s.status === 'completed').length;
  const currentSession = sessionsList[Math.min(Math.max(1, activeSessionIndex), totalSessions) - 1] || sessionsList[0];

  const handleFileSelect = (hwId, file) => {
    if (!file) return;
    const fallbackDataUrl = 'data:application/pdf;base64,JVBERi0xLjQKJcTl8uXrCg==';
    try {
      const reader = new FileReader();
      reader.onload = (e) => {
        setSelectedFiles(prev => ({
          ...prev,
          [hwId]: {
            name: file.name,
            type: file.type || 'application/pdf',
            dataUrl: e.target?.result || fallbackDataUrl
          }
        }));
      };
      reader.onerror = () => {
        setSelectedFiles(prev => ({
          ...prev,
          [hwId]: { name: file.name, type: file.type || 'application/pdf', dataUrl: fallbackDataUrl }
        }));
      };
      reader.readAsDataURL(file);
    } catch {
      setSelectedFiles(prev => ({
        ...prev,
        [hwId]: { name: file.name, type: file.type || 'application/pdf', dataUrl: fallbackDataUrl }
      }));
    }
  };

  const handleHomeworkSubmit = (sessionId, hwId) => {
    const file = selectedFiles[hwId];
    if (!file) {
      setNotice('Vui lòng chọn tệp bài làm trước khi nộp.');
      return;
    }
    const newSubmission = {
      id: `sub-${Date.now()}`,
      learnerId: user?.id || 'demo-learner',
      learnerName: user?.fullName || 'Nguyễn Minh Anh',
      fileName: file.name,
      fileData: file.dataUrl,
      submittedAt: 'Vừa xong',
      score: null,
      feedback: ''
    };

    const updated = sessionsList.map(sess => {
      if (sess.id !== sessionId) return sess;
      return {
        ...sess,
        homeworkList: (sess.homeworkList || []).map(hw => {
          if (hw.id !== hwId) return hw;
          return {
            ...hw,
            submissions: [newSubmission, ...(hw.submissions || [])]
          };
        })
      };
    });

    setCustomSessions(updated);
    try {
      localStorage.setItem(`tnm.learner.class.${id}.sessions`, JSON.stringify(updated));
    } catch {}
    setSelectedFiles(prev => ({ ...prev, [hwId]: null }));
    setSubmissionNotice('Đã nộp bài tập về nhà thành công!');
    setTimeout(() => setSubmissionNotice(''), 4000);
  };

  const openChat = async () => {
    if (!tutor || !post) return;
    const result = await openConversation(tutor.id, post.id);
    if (result?.error) { setNotice(result.error); return; }
    navigate(`/messages?thread=${encodeURIComponent(result.threadId)}`);
  };

  const status = !post ? '' : post.moderationStatus === 'rejected' ? 'Tin đã bị Admin ẩn' : post.status === 'matched' ? 'Đã chốt gia sư' : post.status === 'awaiting_deposit' ? 'Chờ chốt lớp demo' : post.status === 'open' ? 'Đang tìm gia sư' : 'Đã đóng';

  return (
    <div className="public-page public-page--learner learner-flow learner-stitch learner-class-page">
      <LearnerHeader stitch />
      <main id="main-content" tabIndex={-1} className="learner-class-container">
        <Link className="learner-class-back" to="/learner/my-classes"><ArrowLeft size={16} /> Lớp học của tôi</Link>
        {!post ? (
          <section className="learner-class-panel learner-class-empty">
            <BookOpen size={40} />
            <h1>Không tìm thấy lớp học</h1>
            <p>Lớp không tồn tại hoặc không thuộc tài khoản của bạn.</p>
            <Link to="/learner/my-classes" className="button button--primary button--md">Về lớp học của tôi</Link>
          </section>
        ) : (
          <>
            <section className="learner-class-detail-summary">
              <div className="learner-class-detail-identity">
                <Avatar name={tutor?.name || post.subject} initials={(tutor?.name || post.subject).split(' ').slice(-2).map(value => value[0]).join('')} size="lg" />
                <div>
                  <div className="learner-class-inline-actions">
                    <Badge tone={post.status === 'matched' ? 'success' : 'warning'}>{status}</Badge>
                    <span className="learner-class-id">Mã lớp: {post.id}</span>
                  </div>
                  <h1>{post.subject} – {post.grade}</h1>
                  <p>{tutor?.name || 'Chưa chốt gia sư'}{tutor?.university ? ` · ${tutor.university}` : ''}</p>
                  <span className="learner-owned-meta"><MapPin size={15} />{post.format === 'offline' ? `Tại nhà · ${post.address || post.location || 'Chưa có địa chỉ'}` : 'Trực tuyến'}</span>
                </div>
              </div>
              <div className="learner-class-inline-actions">
                <Link to="/learner/schedule" className="button button--secondary button--md"><Calendar size={17} /> Xem lịch học</Link>
                {tutor && <Button icon={MessageSquare} onClick={openChat}>Nhắn tin gia sư</Button>}
              </div>
            </section>

            <p className="learner-class-demo">
              <ShieldCheck size={18} /> {isApiMode() ? 'Lớp học từ API local. Phòng học chỉ khả dụng khi máy chủ cung cấp URL; thanh toán và thay đổi sau xác nhận chưa được hỗ trợ.' : 'Lớp trong sandbox demo. Tiến độ lấy từ buổi học đã lưu; chưa xác minh danh tính thật, chưa kết nối video hay thanh toán.'}
            </p>

            {notice && <p role="status" className="learner-class-notice">{notice}</p>}
            {submissionNotice && <p role="status" className="learner-class-notice" style={{ background: '#e4f8ef', color: '#005338' }}>{submissionNotice}</p>}

            {isApiMode() && post.status === 'open' && (
              <section className="learner-class-panel">
                <h2>Quản lý tin đăng</h2>
                <Button variant="secondary" disabled={actionBusy} onClick={async () => {
                  if (!window.confirm('Hủy tin đăng này? Lịch đã xác nhận không được thay đổi.')) return;
                  setActionBusy(true); const result = await cancelClass(post.id); setActionBusy(false); setNotice(result.error || 'Đã hủy tin đăng trên máy chủ.');
                }}>Hủy tin trước xác nhận</Button>
                {post.moderationStatus !== 'rejected' && (!isApiMode() || liveApplications !== null) && !applications.length && (!isApiMode() || (applicationsMeta?.page === 1 && !applicationsMeta?.hasMore)) && (
                  <form onSubmit={async event => {
                    event.preventDefault(); setActionBusy(true); const result = await editClass(post.id, { learningGoal: editGoal.trim() }); setActionBusy(false); setNotice(result.error || 'Đã lưu mục tiêu học tập.');
                  }}>
                    <label>Mục tiêu học tập mới
                      <textarea minLength={2} maxLength={5000} required value={editGoal} onChange={event => setEditGoal(event.target.value)} />
                    </label>
                    <Button type="submit" disabled={actionBusy}>Lưu mục tiêu học tập</Button>
                    <p>Chỉ sửa nội dung khi tin còn mở và chưa có hồ sơ ứng tuyển. Học phí và lịch cố định được giữ nguyên.</p>
                  </form>
                )}
              </section>
            )}

            <div className="learner-class-layout learner-class-detail-layout">
              <div className="learner-class-detail-main">
                {/* 1. Thanh trượt tiến độ buổi học (Session Scrubber) */}
                {currentSession && <section className="session-scrubber-panel">
                  <div className="session-scrubber-header">
                    <h2>Tiến độ học tập khóa học</h2>
                    <span className="session-scrubber-badge">
                      <CheckCircle2 size={16} /> {completedCount} / {totalSessions} buổi hoàn tất
                    </span>
                  </div>

                  <p className="session-scrubber-hint">
                    Kéo thanh trượt hoặc bấm chọn buổi học để xem lại chi tiết nội dung, bài giảng và bài tập về nhà:
                  </p>

                  <div className="session-scrubber-slider-wrap">
                    <input
                      type="range"
                      min="1"
                      max={totalSessions}
                      value={activeSessionIndex}
                      onChange={(e) => setActiveSessionIndex(Number(e.target.value))}
                      className="session-scrubber-slider"
                      aria-label="Thanh trượt tiến độ"
                    />
                  </div>

                  <div className="session-scrubber-milestones">
                    {sessionsList.map(sess => {
                      const isActive = sess.index === activeSessionIndex;
                      const isCompleted = sess.status === 'completed';
                      return (
                        <button
                          key={sess.id}
                          type="button"
                          className={`session-milestone-node ${isActive ? 'is-active' : ''} ${isCompleted ? 'is-completed' : 'is-unopened'}`}
                          onClick={() => setActiveSessionIndex(sess.index)}
                          aria-label={`Buổi ${sess.index}`}
                        >
                          <div className="session-milestone-icon">
                            {isCompleted ? <CheckCircle2 size={16} /> : <Lock size={14} />}
                          </div>
                          <span className="session-milestone-label">Buổi {sess.index}</span>
                          <span className="session-milestone-status">
                            {isCompleted ? 'Hoàn tất' : 'Chưa mở'}
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  <div className="session-scrubber-controls">
                    <button
                      type="button"
                      className="button button--secondary button--sm"
                      disabled={activeSessionIndex <= 1}
                      onClick={() => setActiveSessionIndex(p => Math.max(1, p - 1))}
                    >
                      <ChevronLeft size={16} /> Buổi trước
                    </button>
                    <span className="session-scrubber-current-label">
                      Đang xem: Buổi {activeSessionIndex} / {totalSessions}
                    </span>
                    <button
                      type="button"
                      className="button button--secondary button--sm"
                      disabled={activeSessionIndex >= totalSessions}
                      onClick={() => setActiveSessionIndex(p => Math.min(totalSessions, p + 1))}
                    >
                      Buổi kế tiếp <ChevronRight size={16} />
                    </button>
                  </div>
                </section>}
                {apiMode && (listMeta.lessons?.hasMore || listMeta.lessons?.page > 1) && (
                  <ApiPagination resource="lessons" label="Danh sách buổi học" onPageChange={page => {
                    setActiveSessionIndex(1);
                    setListQuery('lessons', { page });
                  }} />
                )}

                {/* 2. Chi tiết Buổi học được chọn */}
                {!currentSession ? <p>Chưa có buổi học trong lớp.</p> : currentSession.status === 'unopened' ? (
                  <section className="session-locked-card">
                    <div className="session-locked-icon">
                      <Lock size={36} />
                    </div>
                    <h2 className="session-locked-title">Buổi học này chưa mở</h2>
                    <p className="session-locked-notice">
                      {apiMode ? 'Nội dung buổi học được mở theo lịch đào tạo.' : 'Chỉ có học viên là không xem trước được buổi học. Toàn bộ nội dung bài giảng, tài liệu học tập và bài tập về nhà của buổi học này sẽ được mở sau khi buổi học bắt đầu theo lịch đào tạo.'}
                    </p>
                    <div className="session-locked-details">
                      <div>
                        <Calendar size={16} /> <strong>Thời gian dự kiến:</strong> {currentSession.date} ({currentSession.time})
                      </div>
                      <div>
                        <Clock size={16} /> <strong>Trạng thái:</strong> <Badge tone="neutral">Chưa mở</Badge>
                      </div>
                    </div>
                  </section>
                ) : (
                  <section className="session-detail-panel">
                    <div className="session-detail-header">
                      <h2 className="session-lesson-title">{currentSession.title}</h2>
                      <div className="session-lesson-meta">
                        <Badge tone="success">Hoàn tất</Badge>
                        <span className="session-time-meta">
                          <Calendar size={15} /> {currentSession.date} · {currentSession.time}
                        </span>
                      </div>
                    </div>

                    {/* Section 1: Học cái gì */}
                    <div className="session-block session-block--learned">
                      <div className="session-block-heading">
                        <BookOpen size={20} />
                        <h3>Học cái gì</h3>
                      </div>
                      <p className="session-block-sub">Tóm tắt nội dung kiến thức và tiến độ học tập đã đạt được trong buổi học.</p>
                      
                      {currentSession.progress && (
                        <div className="session-progress-box">
                          <strong>Tiến độ:</strong> {currentSession.progress}
                        </div>
                      )}

                      {currentSession.notes && (
                        <div className="session-notes-box">
                          <strong>Ghi chú bài giảng:</strong> {currentSession.notes}
                        </div>
                      )}

                      {currentSession.topics?.length > 0 && (
                        <div className="session-topics-list">
                          <strong>Trọng tâm kiến thức:</strong>
                          {currentSession.topics.map(topic => (
                            <span key={topic} className="session-topic-pill">{topic}</span>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* Section 2: Bài giảng & Tài liệu */}
                    <div className="session-block session-block--materials">
                      <div className="session-block-heading">
                        <FileText size={20} />
                        <h3>Bài giảng &amp; Tài liệu</h3>
                      </div>
                      <p className="session-block-sub">Tài liệu, giáo trình và bài giảng do gia sư tải lên cho buổi học này.</p>
                      
                      {currentSession.materials?.length > 0 ? (
                        <div className="session-materials-grid">
                          {currentSession.materials.map((mat, mIdx) => (
                            <div key={mat.id || `${mat.name}-${mIdx}`} className="session-material-card">
                              <div className="session-material-info">
                                <div className="session-material-icon"><FileText size={22} /></div>
                                <div>
                                  <strong>{mat.name}</strong>
                                  <p>{mat.description || 'Tài liệu bài giảng của buổi học'}</p>
                                  {mat.size && <small>{mat.size}</small>}
                                </div>
                              </div>
                              <a download={mat.name} href={mat.dataUrl || mat.data} className="button button--secondary button--sm session-download-btn">
                                <Download size={15} /> Tải bài giảng
                              </a>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <p className="learner-class-empty-copy">Chưa có bài giảng hoặc tài liệu cho buổi học này.</p>
                      )}
                    </div>

                    {/* Section 3: Bài tập về nhà đã nộp */}
                    {!apiMode && <div className="session-block session-block--homework">
                      <div className="session-block-heading">
                        <FileCheck size={20} />
                        <h3>Bài tập về nhà đã nộp</h3>
                      </div>
                      <p className="session-block-sub">Danh sách bài tập được giao và tình trạng bài làm nộp về của học viên.</p>

                      {currentSession.homeworkList?.length > 0 ? (
                        currentSession.homeworkList.map(hw => {
                          const submission = hw.submissions?.[0];
                          return (
                            <div key={hw.id} className="session-homework-card">
                              <div className="session-homework-header">
                                <h4>{hw.title}</h4>
                                {submission ? (
                                  <Badge tone="success">Đã nộp bài</Badge>
                                ) : (
                                  <Badge tone="warning">Chưa nộp bài</Badge>
                                )}
                              </div>

                              {hw.description && (
                                <p className="session-homework-desc">{hw.description}</p>
                              )}

                              <div className="session-homework-deadline">
                                <Clock size={15} />
                                <span>Hạn nộp: Từ ngày {hw.startDate || currentSession.date} đến ngày {hw.dueDate || 'Chưa ấn định'}</span>
                              </div>

                              {hw.assignedMaterial && (
                                <div className="session-homework-assigned-file">
                                  <div style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
                                    <FileText size={16} />
                                    <span>Tệp đề bài: <strong>{hw.assignedMaterial.name}</strong></span>
                                  </div>
                                  <a download={hw.assignedMaterial.name} href={hw.assignedMaterial.dataUrl || hw.assignedMaterial.data} className="session-text-action">
                                    <Download size={14} /> Tải đề bài
                                  </a>
                                </div>
                              )}

                              {submission ? (
                                <div className="session-submission-view">
                                  <div className="session-submission-title">
                                    <CheckCircle2 size={18} />
                                    <span>Bài làm của học viên đã nộp:</span>
                                  </div>

                                  <div className="session-submission-file-row">
                                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0 }}>
                                      <FileText size={20} style={{ color: '#15803d', flexShrink: 0 }} />
                                      <div className="session-submission-file-meta">
                                        <strong>{submission.fileName}</strong>
                                        <span>Đã nộp: {submission.submittedAt}</span>
                                      </div>
                                    </div>
                                    <a download={submission.fileName} href={submission.fileData} className="button button--secondary button--sm">
                                      <Download size={14} /> Tải bài làm
                                    </a>
                                  </div>

                                  {submission.score !== null && submission.score !== undefined ? (
                                    <div className="session-grading-box">
                                      <div className="session-grading-score">
                                        <Award size={18} />
                                        <span>Điểm số:</span>
                                        <strong>{submission.score}</strong>
                                      </div>
                                      {submission.feedback && (
                                        <div className="session-grading-feedback">
                                          <span>Nhận xét của gia sư:</span>
                                          <p>"{submission.feedback}"</p>
                                        </div>
                                      )}
                                    </div>
                                  ) : (
                                    <p className="session-grading-pending">
                                      <Clock size={15} /> Đang chờ gia sư chấm điểm bài làm này.
                                    </p>
                                  )}
                                </div>
                              ) : (
                                <div className="session-submit-box">
                                  <strong>Nộp bài tập về nhà:</strong>
                                  <p>Tải lên tệp bài làm của bạn (ảnh hoặc tài liệu PDF).</p>
                                  <form
                                    onSubmit={(e) => {
                                      e.preventDefault();
                                      handleHomeworkSubmit(currentSession.id, hw.id);
                                    }}
                                    className="session-submit-form"
                                  >
                                    <label htmlFor={`hw-file-${hw.id}`} className="session-file-label">
                                      <input
                                        id={`hw-file-${hw.id}`}
                                        type="file"
                                        aria-label={`Chọn tệp nộp cho bài tập ${hw.title}`}
                                        className="session-file-input"
                                        onChange={(e) => handleFileSelect(hw.id, e.target.files?.[0])}
                                      />
                                    </label>
                                    <Button
                                      type="submit"
                                      variant="primary"
                                      size="sm"
                                      icon={UploadCloud}
                                      disabled={!selectedFiles[hw.id]}
                                    >
                                      Nộp bài tập về nhà
                                    </Button>
                                  </form>
                                </div>
                              )}
                            </div>
                          );
                        })
                      ) : (
                        <p className="learner-class-empty-copy">Không có bài tập về nhà được giao cho buổi này.</p>
                      )}
                    </div>}
                  </section>
                )}
                {apiMode && currentSession && <LessonHomework key={currentSession.id} lessonId={currentSession.id} role="learner" />}
              </div>

              <aside className="learner-class-detail-sidebar">
                <section className="learner-class-panel">
                  {tutor ? (
                    <>
                      <div className="learner-class-tutor-heading">
                        <Avatar name={tutor.name} initials={tutor.name.split(' ').slice(-2).map(value => value[0]).join('')} size="md" />
                        <div>
                          <h2>{tutor.name}</h2>
                          <p>Gia sư của lớp</p>
                        </div>
                      </div>
                      <p>{tutor.university || 'Chưa có thông tin học vấn'}</p>
                      <Button icon={MessageSquare} onClick={openChat}>Nhắn tin gia sư</Button>
                    </>
                  ) : (
                    <>
                      <h2>Ứng viên gia sư</h2>
                      <p>{isApiMode() ? liveApplications === null ? applicationsError || 'Đang tải hồ sơ ứng tuyển…' : `${applications.length} hồ sơ ứng tuyển trong trang từ máy chủ.` : `${applications.length} hồ sơ ứng tuyển trong demo.`}</p>
                      <Link to="/learner/my-classes" className="button button--primary button--md"><BookOpen size={17} /> Xem hồ sơ ứng tuyển</Link>
                    </>
                  )}
                  {isApiMode() && <ApiPagination meta={applicationsMeta} onPageChange={setApplicationsPage} label="Hồ sơ ứng tuyển" />}
                  {request && <Link className="learner-class-text-link" to={`/requests/${encodeURIComponent(request.id)}`}>Xem yêu cầu học <ArrowRight size={15} /></Link>}
                </section>

                <section className="learner-class-panel">
                  <h2>Thông tin lớp học</h2>
                  <dl className="learner-class-info">
                    <div><dt>Môn học</dt><dd>{post.subject}</dd></div>
                    <div><dt>Khối lớp</dt><dd>{post.grade || 'Chưa có'}</dd></div>
                    <div><dt>Học phí cố định</dt><dd>{post.budgetMode === 'fixed' ? fee(isApiMode() ? post.feePerSessionMinor : post.budgetAmount) : 'Tin cũ chưa có mức cố định'}</dd></div>
                    <div><dt>Lịch mong muốn</dt><dd>{post.scheduleDesc || 'Chưa có lịch'}</dd></div>
                    {post.trialLessonRequested && <div><dt>Học thử yêu cầu</dt><dd>{post.trialMinutes || 45} phút</dd></div>}
                  </dl>
                  {post.learningGoal && (
                    <>
                      <h3>Mục tiêu học tập</h3>
                      <p>{post.learningGoal}</p>
                    </>
                  )}
                </section>

                <section className="learner-post-sandbox">
                  <h2>Báo vắng &amp; Xin dời lịch</h2>
                  <p>Quản lý từng buổi học trong thời khóa biểu. {isApiMode() ? 'Thay đổi sau xác nhận đang BLOCKED, chưa có chính sách/API được duyệt.' : 'Các thay đổi chỉ được mô phỏng trên dữ liệu demo.'}</p>
                  <Link className="button button--secondary button--md" to="/learner/schedule"><Calendar size={17} /> Quản lý lịch học</Link>
                </section>
              </aside>
            </div>
          </>
        )}
      </main>
      <PublicFooter />
    </div>
  );
}
