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
import LessonCompletionPanel from '../wallet/LessonCompletionPanel.jsx';
import LearnerHeader from './LearnerHeader.jsx';
import { PublicFooter } from '../public/PublicChrome.jsx';
import Avatar from '../../components/Avatar.jsx';
import ApiPagination from '../../components/ApiPagination.jsx';
import Badge from '../../components/Badge.jsx';
import Button from '../../components/Button.jsx';
import { proposalLabel } from '../../data/tutorSchedule.js';
import { canonicalFallbackPdfDataUrl } from '../../data/canonicalDemoData.js';
import './learner.css';
import TNMIcon from '../../design-system/TNMIcon.jsx';
import { ScrollReveal } from '../../design-system/motion/MotionSystem.jsx';
import './learner-classes.css';

const fee = amount => typeof amount === 'string' && /^\d+$/.test(amount) ? `${BigInt(amount).toLocaleString('vi-VN')} đ / buổi` : Number.isFinite(amount) ? `${amount.toLocaleString('vi-VN')} đ / buổi` : 'Chưa có học phí cố định';

const lessonStatusLabel = {
  confirmed: 'Đã xác nhận',
  scheduled: 'Đã lên lịch',
  in_progress: 'Đang diễn ra',
  completed: 'Hoàn tất',
  cancelled: 'Đã hủy',
};

export default function LearnerClassDetail() {
  const { id } = useParams();
  const { user } = useDemoAuth();
  const {
    classPosts = [],
    lessons = [],
    requests = [],
    proposals = [],
    profiles = [],
    fourWeekCourses = [],
    openConversation,
    cancelClass,
    editClass,
    submitAssignmentHomework,
  } = useDemoDomain();
  const navigate = useNavigate();
  const apiMode = isApiMode();
  const [notice, setNotice] = useState('');
  const [editTitle, setEditTitle] = useState('');
  const [editGoal, setEditGoal] = useState('');
  const [actionBusy, setActionBusy] = useState(false);
  const [activeSessionIndex, setActiveSessionIndex] = useState(1);
  const [selectedFiles, setSelectedFiles] = useState({});
  const [submissionNotice, setSubmissionNotice] = useState('');

  const post = useMemo(() => {
    const direct = classPosts.find((item) => item.id === id && (!user?.id || item.learnerId === user.id));
    if (direct) return direct;
    const matchedLesson = lessons.find((l) => l.id === id && (!user?.id || l.learnerId === user.id));
    if (matchedLesson) {
      const viaPost = classPosts.find(
        (p) =>
          (!user?.id || p.learnerId === user.id) &&
          ((matchedLesson.classPostId && p.id === matchedLesson.classPostId) ||
            (matchedLesson.requestId && p.requestId === matchedLesson.requestId)),
      );
      if (viaPost) return viaPost;
    }
    const matchedCourse = fourWeekCourses.find(
      (c) => (c.id === id || c.classPostId === id) && (!user?.id || c.learnerId === user.id),
    );
    if (matchedCourse) {
      return classPosts.find(
        (p) =>
          (!user?.id || p.learnerId === user.id) &&
          ((matchedCourse.classPostId && p.id === matchedCourse.classPostId) ||
            (matchedCourse.requestId && p.requestId === matchedCourse.requestId)),
      );
    }
    return undefined;
  }, [classPosts, lessons, fourWeekCourses, id, user?.id]);

  const request = post && requests.find((item) => item.id === post.requestId && (!user?.id || item.learnerId === user.id));
  const matchedCourse = useMemo(
    () =>
      post
        ? fourWeekCourses.find(
            (c) =>
              (!user?.id || c.learnerId === user.id) &&
              (c.classPostId === post.id || (request && c.requestId === request.id)),
          )
        : undefined,
    [fourWeekCourses, post, request, user?.id],
  );
  const linked = useMemo(() => {
    if (!post) return [];
    return lessons
      .filter(
        (item) =>
          (!user?.id || item.learnerId === user.id) &&
          item.status !== 'cancelled' &&
          ((request && item.requestId === request.id) ||
            item.classPostId === post.id ||
            (matchedCourse && item.courseId === matchedCourse.id)),
      )
      .sort((a, b) => a.date.localeCompare(b.date) || a.start - b.start);
  }, [lessons, post, request, matchedCourse, user?.id]);

  const [liveApplications, setLiveApplications] = useState(null);
  const [applicationsError, setApplicationsError] = useState('');
  const [applicationsPage, setApplicationsPage] = useState(1);
  const [applicationsMeta, setApplicationsMeta] = useState(null);

  useEffect(() => { setApplicationsPage(1); setActiveSessionIndex(1); }, [id]);
  useEffect(() => {
    if (post) {
      setEditTitle(post.title || '');
      setEditGoal(post.learningGoal || '');
    }
  }, [post?.id, post?.title, post?.learningGoal]);

  useEffect(() => {
    if (!apiMode || !post) return;
    let active = true;
    setLiveApplications(null); setApplicationsError('');
    learnerPage(`/classes/${post.id}/applications`, { page: applicationsPage, limit: 20 }).then(result => { if (active) { setLiveApplications(result.data.map(mapApplication)); setApplicationsMeta(result.meta); } })
      .catch(error => { if (active) setApplicationsError(error.message); });
    return () => { active = false; };
  }, [apiMode, post?.id, post?.status, applicationsPage]);

  const applications = apiMode ? liveApplications || [] : proposals.filter(item => item.classPostId === post?.id);
  const selected = applications.find(item => item.id === post?.selectedProposalId);
  const tutor = profiles.find(
    (item) =>
      item.id === request?.tutorId ||
      item.id === selected?.tutorId ||
      item.accountId === selected?.tutorId ||
      item.id === post?.tutorId ||
      item.accountId === post?.tutorId
  );

  const sessionsList = useMemo(() => {
    if (!linked.length) return [];
    const unlockedStatuses = new Set(['completed', 'ongoing', 'in_progress', 'started', 'confirmed']);
    return linked.map((l, idx) => {
      const uiStatus =
        l.status === 'completed'
          ? 'completed'
          : unlockedStatuses.has(l.status)
            ? l.status === 'confirmed'
              ? 'confirmed'
              : 'ongoing'
            : 'unopened';
      const mappedHomework = (l.homeworkList || (l.submissions?.length ? [{
        id: `hw-legacy-${l.id}`,
        title: 'Bài tập về nhà',
        description: 'Bài tập rèn luyện củng cố kiến thức.',
        startDate: l.date,
        dueDate: l.date,
        assignedMaterial: null,
        submissions: l.submissions.map((sub, sIdx) => ({
          id: sub.id || `sub-${sIdx}`,
          learnerId: sub.submittedBy || sub.learnerId || user?.id,
          learnerName: sub.learnerName || user?.fullName || 'Học viên',
          fileName: sub.fileName || sub.name || 'BaiLam.pdf',
          fileData: sub.fileData || sub.dataUrl || sub.data,
          submittedAt: sub.submittedAt ? new Date(sub.submittedAt).toLocaleString('vi-VN') : 'Đã nộp',
          score: sub.score ?? null,
          feedback: sub.feedback || ''
        }))
      }] : [])).map((hw) => ({
        ...hw,
        assignedMaterial: hw.assignedMaterial || hw.material || null,
        submissions: (hw.submissions || []).map((sub, sIdx) => ({
          ...sub,
          id: sub.id || `sub-${sIdx}`,
          fileName: sub.fileName || sub.name || 'BaiLam.pdf',
          fileData: sub.fileData || sub.dataUrl || sub.data || canonicalFallbackPdfDataUrl,
          submittedAt: sub.submittedAt ? (String(sub.submittedAt).includes('T') ? new Date(sub.submittedAt).toLocaleString('vi-VN') : sub.submittedAt) : 'Đã nộp',
        })),
      }));

      return {
        id: l.id,
        index: idx + 1,
        title: l.title || l.topic || `Buổi ${idx + 1}: ${proposalLabel(l)}`,
        status: apiMode ? (l.status || 'confirmed') : uiStatus,
        isLocked: !apiMode && uiStatus === 'unopened',
        date: l.date,
        time: `${String(Math.floor(l.start / 60)).padStart(2, '0')}:${String(l.start % 60).padStart(2, '0')} - ${String(Math.floor(l.end / 60)).padStart(2, '0')}:${String(l.end % 60).padStart(2, '0')}`,
        format: l.format,
        meetingUrl: l.meeting || null,
        progress: l.learningRecord?.progress || l.progress || (apiMode ? '' : 'Đang cập nhật tiến độ học tập.'),
        notes: l.learningRecord?.notes || l.notes || '',
        topics: [post?.subject || l.subject || 'Môn học'],
        materials: apiMode ? [] : (l.materials?.filter(validLocalFile) || []),
        homeworkList: apiMode ? [] : mappedHomework,
      };
    });
  }, [apiMode, linked, post, user]);

  const totalSessions = sessionsList.length;
  const completedCount = sessionsList.filter(s => s.status === 'completed').length;
  const currentSession = totalSessions > 0
    ? (sessionsList[Math.min(Math.max(1, activeSessionIndex), totalSessions) - 1] || sessionsList[0])
    : null;

  const handleFileSelect = (hwId, file) => {
    if (!file || apiMode) return;
    const fallbackDataUrl = canonicalFallbackPdfDataUrl;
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
    if (apiMode) return;
    const file = selectedFiles[hwId];
    if (!file) {
      setNotice('Vui lòng chọn tệp bài làm trước khi nộp.');
      return;
    }
    const result = submitAssignmentHomework?.(sessionId, hwId, file);
    if (result?.error) {
      setNotice(result.error);
      return;
    }
    setSelectedFiles(prev => ({ ...prev, [hwId]: null }));
    setSubmissionNotice('Đã nộp bài tập về nhà thành công.');
    setTimeout(() => setSubmissionNotice(''), 4000);
  };

  const openChat = async () => {
    if (!tutor || !post) return;
    const result = await openConversation(tutor.id, post.id);
    if (result?.error) { setNotice(result.error); return; }
    navigate(`/messages?thread=${encodeURIComponent(result.threadId)}`);
  };

  const status = !post ? ''
    : post.moderationStatus === 'rejected' ? 'Tin đã bị Admin ẩn'
    : post.status === 'matched' ? 'Đã chốt gia sư'
    : post.status === 'awaiting_deposit' ? 'Chờ chốt lớp demo'
    : post.status === 'open' ? 'Đang tìm gia sư'
    : post.status === 'cancelled' ? 'Đã hủy'
    : post.status === 'expired' ? 'Đã hết hạn'
    : 'Đã đóng';

  const canEditPendingClass = apiMode
    && post?.status === 'open'
    && post?.moderationStatus === 'pending'
    && liveApplications !== null
    && !applications.length
    && applicationsMeta?.page === 1
    && !applicationsMeta?.hasMore;

  return (
    <div className="public-page public-page--learner learner-flow learner-stitch learner-class-page">
      <LearnerHeader stitch />
      <main id="main-content" tabIndex={-1} className="learner-class-container">
        <Link className="learner-class-back" to="/learner/my-classes"><ArrowLeft size={16} /> Lớp học của tôi</Link>
        {!post ? (
          <section className="learner-class-panel learner-class-empty">
            <TNMIcon name="empty_classes" size={96} animated className="learner-empty-illustration" />
            <h1>Không tìm thấy lớp học</h1>
            <p>Lớp không tồn tại hoặc không thuộc tài khoản của bạn.</p>
            <Link to="/learner/my-classes" className="button button--primary button--md">Về lớp học của tôi</Link>
          </section>
        ) : (
          <>
            <ScrollReveal as="section" className="learner-class-detail-summary" variant="fade-up">
              <div className="learner-class-detail-identity">
                <TNMIcon name={post.status === 'matched' ? 'class_matched' : 'my_classes'} confirmed={post.status === 'matched'} size={124} animated className="learner-class-avatar-icon" />
                <Avatar name={tutor?.name || post.subject} initials={(tutor?.name || post.subject).split(' ').slice(-2).map(value => value[0]).join('')} size="lg" />
                <div>
                  <div className="learner-class-inline-actions">
                    <Badge tone={post.status === 'matched' ? 'success' : post.status === 'cancelled' || post.moderationStatus === 'rejected' ? 'danger' : 'warning'}>{status}</Badge>
                    <span className="learner-class-id">Mã lớp: {post.id}</span>
                  </div>
                  <h1>{post.subject} – {post.grade}</h1>
                  <p>{tutor?.name || (request?.tutorName || 'Chưa chốt gia sư')}{tutor?.university ? ` · ${tutor.university}` : ''}</p>
                  <span className="learner-owned-meta"><MapPin size={15} />{post.format === 'offline' ? `Tại nhà · ${post.address || post.location || 'Theo địa chỉ lớp'}` : 'Trực tuyến'}</span>
                </div>
              </div>
              <div className="learner-class-inline-actions">
                <Link to="/learner/schedule" className="button button--secondary button--md"><Calendar size={17} /> Xem lịch học</Link>
                {tutor && <Button icon={MessageSquare} onClick={openChat}>Nhắn tin gia sư</Button>}
              </div>
            </ScrollReveal>

            <p className="learner-class-demo">
              <ShieldCheck size={18} /> {apiMode
                ? 'Lớp học từ máy chủ API. Học phí và lịch học cố định theo hợp đồng; xác nhận hoàn thành buổi học, điểm danh và tranh chấp trong 24 giờ được xử lý trực tiếp bên dưới.'
                : 'Lớp trong sandbox demo. Tiến độ lấy từ buổi học đã lưu; chưa xác minh danh tính thật, chưa kết nối video hay thanh toán.'}
            </p>

            {notice && <p role="status" className="learner-class-notice">{notice}</p>}
            {submissionNotice && <p role="status" className="learner-class-notice" style={{ background: '#e4f8ef', color: '#005338' }}>{submissionNotice}</p>}

            {apiMode && post.status === 'open' && (
              <section className="learner-class-panel">
                <h2>Quản lý tin đăng</h2>
                <div className="learner-class-inline-actions" style={{ marginBottom: 12 }}>
                  <Button variant="secondary" disabled={actionBusy} onClick={async () => {
                    if (!window.confirm('Hủy tin đăng này? Lịch đã xác nhận không được thay đổi.')) return;
                    setActionBusy(true);
                    const result = await cancelClass(post.id);
                    setActionBusy(false);
                    setNotice(result?.error || 'Đã hủy tin đăng trên máy chủ.');
                  }}>Hủy tin trước xác nhận</Button>
                </div>
                {canEditPendingClass && (
                  <form onSubmit={async event => {
                    event.preventDefault();
                    setActionBusy(true);
                    const payload = {};
                    if (editTitle.trim().length >= 2) payload.title = editTitle.trim();
                    if (editGoal.trim().length >= 2) payload.learningGoal = editGoal.trim();
                    const result = await editClass(post.id, payload);
                    setActionBusy(false);
                    setNotice(result?.error || 'Đã lưu nội dung tin lớp.');
                  }}>
                    <label>Tiêu đề lớp
                      <input minLength={2} maxLength={180} required value={editTitle} onChange={event => setEditTitle(event.target.value)} />
                    </label>
                    <label>Mục tiêu học tập mới
                      <textarea minLength={2} maxLength={5000} required value={editGoal} onChange={event => setEditGoal(event.target.value)} />
                    </label>
                    <Button type="submit" disabled={actionBusy}>Lưu nội dung lớp</Button>
                    <p>Chỉ sửa tiêu đề/mục tiêu khi tin đang chờ duyệt và chưa có hồ sơ ứng tuyển. Học phí và lịch cố định được giữ nguyên.</p>
                  </form>
                )}
              </section>
            )}

            <div className="learner-class-layout learner-class-detail-layout">
              <div className="learner-class-detail-main">
                {totalSessions === 0 ? (
                  <section className="learner-class-panel learner-class-empty">
                    <TNMIcon name="empty_classes" size={72} />
                    <h2>
                      {post.status === 'open' ? 'Lớp đang chờ chọn gia sư'
                        : post.status === 'cancelled' ? 'Tin đăng lớp đã hủy'
                        : 'Chưa có buổi học được khởi tạo'}
                    </h2>
                    <p>
                      {post.status === 'open'
                        ? 'Danh sách buổi học thực tế sẽ được tạo sau khi bạn chọn gia sư, giữ học phí và hệ thống xếp lịch thành công.'
                        : post.status === 'cancelled'
                        ? 'Tin đăng này đã được hủy trước khi ghép lớp.'
                        : 'Chưa có buổi học nào liên kết với lớp học này.'}
                    </p>
                    {post.status === 'open' && (
                      <Link to="/learner/my-classes" className="button button--primary button--md">
                        Xem &amp; chọn ứng viên gia sư
                      </Link>
                    )}
                  </section>
                ) : (
                  <>
                    {/* 1. Thanh trượt tiến độ buổi học (Session Scrubber) */}
                    <ScrollReveal as="section" className="session-scrubber-panel" variant="fade-up">
                      <div className="session-scrubber-header">
                        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                          <TNMIcon name="lesson_in_progress" size={32} animated />
                          <h2>Tiến độ học tập khóa học</h2>
                        </div>
                        <span className="session-scrubber-badge">
                          <CheckCircle2 size={16} /> {completedCount} / {totalSessions} buổi hoàn tất
                        </span>
                      </div>

                      <p className="session-scrubber-hint">
                        Kéo thanh trượt hoặc bấm chọn buổi học để xem lại chi tiết nội dung{apiMode ? ' và trạng thái hoàn thành buổi học:' : ', bài giảng và bài tập về nhà:'}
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
                              className={`session-milestone-node ${isActive ? 'is-active' : ''} ${isCompleted ? 'is-completed' : sess.isLocked ? 'is-unopened' : 'is-unlocked'}`}
                              onClick={() => setActiveSessionIndex(sess.index)}
                              aria-label={`Buổi ${sess.index}`}
                            >
                              <div className="session-milestone-icon">
                                {isCompleted ? <TNMIcon name="completed_lesson" confirmed={true} size={22} animated /> : (apiMode || !sess.isLocked) ? <span>{sess.index}</span> : <Lock size={14} />}
                              </div>
                              <span className="session-milestone-label">Buổi {sess.index}</span>
                              <span className="session-milestone-status">
                                {apiMode ? (lessonStatusLabel[sess.status] || sess.status) : (isCompleted ? 'Hoàn tất' : sess.status === 'ongoing' ? 'Đang học' : sess.status === 'confirmed' ? 'Đã xác nhận' : 'Chưa mở')}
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
                    </ScrollReveal>

                    {/* 2. Chi tiết Buổi học được chọn */}
                    {currentSession && apiMode ? (
                      <section className="session-detail-panel">
                        <div className="session-detail-header">
                          <h2 className="session-lesson-title">{currentSession.title}</h2>
                          <div className="session-lesson-meta">
                            <Badge tone={currentSession.status === 'completed' ? 'success' : currentSession.status === 'cancelled' ? 'danger' : 'info'}>
                              {lessonStatusLabel[currentSession.status] || currentSession.status}
                            </Badge>
                            <span className="session-time-meta">
                              <Calendar size={15} /> {currentSession.date} · {currentSession.time}
                            </span>
                          </div>
                        </div>
                        {currentSession.meetingUrl && (
                          <p className="learner-class-notice">
                            Phòng học do máy chủ cung cấp:{' '}
                            <a href={currentSession.meetingUrl} target="_blank" rel="noopener noreferrer">{currentSession.meetingUrl}</a>
                          </p>
                        )}
                        <LessonCompletionPanel key={currentSession.id} lessonId={currentSession.id} role="learner" />
                      </section>
                    ) : currentSession?.status === 'unopened' ? (
                      <ScrollReveal as="section" className="session-locked-card" variant="fade-up">
                        <div className="session-locked-icon">
                          <Lock size={36} />
                        </div>
                        <h2 className="session-locked-title">Buổi học này chưa mở</h2>
                        <p className="session-locked-notice">
                          Chỉ có học viên là không xem trước được buổi học. Toàn bộ nội dung bài giảng, tài liệu học tập và bài tập về nhà của buổi học này sẽ được mở sau khi buổi học bắt đầu theo lịch đào tạo.
                        </p>
                        <div className="session-locked-details">
                          <div>
                            <Calendar size={16} /> <strong>Thời gian dự kiến:</strong> {currentSession.date} ({currentSession.time})
                          </div>
                          <div>
                            <Clock size={16} /> <strong>Trạng thái:</strong> <Badge tone="neutral">Chưa mở</Badge>
                          </div>
                        </div>
                      </ScrollReveal>
                    ) : currentSession ? (
                      <ScrollReveal as="section" className="session-detail-panel" variant="fade-up">
                        <div className="session-detail-header">
                          <h2 className="session-lesson-title">{currentSession.title}</h2>
                          <div className="session-lesson-meta">
                            <Badge tone={currentSession.status === 'completed' ? 'success' : currentSession.status === 'confirmed' ? 'info' : 'warning'}>
                              {currentSession.status === 'completed' ? 'Hoàn tất' : currentSession.status === 'confirmed' ? 'Đã xác nhận' : 'Đang học'}
                            </Badge>
                            <span className="session-time-meta">
                              <Calendar size={15} /> {currentSession.date} · {currentSession.time}
                            </span>
                          </div>
                        </div>

                        {/* Section 1: Học cái gì */}
                        <div className="session-block session-block--learned">
                          <div className="session-block-heading">
                            <TNMIcon name="notebook" size={32} animated />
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
                            <TNMIcon name="reading_materials" size={32} animated />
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
                        <div className="session-block session-block--homework">
                          <div className="session-block-heading">
                            <TNMIcon name="homework_assignment" size={32} animated />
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
                        </div>
                      </ScrollReveal>
                    ) : null}
                  </>
                )}
              </div>

              <aside className="learner-class-detail-sidebar">
                <ScrollReveal as="section" className="learner-class-panel" variant="fade-up">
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
                      <p>{apiMode ? liveApplications === null ? applicationsError || 'Đang tải hồ sơ ứng tuyển…' : `${applications.length} hồ sơ ứng tuyển trong trang từ máy chủ.` : `${applications.length} hồ sơ ứng tuyển trong demo.`}</p>
                      {apiMode && applications.length > 0 && (
                        <ul style={{ listStyle: 'none', padding: 0, margin: '8px 0 12px', display: 'grid', gap: 8 }}>
                          {applications.map(app => (
                            <li key={app.id} style={{ padding: '8px 10px', borderRadius: 8, background: '#f8fafc', border: '1px solid #e2e8f0' }}>
                              <strong>{app.tutorName || 'Gia sư'}</strong>
                              <div style={{ fontSize: '0.82rem', color: '#64748b' }}>
                                {app.tutorUniversity ? `${app.tutorUniversity} · ` : ''}{fee(app.feePerSessionMinor)} · {app.status}
                              </div>
                              {app.tutorId && (
                                <Link className="learner-class-text-link" to={`/tutors/${encodeURIComponent(app.tutorId)}?classPost=${encodeURIComponent(post.id)}`}>
                                  Xem hồ sơ gia sư <ArrowRight size={14} />
                                </Link>
                              )}
                            </li>
                          ))}
                        </ul>
                      )}
                      <Link to="/learner/my-classes" className="button button--primary button--md"><BookOpen size={17} /> Xem hồ sơ ứng tuyển</Link>
                    </>
                  )}
                  {apiMode && <ApiPagination meta={applicationsMeta} onPageChange={setApplicationsPage} label="Hồ sơ ứng tuyển" />}
                  {request && <Link className="learner-class-text-link" to={`/requests/${encodeURIComponent(request.id)}`}>Xem yêu cầu học <ArrowRight size={15} /></Link>}
                </ScrollReveal>

                <ScrollReveal as="section" className="learner-class-panel" variant="fade-up">
                  <h2>Thông tin lớp học</h2>
                  <dl className="learner-class-info">
                    <div><dt>Môn học</dt><dd>{post.subject}</dd></div>
                    <div><dt>Khối lớp</dt><dd>{post.grade || 'Chưa có'}</dd></div>
                    <div><dt>Học phí cố định</dt><dd>{post.budgetMode === 'fixed' ? fee(apiMode ? post.feePerSessionMinor : post.budgetAmount) : 'Tin cũ chưa có mức cố định'}</dd></div>
                    <div><dt>Lịch mong muốn</dt><dd>{post.scheduleDesc || 'Chưa có lịch'}</dd></div>
                    {post.trialLessonRequested && <div><dt>Học thử yêu cầu</dt><dd>{post.trialMinutes || 45} phút</dd></div>}
                  </dl>
                  {post.learningGoal && (
                    <>
                      <h3>Mục tiêu học tập</h3>
                      <p>{post.learningGoal}</p>
                    </>
                  )}
                </ScrollReveal>

                <ScrollReveal as="section" className="learner-post-sandbox" variant="fade-up">
                  <h2>Báo vắng &amp; Kháng cáo</h2>
                  <p>{apiMode ? 'Phản ánh vắng mặt hoặc kháng cáo điểm danh được xử lý qua hồ sơ từng buổi học hoặc trang Kháng cáo.' : 'Quản lý từng buổi học trong thời khóa biểu. Các thay đổi chỉ được mô phỏng trên dữ liệu demo.'}</p>
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    <Link className="button button--secondary button--md" to="/learner/schedule"><Calendar size={17} /> Quản lý lịch học</Link>
                    {apiMode && <Link className="button button--secondary button--md" to="/appeals">Kháng cáo <ArrowRight size={15} /></Link>}
                  </div>
                </ScrollReveal>
              </aside>
            </div>
          </>
        )}
      </main>
      <PublicFooter />
    </div>
  );
}
