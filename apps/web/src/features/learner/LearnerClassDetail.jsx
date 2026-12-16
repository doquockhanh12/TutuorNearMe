import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import {
  AlertCircle,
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
  LifeBuoy,
  Lock,
  MapPin,
  Send,
  Star,
  UploadCloud,
} from 'lucide-react';
import useDemoAuth from '../auth/DemoAuthContext.jsx';
import useDemoDomain from '../domain/DemoDomainContext.jsx';
import ApplicationListError from '../domain/ApplicationListError.jsx';
import { isApiMode } from '../../api/mode.js';
import { learnerPage, mapApplication } from '../../api/learner.js';
import * as demoDomain from '../domain/demoDomain.js';
import { validLocalFile, selectSessionReviews, learnerCompletionWindow } from '../domain/learning.js';

const resolveEffectiveLessonStatus = (lesson, now = new Date()) =>
  typeof demoDomain.resolveEffectiveLessonStatus === 'function'
    ? demoDomain.resolveEffectiveLessonStatus(lesson, now)
    : (lesson?.status || 'confirmed');
import {
  learnerApplicationLabel,
  resolveClassLifecycleMeta,
  sessionStatusMeta,
  formatCleanSessionTitle,
} from '../domain/statusMetadata.js';
import LessonHomework from '../domain/LessonHomework.jsx';
import LessonCompletionPanel from '../wallet/LessonCompletionPanel.jsx';
import ClassTerminationPanel from '../wallet/ClassTerminationPanel.jsx';
import LessonAbsenceNoticePanel from './LessonAbsenceNoticePanel.jsx';
import ClassRenewalPanel from '../classes/ClassRenewalPanel.jsx';
import LearnerHeader from './LearnerHeader.jsx';
import { PublicFooter } from '../public/PublicChrome.jsx';
import Avatar from '../../components/Avatar.jsx';
import ApiPagination from '../../components/ApiPagination.jsx';
import Badge from '../../components/Badge.jsx';
import ClassPostModerationBadge from './ClassPostModerationBadge.jsx';
import Button from '../../components/Button.jsx';
import { canonicalFallbackPdfDataUrl } from '../../data/canonicalDemoData.js';
import './learner.css';
import TNMIcon from '../../design-system/TNMIcon.jsx';
import { ScrollReveal } from '../../design-system/motion/MotionSystem.jsx';
import './learner-classes.css';

const fee = (amount) =>
  typeof amount === 'string' && /^\d+$/.test(amount)
    ? `${BigInt(amount).toLocaleString('vi-VN')} đ / buổi`
    : Number.isFinite(amount)
      ? `${amount.toLocaleString('vi-VN')} đ / buổi`
      : 'Chưa có học phí cố định';

const formatViDateTime = (iso) => {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  return d.toLocaleString('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
};

function SessionAbsenceBlock({
  session,
  absenceReason,
  setAbsenceReason,
  absenceError,
  onSubmitReport,
  onAcknowledge,
  autoOpen = false,
}) {
  const report = session?.rawLesson?.absenceReport;
  const [expanded, setExpanded] = useState(Boolean(report || autoOpen));
  const cardRef = useRef(null);
  const textareaRef = useRef(null);

  useEffect(() => {
    setExpanded(Boolean(session?.rawLesson?.absenceReport || autoOpen));
  }, [session?.id, session?.rawLesson?.absenceReport, autoOpen]);

  useEffect(() => {
    if (!autoOpen) return;
    cardRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
    if (!report) {
      textareaRef.current?.focus?.();
    }
  }, [autoOpen, session?.id, report]);

  return (
    <div className="session-absence-card" ref={cardRef}>
      <div className="session-absence-header">
        <div className="session-absence-heading">
          <AlertCircle size={18} aria-hidden="true" />
          <div>
            <h3>Báo vắng cho buổi này</h3>
            <p>Gửi thông báo báo vắng cho buổi học này, đồng bộ trực tiếp tới gia sư phụ trách lớp.</p>
          </div>
        </div>
        {!report && (
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => setExpanded((prev) => !prev)}
          >
            {expanded ? 'Thu gọn' : 'Báo vắng'}
          </Button>
        )}
      </div>

      {report ? (
        <div className="session-absence-status-box">
          <div className="session-absence-status-top">
            <Badge tone="warning">Báo vắng</Badge>
            <Badge tone={report.status === 'acknowledged' ? 'success' : 'neutral'}>
              {report.status === 'acknowledged' ? 'Đã xác nhận tiếp nhận' : 'Đang chờ phản hồi'}
            </Badge>
          </div>
          <dl className="session-absence-meta">
            <div>
              <dt>Người gửi</dt>
              <dd>{report.reportedByName || (report.reportedByRole === 'tutor' ? 'Gia sư' : 'Học viên')}</dd>
            </div>
            <div>
              <dt>Lý do</dt>
              <dd>{report.reason}</dd>
            </div>
            {report.createdAt && (
              <div>
                <dt>Thời gian gửi</dt>
                <dd>{formatViDateTime(report.createdAt)}</dd>
              </div>
            )}
          </dl>
          {report.reportedByRole === 'tutor' && report.status === 'pending' && (
            <div className="session-absence-ack">
              <Button type="button" size="sm" onClick={() => onAcknowledge(session.id)}>
                Xác nhận đã nhận thông báo
              </Button>
            </div>
          )}
        </div>
      ) : expanded ? (
        <form
          className="session-absence-form"
          onSubmit={(e) => {
            e.preventDefault();
            onSubmitReport(session.id);
          }}
        >
          <label className="session-field-label" htmlFor={`absence-reason-${session.id}`}>
            Lý do báo vắng (tối thiểu 5 ký tự)
            <textarea
              ref={textareaRef}
              id={`absence-reason-${session.id}`}
              rows={2}
              value={absenceReason}
              onChange={(e) => setAbsenceReason(e.target.value)}
              placeholder="Ví dụ: Em có lịch kiểm tra đột xuất tại trường vào tối thứ 5."
            />
          </label>

          {absenceError && (
            <p className="learner-class-error" role="alert">
              {absenceError}
            </p>
          )}

          <div className="session-absence-actions">
            <Button type="submit" size="sm" icon={Send}>
              Gửi báo vắng
            </Button>
          </div>
        </form>
      ) : null}
    </div>
  );
}

export default function LearnerClassDetail() {
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    if (isApiMode()) return undefined;
    const timer = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const { id } = useParams();
  const [searchParams] = useSearchParams();
  const requestedLessonId = (searchParams.get('lesson') || searchParams.get('session') || '').trim();
  const requestedAction = (searchParams.get('action') || '').trim();
  const requestedReason = (searchParams.get('reason') || '').trim();
  const { user } = useDemoAuth();
  const {
    classPosts = [],
    lessons = [],
    requests = [],
    proposals = [],
    profiles = [],
    fourWeekCourses = [],
    twoWayReviews = [],
    listMeta,
    setListQuery,
    cancelClass,
    editClass,
    submitAssignmentHomework,
    confirmSessionCompletion,
    confirmCourseCompletion,
    submitLearnerReview,
    reportSessionAbsence,
    acknowledgeSessionAbsence,
  } = useDemoDomain();
  const apiMode = isApiMode();

  const [notice, setNotice] = useState('');
  const [editTitle, setEditTitle] = useState('');
  const [editGoal, setEditGoal] = useState('');
  const [actionBusy, setActionBusy] = useState(false);
  const [activeSessionIndex, setActiveSessionIndex] = useState(1);
  const [selectedFiles, setSelectedFiles] = useState({});
  const [resubmitNotes, setResubmitNotes] = useState({});
  const [submissionNotice, setSubmissionNotice] = useState('');
  const [submissionError, setSubmissionError] = useState('');

  const [reviewRating, setReviewRating] = useState(5);
  const [reviewComment, setReviewComment] = useState('');
  const [reviewError, setReviewError] = useState('');

  const [absenceReason, setAbsenceReason] = useState('');
  const [absenceError, setAbsenceError] = useState('');
  const [detailReload, setDetailReload] = useState(0);

  const initializedPostRef = useRef(null);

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
    const directReq = requests.find((r) => r.id === id && (!user?.id || r.learnerId === user.id));
    if (directReq) {
      if (directReq.classPostId) {
        const linkedPost = classPosts.find(
          (p) => p.id === directReq.classPostId && (!user?.id || p.learnerId === user.id),
        );
        if (linkedPost) return linkedPost;
      }
      const hasOwnedLessons = lessons.some(
        (l) => l.requestId === directReq.id && (!user?.id || l.learnerId === user.id),
      );
      if (directReq.status === 'accepted' || directReq.completed || hasOwnedLessons) {
        return {
          id: directReq.id,
          isSyntheticRequestClass: true,
          learnerId: directReq.learnerId,
          requestId: directReq.id,
          tutorId: directReq.tutorId,
          subject: directReq.subject,
          grade: directReq.level || '',
          format: directReq.format === 'Trực tuyến' ? 'online' : 'offline',
          address: directReq.area || directReq.format || 'Tại nhà',
          scheduleDesc: directReq.schedule || '',
          learningGoal: directReq.goal || directReq.note || '',
          budgetMode: 'fixed',
          budgetAmount: directReq.sessionFee,
          status: directReq.completed ? 'closed' : 'matched',
          learnerConfirmedCompletedAt: directReq.learnerConfirmedCompletedAt || null,
        };
      }
    }
    return undefined;
  }, [classPosts, lessons, fourWeekCourses, requests, id, user?.id]);

  const isUnassignedOpen = post?.status === 'open';
  const isAwaitingDeposit = post?.status === 'awaiting_deposit';

  const request =
    post && !isUnassignedOpen && post.requestId
      ? requests.find((item) => item.id === post.requestId && (!user?.id || item.learnerId === user.id))
      : undefined;

  const matchedCourse = useMemo(
    () =>
      post && !isUnassignedOpen
        ? fourWeekCourses.find(
            (c) =>
              (!user?.id || c.learnerId === user.id) &&
              (c.classPostId === post.id || (request && c.requestId === request.id)),
          )
        : undefined,
    [fourWeekCourses, post, isUnassignedOpen, request, user?.id],
  );

  const linked = useMemo(() => {
    if (!post || isUnassignedOpen || isAwaitingDeposit) return [];
    return lessons
      .filter(
        (item) =>
          (!user?.id || item.learnerId === user.id) &&
          ((request && item.requestId === request.id) ||
            item.classPostId === post.id ||
            (matchedCourse && item.courseId === matchedCourse.id)),
      )
      .sort((a, b) => a.date.localeCompare(b.date) || a.start - b.start);
  }, [lessons, post, isUnassignedOpen, isAwaitingDeposit, request, matchedCourse, user?.id]);

  const [liveApplications, setLiveApplications] = useState(null);
  const [applicationsError, setApplicationsError] = useState('');
  const [applicationsPage, setApplicationsPage] = useState(1);
  const [applicationsMeta, setApplicationsMeta] = useState(null);
  const [applicationsReload, setApplicationsReload] = useState(0);

  useEffect(() => {
    setApplicationsPage(1);
    initializedPostRef.current = null;
    setActiveSessionIndex(1);
    setNotice('');
  }, [id]);

  useEffect(() => {
    if (post) {
      setEditTitle(post.title || '');
      setEditGoal(post.learningGoal || '');
    }
  }, [post?.id, post?.title, post?.learningGoal]);

  useEffect(() => {
    if (!apiMode || !post || post.isSyntheticRequestClass) return;
    let active = true;
    setLiveApplications(null);
    setApplicationsError('');
    setApplicationsMeta(null);
    const controller = new AbortController();
    learnerPage(`/classes/${post.id}/applications`, { page: applicationsPage, limit: 20 }, { signal: controller.signal })
      .then((result) => {
        if (active) {
          setLiveApplications(result.data.map(mapApplication));
          setApplicationsMeta(result.meta);
        }
      })
      .catch((error) => {
        if (active) setApplicationsError(error.message);
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, [apiMode, post?.id, post?.status, applicationsPage, applicationsReload]);

  const applications = apiMode ? liveApplications || [] : proposals.filter((item) => item.classPostId === post?.id);
  const selected = applications.find((item) => item.id === post?.selectedProposalId);
  const assignedTutorName = apiMode ? request?.tutorName || linked[0]?.tutorName : '';

  const tutor =
    !post || isUnassignedOpen || isAwaitingDeposit
      ? null
      : profiles.find(
          (item) =>
            item.id === request?.tutorId ||
            item.id === selected?.tutorId ||
            item.accountId === selected?.tutorId ||
            item.id === post?.tutorId ||
            item.accountId === post?.tutorId,
        ) || (assignedTutorName ? { name: assignedTutorName } : null);

  const sessionsList = useMemo(() => {
    if (!linked.length) return [];
    return linked.map((l, idx) => {
      const rawStatus = apiMode ? (l.status || 'confirmed') : resolveEffectiveLessonStatus(l, new Date(nowMs));
      const statusMeta = sessionStatusMeta(rawStatus);
      const isLocked = !apiMode && ['upcoming', 'scheduled', 'pending'].includes(rawStatus);
      const isCompleted = rawStatus === 'completed';
      const isActiveOrConfirmed = ['ongoing', 'in_progress', 'started', 'confirmed'].includes(rawStatus);
      const completionWindow = apiMode ? null : learnerCompletionWindow({lessons}, l);
      const canConfirmCompletion = !apiMode && (Boolean(l.learnerConfirmedCompletedAt || l.learnerConfirmed) ||
        (!isCompleted && rawStatus !== 'cancelled' && completionWindow &&
          nowMs >= completionWindow.opensAt && nowMs < completionWindow.deadline));
      const canReportAbsence = !apiMode && (isActiveOrConfirmed || isLocked);

      const mappedHomework = (
        l.homeworkList ||
        (l.submissions?.length
          ? [
              {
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
                  feedback: sub.feedback || '',
                })),
              },
            ]
          : [])
      ).map((hw) => ({
        ...hw,
        assignedMaterial: hw.assignedMaterial || hw.material || null,
        submissions: (hw.submissions || []).map((sub, sIdx) => ({
          ...sub,
          id: sub.id || `sub-${sIdx}`,
          attemptNumber: sub.attemptNumber || sIdx + 1,
          isResubmission: Boolean(sub.isResubmission || sIdx > 0),
          note: sub.note || '',
          score: sub.score ?? null,
          feedback: sub.feedback || '',
          gradedAt: sub.gradedAt || null,
          fileName: sub.fileName || sub.name || 'BaiLam.pdf',
          fileData: sub.fileData || sub.dataUrl || sub.data || canonicalFallbackPdfDataUrl,
          submittedAt: sub.submittedAt
            ? String(sub.submittedAt).includes('T')
              ? new Date(sub.submittedAt).toLocaleString('vi-VN')
              : sub.submittedAt
            : 'Đã nộp',
        })),
      }));

      return {
        id: l.id,
        index: idx + 1,
        title: formatCleanSessionTitle(l, idx + 1, linked.length),
        rawStatus,
        status: rawStatus,
        statusMeta,
        isLocked,
        isCompleted,
        canConfirmCompletion,
        canReportAbsence,
        rawLesson: l,
        date: l.date,
        time: `${String(Math.floor(l.start / 60)).padStart(2, '0')}:${String(l.start % 60).padStart(2, '0')} - ${String(Math.floor(l.end / 60)).padStart(2, '0')}:${String(l.end % 60).padStart(2, '0')}`,
        format: l.format,
        meetingUrl: l.meeting || null,
        progress: l.learningRecord?.progress || l.progress || (apiMode ? '' : 'Đang cập nhật tiến độ học tập.'),
        notes: l.learningRecord?.notes || l.notes || '',
        topics: [post?.subject || l.subject || 'Môn học'],
        materials: apiMode ? [] : l.materials?.filter(validLocalFile) || [],
        homeworkList: apiMode ? [] : mappedHomework,
      };
    });
  }, [apiMode, linked, lessons, nowMs, post, user]);

  useEffect(() => {
    if (!post?.id || sessionsList.length === 0) return;
    const initKey = `${post.id}|${requestedLessonId}|${requestedAction}|${requestedReason}`;
    if (initializedPostRef.current === initKey) return;
    initializedPostRef.current = initKey;
    if (requestedLessonId) {
      let matchedIdx = sessionsList.findIndex((s) => String(s.id) === requestedLessonId);
      if (matchedIdx < 0 && /^\d+$/.test(requestedLessonId)) {
        const oneBased = Number(requestedLessonId);
        if (oneBased >= 1 && oneBased <= sessionsList.length) {
          matchedIdx = oneBased - 1;
        }
      }
      if (matchedIdx >= 0) {
        setActiveSessionIndex(matchedIdx + 1);
        return;
      }
    }
    const ongoingIdx = sessionsList.findIndex((s) => ['ongoing', 'in_progress', 'started'].includes(s.rawStatus));
    if (ongoingIdx >= 0) {
      setActiveSessionIndex(ongoingIdx + 1);
      return;
    }
    const confirmedIdx = sessionsList.findIndex((s) => s.rawStatus === 'confirmed');
    if (confirmedIdx >= 0) {
      setActiveSessionIndex(confirmedIdx + 1);
      return;
    }
    const upcomingIdx = sessionsList.findIndex((s) => ['upcoming', 'scheduled', 'pending'].includes(s.rawStatus));
    if (upcomingIdx >= 0) {
      setActiveSessionIndex(upcomingIdx + 1);
      return;
    }
    setActiveSessionIndex(1);
  }, [post?.id, sessionsList, requestedLessonId, requestedAction, requestedReason]);

  const totalSessions = sessionsList.length;
  const activeTotalSessions = sessionsList.filter((s) => s.rawStatus !== 'cancelled').length;
  const completedCount = sessionsList.filter((s) => s.rawStatus === 'completed').length;
  const allSessionsCompleted = activeTotalSessions > 0 && completedCount === activeTotalSessions;
  const currentSession =
    totalSessions > 0 ? sessionsList[Math.min(Math.max(1, activeSessionIndex), totalSessions) - 1] || sessionsList[0] : null;
  const isRequestedAbsenceSession = Boolean(
    currentSession &&
      (requestedAction === 'absence' || requestedReason) &&
      (!requestedLessonId ||
        String(currentSession.id) === requestedLessonId ||
        String(currentSession.index) === requestedLessonId),
  );

  useEffect(() => {
    setReviewRating(5);
    setReviewComment('');
    setReviewError('');
    setAbsenceReason(isRequestedAbsenceSession && requestedReason ? requestedReason : '');
    setAbsenceError('');
  }, [currentSession?.id, isRequestedAbsenceSession, requestedReason]);

  const currentReviews = useMemo(() => {
    if (!currentSession?.id) return { learnerReview: null, tutorReview: null };
    return selectSessionReviews({ twoWayReviews }, currentSession.id);
  }, [twoWayReviews, currentSession?.id]);

  const handleFileSelect = (hwId, file) => {
    if (!file || apiMode) return;
    const fallbackDataUrl = canonicalFallbackPdfDataUrl;
    try {
      const reader = new FileReader();
      reader.onload = (e) => {
        setSelectedFiles((prev) => ({
          ...prev,
          [hwId]: {
            name: file.name,
            type: file.type || 'application/pdf',
            dataUrl: e.target?.result || fallbackDataUrl,
          },
        }));
      };
      reader.onerror = () => {
        setSelectedFiles((prev) => ({
          ...prev,
          [hwId]: { name: file.name, type: file.type || 'application/pdf', dataUrl: fallbackDataUrl },
        }));
      };
      reader.readAsDataURL(file);
    } catch {
      setSelectedFiles((prev) => ({
        ...prev,
        [hwId]: { name: file.name, type: file.type || 'application/pdf', dataUrl: fallbackDataUrl },
      }));
    }
  };

  const handleHomeworkSubmit = (sessionId, hwId, isResubmission = false) => {
    if (apiMode) return;
    setSubmissionError('');
    const file = selectedFiles[hwId];
    if (!file) {
      setSubmissionError('Vui lòng chọn tệp bài làm trước khi nộp.');
      return;
    }
    const note = isResubmission ? String(resubmitNotes[hwId] || '').trim() : '';
    const result = submitAssignmentHomework?.(sessionId, hwId, file, { note });
    if (result?.error) {
      setSubmissionError(result.error);
      return;
    }
    setSelectedFiles((prev) => ({ ...prev, [hwId]: null }));
    if (isResubmission) {
      setResubmitNotes((prev) => ({ ...prev, [hwId]: '' }));
    }
    setSubmissionNotice(isResubmission ? 'Đã nộp bài làm lại thành công.' : 'Đã nộp bài tập về nhà thành công.');
    setTimeout(() => setSubmissionNotice(''), 4000);
  };

  const handleConfirmSessionCompletion = (lessonId) => {
    if (apiMode || !confirmSessionCompletion) return;
    const result = confirmSessionCompletion(lessonId);
    if (result?.error) {
      setNotice(result.error);
      return;
    }
    setSubmissionNotice('Đã xác nhận hoàn thành buổi học.');
    setTimeout(() => setSubmissionNotice(''), 4000);
  };

  const handleConfirmCourseCompletion = (targetId) => {
    if (apiMode || !confirmCourseCompletion) return;
    const result = confirmCourseCompletion(targetId);
    if (result?.error) {
      setNotice(result.error);
      return;
    }
    setSubmissionNotice('Đã xác nhận hoàn thành toàn bộ lớp học.');
    setTimeout(() => setSubmissionNotice(''), 4000);
  };

  const handleReviewSubmit = (e, lessonId) => {
    e.preventDefault();
    if (apiMode || !submitLearnerReview) return;
    setReviewError('');
    const result = submitLearnerReview(lessonId, {
      rating: reviewRating,
      comment: reviewComment.trim(),
    });
    if (result?.error) {
      setReviewError(result.error);
      return;
    }
    setReviewComment('');
    setSubmissionNotice('Đã gửi đánh giá buổi học.');
    setTimeout(() => setSubmissionNotice(''), 4000);
  };

  const handleAbsenceSubmit = (lessonId) => {
    if (apiMode || !reportSessionAbsence) return;
    setAbsenceError('');
    const trimmed = absenceReason.trim();
    if (trimmed.length < 5) {
      setAbsenceError('Vui lòng nhập lý do báo vắng tối thiểu 5 ký tự.');
      return;
    }
    const result = reportSessionAbsence(lessonId, {
      kind: 'absence',
      reason: trimmed,
    });
    if (result?.error) {
      setAbsenceError(result.error);
      return;
    }
    setAbsenceReason('');
    setSubmissionNotice('Đã gửi thông báo báo vắng cho buổi học.');
    setTimeout(() => setSubmissionNotice(''), 4000);
  };

  const handleAcknowledgeAbsence = (lessonId) => {
    if (apiMode || !acknowledgeSessionAbsence) return;
    const result = acknowledgeSessionAbsence(lessonId);
    if (result?.error) {
      setNotice(result.error);
      return;
    }
    setSubmissionNotice('Đã xác nhận tiếp nhận thông báo từ gia sư.');
    setTimeout(() => setSubmissionNotice(''), 4000);
  };

  const lifecycleMeta = post
    ? post.moderationStatus === 'rejected'
      ? { label: 'Tin đã bị Admin ẩn', tone: 'danger', allCompleted: false }
      : post.status === 'expired'
        ? { label: 'Đã hết hạn', tone: 'danger', allCompleted: false }
        : resolveClassLifecycleMeta(post, request, linked)
    : null;
  const isCourseConfirmed = Boolean(
    post?.learnerConfirmedCompletedAt ||
      post?.learnerCompletedClass ||
      matchedCourse?.learnerConfirmedCompletedAt ||
      post?.status === 'closed',
  );

  const canEditPendingClass =
    apiMode &&
    post?.status === 'open' &&
    post?.moderationStatus === 'pending' &&
    liveApplications !== null &&
    !applications.length &&
    applicationsMeta?.page === 1 &&
    !applicationsMeta?.hasMore;
  const acceptedRequestId =
    apiMode &&
    !isUnassignedOpen &&
    !isAwaitingDeposit &&
    post?.requestId &&
    (request ? request.status === 'accepted' : ['matched', 'closed'].includes(post.status))
      ? post.requestId
      : null;
  const classSubject = post && (post.grade ? post.subject + ' – ' + post.grade : post.subject);
  const displayTitle = (apiMode && post?.title) || classSubject;

  return (
    <div className="public-page public-page--learner learner-flow learner-stitch learner-class-page">
      <LearnerHeader stitch />
      <main id="main-content" tabIndex={-1} className="learner-class-container">
        <Link className="learner-class-back" to="/learner/my-classes">
          <ArrowLeft size={16} /> Lớp học của tôi
        </Link>
        {!post ? (
          <section className="learner-class-panel learner-class-empty">
            <TNMIcon name="empty_classes" size={96} animated className="learner-empty-illustration" />
            <h1>Không tìm thấy lớp học</h1>
            <p>Lớp không tồn tại hoặc không thuộc tài khoản của bạn.</p>
            <Link to="/learner/my-classes" className="button button--primary button--md">
              Về lớp học của tôi
            </Link>
          </section>
        ) : (
          <>
            <ScrollReveal as="section" className="learner-class-detail-summary" variant="fade-up">
              <div className="learner-class-detail-identity">
                <TNMIcon
                  name={post.status === 'matched' || post.status === 'closed' ? 'class_matched' : 'my_classes'}
                  confirmed={Boolean(lifecycleMeta?.allCompleted || post.status === 'matched' || post.status === 'closed')}
                  size={124}
                  animated
                  className="learner-class-avatar-icon"
                />
                <Avatar
                  name={tutor?.name || post.subject}
                  initials={(tutor?.name || post.subject)
                    .split(' ')
                    .slice(-2)
                    .map((value) => value[0])
                    .join('')}
                  size="lg"
                />
                <div>
                  <div className="learner-class-inline-actions">
                    <Badge tone={lifecycleMeta.tone}>{lifecycleMeta.label}</Badge>
                    {apiMode && <ClassPostModerationBadge post={post} />}
                    <span className="learner-class-id">Mã lớp: {post.id}</span>
                  </div>
                  <h1>{displayTitle}</h1>
                  {classSubject !== displayTitle && <span className="learner-owned-meta">{classSubject}</span>}
                  <p>
                    {tutor
                      ? `${tutor.name}${tutor.university ? ` · ${tutor.university}` : ''}`
                      : isAwaitingDeposit && selected
                        ? `Ứng viên đã chọn: ${selected.tutorName || 'Gia sư'}`
                        : 'Chưa chốt gia sư'}
                  </p>
                  <span className="learner-owned-meta">
                    <MapPin size={15} />
                    {post.format === 'offline'
                      ? `Tại nhà · ${post.address || post.location || 'Theo địa chỉ lớp'}`
                      : 'Trực tuyến'}
                  </span>
                </div>
              </div>
              <div className="learner-class-inline-actions">
                <Link to="/learner/schedule" className="button button--secondary button--md">
                  <Calendar size={17} /> Xem lịch học
                </Link>
              </div>
            </ScrollReveal>

            {apiMode && post.requestId && (post.status === 'matched' || post.status === 'closed') && linked.length > 0 && (
              <ClassRenewalPanel key={post.requestId} requestId={post.requestId} role="learner" />
            )}
            {acceptedRequestId && (
              <ClassTerminationPanel
                key={`termination-${acceptedRequestId}`}
                requestId={acceptedRequestId}
                role="learner"
                onChanged={() => setDetailReload((v) => v + 1)}
              />
            )}

            {notice && (
              <p role="status" className="learner-class-notice">
                {notice}
              </p>
            )}
            {submissionNotice && (
              <p role="status" className="learner-class-notice is-success">
                {submissionNotice}
              </p>
            )}

            {apiMode && post.status === 'open' && (
              <section className="learner-class-panel">
                <h2>Quản lý tin đăng</h2>
                <div className="learner-class-inline-actions" style={{ marginBottom: 12 }}>
                  <Button
                    variant="secondary"
                    disabled={actionBusy}
                    onClick={async () => {
                      if (!window.confirm('Hủy tin đăng này? Lịch đã xác nhận không được thay đổi.')) return;
                      setActionBusy(true);
                      const result = await cancelClass(post.id);
                      setActionBusy(false);
                      setNotice(result?.error || 'Đã hủy tin đăng trên máy chủ.');
                    }}
                  >
                    Hủy tin trước xác nhận
                  </Button>
                </div>
                {canEditPendingClass && (
                  <form
                    onSubmit={async (event) => {
                      event.preventDefault();
                      setActionBusy(true);
                      const payload = {};
                      if (editTitle.trim().length >= 2) payload.title = editTitle.trim();
                      if (editGoal.trim().length >= 2) payload.learningGoal = editGoal.trim();
                      const result = await editClass(post.id, payload, post.editRevision);
                      setActionBusy(false);
                      const conflict = 'Tin lớp không còn ở trạng thái có thể sửa từ phiên bản này. Vui lòng tải lại để xem thay đổi.';
                      setNotice(result?.status === 409 ? conflict : result?.error || 'Đã lưu nội dung tin lớp.');
                    }}
                  >
                    <label>
                      Tiêu đề lớp
                      <input
                        minLength={2}
                        maxLength={180}
                        required
                        value={editTitle}
                        onChange={(event) => setEditTitle(event.target.value)}
                      />
                    </label>
                    <label>
                      Mục tiêu học tập mới
                      <textarea
                        minLength={2}
                        maxLength={5000}
                        required
                        value={editGoal}
                        onChange={(event) => setEditGoal(event.target.value)}
                      />
                    </label>
                    <Button type="submit" disabled={actionBusy}>
                      Lưu nội dung lớp
                    </Button>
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
                      {post.status === 'open'
                        ? 'Lớp đang chờ chọn gia sư'
                        : post.status === 'awaiting_deposit'
                          ? 'Đã chọn ứng viên · Chờ xác nhận giữ chỗ'
                          : post.status === 'cancelled'
                            ? 'Tin đăng lớp đã hủy'
                            : 'Chưa có buổi học được khởi tạo'}
                    </h2>
                    <p>
                      {post.status === 'open'
                        ? 'Danh sách buổi học thực tế sẽ được tạo sau khi bạn chọn gia sư từ danh sách ứng viên và hoàn tất giữ chỗ.'
                        : post.status === 'awaiting_deposit'
                          ? 'Lịch học sẽ xuất hiện ở đây sau khi việc giữ học phí và chốt lớp hoàn tất.'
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
                        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                          <TNMIcon name="lesson_in_progress" size={32} animated />
                          <h2>Tiến độ học tập khóa học</h2>
                        </div>
                        <span className="session-scrubber-badge">
                          <CheckCircle2 size={16} /> {completedCount} / {activeTotalSessions} buổi hoàn tất
                        </span>
                      </div>

                      <p className="session-scrubber-hint">
                        Kéo thanh trượt hoặc bấm chọn buổi học để xem lại chi tiết nội dung
                        {apiMode ? ' và trạng thái hoàn thành buổi học:' : ', bài giảng, bài tập và xác nhận buổi học:'}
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
                        {sessionsList.map((sess) => {
                          const isActive = sess.index === activeSessionIndex;
                          const isCompleted = sess.isCompleted;
                          return (
                            <button
                              key={sess.id}
                              type="button"
                              className={`session-milestone-node ${isActive ? 'is-active' : ''} ${
                                isCompleted ? 'is-completed' : sess.isLocked ? 'is-unopened' : 'is-unlocked'
                              }`}
                              onClick={() => setActiveSessionIndex(sess.index)}
                              aria-label={`Buổi ${sess.index}`}
                            >
                              <div className="session-milestone-icon">
                                {isCompleted ? (
                                  <TNMIcon name="completed_lesson" confirmed={true} size={22} animated />
                                ) : apiMode || !sess.isLocked ? (
                                  <span>{sess.index}</span>
                                ) : (
                                  <Lock size={14} />
                                )}
                              </div>
                              <span className="session-milestone-label">Buổi {sess.index}</span>
                              <span className="session-milestone-status">{sess.statusMeta.label}</span>
                            </button>
                          );
                        })}
                      </div>

                      <div className="session-scrubber-controls">
                        <button
                          type="button"
                          className="button button--secondary button--sm"
                          disabled={activeSessionIndex <= 1}
                          onClick={() => setActiveSessionIndex((p) => Math.max(1, p - 1))}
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
                          onClick={() => setActiveSessionIndex((p) => Math.min(totalSessions, p + 1))}
                        >
                          Buổi kế tiếp <ChevronRight size={16} />
                        </button>
                      </div>
                    </ScrollReveal>

                    {/* Xác nhận hoàn thành toàn khóa học */}
                    {!apiMode && allSessionsCompleted && (
                      <section className={`class-completion-banner ${isCourseConfirmed ? 'is-confirmed' : ''}`}>
                        <div className="class-completion-banner__body">
                          <CheckCircle2 size={22} aria-hidden="true" />
                          <div>
                            <h3>
                              {isCourseConfirmed
                                ? 'Lớp học đã hoàn tất · Học viên đã xác nhận'
                                : 'Tất cả buổi học của lớp đã hoàn tất'}
                            </h3>
                            <p>
                              {isCourseConfirmed
                                ? `Đã ghi nhận hoàn thành toàn bộ ${completedCount}/${activeTotalSessions} buổi học.`
                                : 'Xác nhận hoàn thành lớp học để chuyển trạng thái lớp sang Hoàn tất và đồng bộ với gia sư.'}
                            </p>
                          </div>
                        </div>
                        {!isCourseConfirmed && (
                          <Button type="button" onClick={() => handleConfirmCourseCompletion(post.id)}>
                            Xác nhận hoàn thành lớp học
                          </Button>
                        )}
                      </section>
                    )}

                    {/* 2. Chi tiết Buổi học được chọn */}
                    {apiMode && (listMeta?.lessons?.hasMore || listMeta?.lessons?.page > 1) && (
                      <ApiPagination resource="lessons" label="Danh sách buổi học" onPageChange={page => {
                        setActiveSessionIndex(1);
                        setListQuery('lessons', { page });
                      }} />
                    )}
                    {currentSession && apiMode ? (
                      <section className="session-detail-panel">
                        <div className="session-detail-header">
                          <h2 className="session-lesson-title">{currentSession.title}</h2>
                          <div className="session-lesson-meta">
                            <Badge tone={currentSession.statusMeta.tone}>{currentSession.statusMeta.label}</Badge>
                            <span className="session-time-meta">
                              <Calendar size={15} /> {currentSession.date} · {currentSession.time}
                            </span>
                          </div>
                        </div>
                        {currentSession.meetingUrl && (
                          <p className="learner-class-notice">
                            Phòng học do máy chủ cung cấp:{' '}
                            <a href={currentSession.meetingUrl} target="_blank" rel="noopener noreferrer">
                              {currentSession.meetingUrl}
                            </a>
                          </p>
                        )}
                        {isRequestedAbsenceSession && (
                          <div
                            className="learner-class-notice"
                            role="status"
                            style={{ display: 'flex', flexWrap: 'wrap', gap: '10px', alignItems: 'center', justifyContent: 'space-between' }}
                          >
                            <span>
                              <strong>Phản ánh sự cố buổi học:</strong>{' '}
                              {requestedReason || 'Đã chọn buổi học cần xử lý.'}
                            </span>
                            <Link
                              className="button button--secondary button--sm"
                              to={`/appeals?source=lesson_incident&targetType=lesson&targetId=${encodeURIComponent(currentSession.id)}&title=${encodeURIComponent(currentSession.title)}&reason=${encodeURIComponent(requestedReason || '')}`}
                            >
                              Gửi phản ánh tại Hỗ trợ &amp; Kháng cáo
                            </Link>
                          </div>
                        )}
                        <LessonCompletionPanel key={`completion-${currentSession.id}`} lessonId={currentSession.id} role="learner" enableRating />
                        <LessonAbsenceNoticePanel
                          key={`absence-${currentSession.id}`}
                          lessonId={currentSession.id}
                          role="learner"
                          startsAt={currentSession.rawLesson.startsAt}
                          endsAt={currentSession.rawLesson.endsAt}
                          lessonStatus={currentSession.rawStatus}
                          refreshKey={detailReload}
                          onChanged={() => setDetailReload((v) => v + 1)}
                        />
                        <LessonHomework key={`homework-${currentSession.id}`} lessonId={currentSession.id} role="learner" />
                      </section>
                    ) : currentSession?.isLocked ? (
                      <>
                        <ScrollReveal as="section" className="session-locked-card" variant="fade-up">
                          <div className="session-locked-icon">
                            <Lock size={36} />
                          </div>
                          <h2 className="session-locked-title">Buổi học này chưa mở</h2>
                          <p className="session-locked-notice">
                            Nội dung bài giảng, tài liệu và bài tập của buổi học này sẽ tự động mở khi buổi học bắt đầu theo lịch.
                          </p>
                          <div className="session-locked-details">
                            <div>
                              <Calendar size={16} /> <strong>Thời gian dự kiến:</strong> {currentSession.date} ({currentSession.time})
                            </div>
                            <div>
                              <Clock size={16} /> <strong>Trạng thái:</strong>{' '}
                              <Badge tone={currentSession.statusMeta.tone}>{currentSession.statusMeta.label}</Badge>
                            </div>
                          </div>
                        </ScrollReveal>

                        {currentSession.canReportAbsence && (
                          <section className="session-detail-panel">
                            <SessionAbsenceBlock
                              session={currentSession}
                              absenceReason={absenceReason}
                              setAbsenceReason={setAbsenceReason}
                              absenceError={absenceError}
                              onSubmitReport={handleAbsenceSubmit}
                              onAcknowledge={handleAcknowledgeAbsence}
                              autoOpen={isRequestedAbsenceSession}
                            />
                          </section>
                        )}
                      </>
                    ) : currentSession ? (
                      <ScrollReveal as="section" className="session-detail-panel" variant="fade-up">
                        <div className="session-detail-header">
                          <h2 className="session-lesson-title">{currentSession.title}</h2>
                          <div className="session-lesson-meta">
                            <Badge tone={currentSession.statusMeta.tone}>{currentSession.statusMeta.label}</Badge>
                            <span className="session-time-meta">
                              <Calendar size={15} /> {currentSession.date} · {currentSession.time}
                            </span>
                          </div>
                        </div>

                        {/* Section 1: Nội dung buổi học */}
                        <div className="session-block session-block--learned">
                          <div className="session-block-heading">
                            <TNMIcon name="notebook" size={32} animated />
                            <h3>Nội dung buổi học</h3>
                          </div>
                          <p className="session-block-sub">
                            Tóm tắt nội dung kiến thức và tiến độ học tập đã đạt được trong buổi học.
                          </p>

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
                              {currentSession.topics.map((topic) => (
                                <span key={topic} className="session-topic-pill">
                                  {topic}
                                </span>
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
                          <p className="session-block-sub">
                            Tài liệu, giáo trình và bài giảng do gia sư tải lên cho buổi học này.
                          </p>

                          {currentSession.materials?.length > 0 ? (
                            <div className="session-materials-grid">
                              {currentSession.materials.map((mat, mIdx) => (
                                <div key={mat.id || `${mat.name}-${mIdx}`} className="session-material-card">
                                  <div className="session-material-info">
                                    <div className="session-material-icon">
                                      <FileText size={22} />
                                    </div>
                                    <div>
                                      <strong>{mat.name}</strong>
                                      <p>{mat.description || 'Tài liệu bài giảng của buổi học'}</p>
                                      {mat.size && <small>{mat.size}</small>}
                                    </div>
                                  </div>
                                  <a
                                    download={mat.name}
                                    href={mat.dataUrl || mat.data}
                                    className="button button--secondary button--sm session-download-btn"
                                  >
                                    <Download size={15} /> Tải bài giảng
                                  </a>
                                </div>
                              ))}
                            </div>
                          ) : (
                            <p className="learner-class-empty-copy">
                              Chưa có bài giảng hoặc tài liệu cho buổi học này.
                            </p>
                          )}
                        </div>

                        {/* Section 3: Bài tập về nhà đã nộp */}
                        <div className="session-block session-block--homework">
                          <div className="session-block-heading">
                            <TNMIcon name="homework_assignment" size={32} animated />
                            <h3>Bài tập về nhà đã nộp</h3>
                          </div>
                          <p className="session-block-sub">
                            Danh sách bài tập được giao và tình trạng bài làm nộp về của học viên.
                          </p>

                          {currentSession.homeworkList?.length > 0 ? (
                            currentSession.homeworkList.map((hw) => {
                              const submissions = hw.submissions || [];
                              const latestSub = submissions[submissions.length - 1] || null;
                              const isLatestGraded =
                                Boolean(latestSub) && latestSub.score !== null && latestSub.score !== undefined;
                              const nextAttemptNumber = submissions.length + 1;
                              return (
                                <div key={hw.id} className="session-homework-card">
                                  <div className="session-homework-header">
                                    <h4>{hw.title}</h4>
                                    {submissions.length === 0 ? (
                                      <Badge tone="warning">Chưa nộp bài</Badge>
                                    ) : isLatestGraded ? (
                                      <Badge tone="success">Đã chấm · {latestSub.score}/10</Badge>
                                    ) : (
                                      <Badge tone="info">Đã nộp · Chờ chấm (Lần {submissions.length})</Badge>
                                    )}
                                  </div>

                                  {hw.description && <p className="session-homework-desc">{hw.description}</p>}

                                  <div className="session-homework-deadline">
                                    <Clock size={15} />
                                    <span>
                                      Hạn nộp: Từ ngày {hw.startDate || currentSession.date} đến ngày{' '}
                                      {hw.dueDate || 'Chưa ấn định'}
                                    </span>
                                  </div>

                                  {hw.assignedMaterial && (
                                    <div className="session-homework-assigned-file">
                                      <div style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
                                        <FileText size={16} />
                                        <span>
                                          Tệp đề bài: <strong>{hw.assignedMaterial.name}</strong>
                                        </span>
                                      </div>
                                      <a
                                        download={hw.assignedMaterial.name}
                                        href={hw.assignedMaterial.dataUrl || hw.assignedMaterial.data}
                                        className="session-text-action"
                                      >
                                        <Download size={14} /> Tải đề bài
                                      </a>
                                    </div>
                                  )}

                                  {submissions.length > 0 ? (
                                    <div className="session-submissions-stack">
                                      {submissions.map((submission, subIdx) => {
                                        const attemptNum = submission.attemptNumber || subIdx + 1;
                                        const isResubmission = Boolean(submission.isResubmission || subIdx > 0);
                                        const isSubGraded =
                                          submission.score !== null && submission.score !== undefined;
                                        return (
                                          <div
                                            key={submission.id || `${hw.id}-sub-${subIdx}`}
                                            className={`session-submission-view${
                                              isResubmission ? ' session-submission-view--resubmission' : ''
                                            }`}
                                          >
                                            <div className="session-submission-title-row">
                                              <div className="session-submission-title">
                                                <CheckCircle2 size={18} />
                                                <span>
                                                  {isResubmission
                                                    ? `Bài nộp lại · Lần ${attemptNum}`
                                                    : 'Bài nộp lần đầu (Lần 1)'}
                                                </span>
                                              </div>
                                              <span className="session-submission-attempt-badge">
                                                Lần {attemptNum}
                                              </span>
                                            </div>

                                            <div className="session-submission-file-row">
                                              <div style={{ display: 'flex', alignItems: 'center', gap: '12px', minWidth: 0 }}>
                                                <FileText
                                                  size={20}
                                                  style={{ color: isResubmission ? '#0369a1' : '#15803d', flexShrink: 0 }}
                                                />
                                                <div className="session-submission-file-meta">
                                                  <strong>{submission.fileName}</strong>
                                                  <span>Đã nộp: {submission.submittedAt}</span>
                                                </div>
                                              </div>
                                              <a
                                                download={submission.fileName}
                                                href={submission.fileData}
                                                title={`Tải xuống ${submission.fileName}`}
                                                className="button button--secondary button--sm"
                                              >
                                                <Download size={14} /> Tải xuống
                                              </a>
                                            </div>

                                            {submission.note && (
                                              <p className="session-submission-note">
                                                Ghi chú sửa bài của bạn: &ldquo;{submission.note}&rdquo;
                                              </p>
                                            )}

                                            {isSubGraded ? (
                                              <div className="session-grading-box">
                                                <div className="session-grading-score">
                                                  <Award size={18} />
                                                  <span>Điểm số:</span>
                                                  <strong>{submission.score}</strong>
                                                </div>
                                                {submission.feedback && (
                                                  <div className="session-grading-feedback">
                                                    <span>Nhận xét của gia sư:</span>
                                                    <p>&ldquo;{submission.feedback}&rdquo;</p>
                                                  </div>
                                                )}
                                              </div>
                                            ) : (
                                              <p className="session-grading-pending">
                                                <Clock size={15} /> Đang chờ gia sư chấm điểm bài làm này.
                                              </p>
                                            )}
                                          </div>
                                        );
                                      })}

                                      {isLatestGraded && (
                                        <div className="session-submit-box session-submit-box--resubmit">
                                          <strong>Nộp bài lại (Lần {nextAttemptNumber}):</strong>
                                          <p>
                                            Gia sư đã chấm bài lần trước. Bạn có thể tải lên phiên bản đã sửa và ghi chú ngắn để gia sư chấm lại.
                                          </p>
                                          <form
                                            onSubmit={(e) => {
                                              e.preventDefault();
                                              handleHomeworkSubmit(currentSession.id, hw.id, true);
                                            }}
                                            className="session-submit-form session-resubmit-form"
                                          >
                                            <label htmlFor={`hw-resubmit-file-${hw.id}`} className="session-file-label">
                                              <input
                                                id={`hw-resubmit-file-${hw.id}`}
                                                type="file"
                                                aria-label={`Chọn tệp nộp lại cho bài tập ${hw.title}`}
                                                className="session-file-input"
                                                onChange={(e) => handleFileSelect(hw.id, e.target.files?.[0])}
                                              />
                                            </label>
                                            <input
                                              id={`hw-resubmit-note-${hw.id}`}
                                              type="text"
                                              className="session-resubmit-note-input"
                                              aria-label={`Ghi chú nộp lại cho bài tập ${hw.title}`}
                                              placeholder="Ghi chú phần đã sửa (không bắt buộc)..."
                                              maxLength={300}
                                              value={resubmitNotes[hw.id] || ''}
                                              onChange={(e) =>
                                                setResubmitNotes((prev) => ({ ...prev, [hw.id]: e.target.value }))
                                              }
                                            />
                                            {submissionError && (
                                              <p className="session-inline-error" role="alert">
                                                {submissionError}
                                              </p>
                                            )}
                                            <Button
                                              type="submit"
                                              variant="primary"
                                              size="sm"
                                              icon={UploadCloud}
                                              disabled={!selectedFiles[hw.id]}
                                            >
                                              Nộp bài lại
                                            </Button>
                                          </form>
                                        </div>
                                      )}
                                    </div>
                                  ) : (
                                    <div className="session-submit-box">
                                      <strong>Nộp bài tập về nhà:</strong>
                                      <p>Tải lên tệp bài làm của bạn (ảnh hoặc tài liệu PDF).</p>
                                      <form
                                        onSubmit={(e) => {
                                          e.preventDefault();
                                          handleHomeworkSubmit(currentSession.id, hw.id, false);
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
                                        {submissionError && (
                                          <p className="session-inline-error" role="alert">
                                            {submissionError}
                                          </p>
                                        )}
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
                            <p className="learner-class-empty-copy">
                              Không có bài tập về nhà được giao cho buổi này.
                            </p>
                          )}
                        </div>

                        {/* Section 4: Xác nhận hoàn thành buổi học (Two-way) */}
                        {currentSession.canConfirmCompletion && (
                          <div className="session-block">
                            <div className="session-completion-card">
                              <div className="session-completion-header">
                                <div>
                                  <h3>Xác nhận hoàn thành buổi học</h3>
                                  <p>Xác nhận từ hai phía giúp chốt tiến độ lớp học và đồng bộ với gia sư.</p>
                                </div>
                              </div>
                              <div className="session-completion-statuses">
                                <div className="session-completion-party">
                                  <span>Gia sư</span>
                                  <Badge
                                    tone={
                                      Boolean(
                                        currentSession.rawLesson.tutorConfirmedCompletedAt ||
                                          currentSession.rawLesson.tutorCompleted,
                                      )
                                        ? 'success'
                                        : 'warning'
                                    }
                                  >
                                    {Boolean(
                                      currentSession.rawLesson.tutorConfirmedCompletedAt ||
                                        currentSession.rawLesson.tutorCompleted,
                                    )
                                      ? 'Đã xác nhận'
                                      : 'Chờ gia sư xác nhận'}
                                  </Badge>
                                </div>
                                <div className="session-completion-party">
                                  <span>Học viên</span>
                                  <Badge
                                    tone={
                                      currentSession.rawLesson.learnerConfirmedCompletedAt ||
                                      currentSession.rawLesson.learnerConfirmed
                                        ? 'success'
                                        : 'neutral'
                                    }
                                  >
                                    {currentSession.rawLesson.learnerConfirmedCompletedAt ||
                                    currentSession.rawLesson.learnerConfirmed
                                      ? 'Đã xác nhận'
                                      : 'Chưa xác nhận'}
                                  </Badge>
                                </div>
                              </div>
                              {!currentSession.rawLesson.learnerConfirmedCompletedAt &&
                              !currentSession.rawLesson.learnerConfirmed ? (
                                <div className="session-completion-actions">
                                  <Button
                                    type="button"
                                    onClick={() => handleConfirmSessionCompletion(currentSession.id)}
                                  >
                                    Xác nhận hoàn thành buổi học
                                  </Button>
                                </div>
                              ) : (
                                <p className="session-completion-done">
                                  <CheckCircle2 size={16} aria-hidden="true" />
                                  Học viên đã xác nhận hoàn thành buổi học này
                                  {currentSession.rawLesson.learnerConfirmedCompletedAt
                                    ? ` (${formatViDateTime(currentSession.rawLesson.learnerConfirmedCompletedAt)})`
                                    : ''}
                                </p>
                              )}
                            </div>
                          </div>
                        )}

                        {/* Section 5: Đánh giá buổi học (Two-way reviews) */}
                        {currentSession.isCompleted && (
                          <div className="session-block">
                            <div className="session-review-card">
                              <h3>Đánh giá buổi học</h3>
                              <p className="session-block-sub">
                                Đánh giá chất lượng giảng dạy của gia sư sau khi buổi học kết thúc.
                              </p>

                              {currentReviews.learnerReview ? (
                                <div className="session-review-item is-learner">
                                  <div className="session-review-item-head">
                                    <strong>Đánh giá của bạn</strong>
                                    <span className="session-review-stars" aria-label={`${currentReviews.learnerReview.rating} trên 5 sao`}>
                                      {[1, 2, 3, 4, 5].map((star) => (
                                        <Star
                                          key={star}
                                          size={15}
                                          fill={star <= (currentReviews.learnerReview.rating || 0) ? 'currentColor' : 'none'}
                                          aria-hidden="true"
                                        />
                                      ))}
                                      <span>{currentReviews.learnerReview.rating}/5 sao</span>
                                    </span>
                                  </div>
                                  <p>{currentReviews.learnerReview.comment || 'Không có nhận xét chi tiết.'}</p>
                                  {currentReviews.learnerReview.createdAt && (
                                    <small>{formatViDateTime(currentReviews.learnerReview.createdAt)}</small>
                                  )}
                                </div>
                              ) : (
                                <form
                                  className="session-review-form"
                                  onSubmit={(e) => handleReviewSubmit(e, currentSession.id)}
                                >
                                  <div className="session-star-row">
                                    <span className="session-star-row-label">Mức độ hài lòng:</span>
                                    <div className="session-star-buttons" role="group" aria-label="Chọn số sao đánh giá buổi học">
                                      {[1, 2, 3, 4, 5].map((star) => (
                                        <button
                                          key={star}
                                          type="button"
                                          className={`session-star-btn ${star <= reviewRating ? 'is-active' : ''}`}
                                          aria-label={`${star} sao`}
                                          aria-pressed={reviewRating === star}
                                          onClick={() => setReviewRating(star)}
                                        >
                                          <Star
                                            size={18}
                                            fill={star <= reviewRating ? 'currentColor' : 'none'}
                                            aria-hidden="true"
                                          />
                                        </button>
                                      ))}
                                    </div>
                                    <span className="session-star-summary">{reviewRating} / 5 sao</span>
                                  </div>

                                  <label className="session-field-label" htmlFor={`review-comment-${currentSession.id}`}>
                                    Nhận xét buổi học
                                    <textarea
                                      id={`review-comment-${currentSession.id}`}
                                      rows={3}
                                      value={reviewComment}
                                      onChange={(e) => setReviewComment(e.target.value)}
                                      placeholder="Chia sẻ trải nghiệm học tập, mức độ dễ hiểu và sự hỗ trợ của gia sư"
                                    />
                                  </label>

                                  {reviewError && (
                                    <p className="learner-class-error" role="alert">
                                      {reviewError}
                                    </p>
                                  )}

                                  <div>
                                    <Button type="submit" size="sm">
                                      Gửi đánh giá buổi học
                                    </Button>
                                  </div>
                                </form>
                              )}

                              {currentReviews.tutorReview && (
                                <div className="session-review-item is-tutor">
                                  <div className="session-review-item-head">
                                    <strong>Nhận xét từ gia sư</strong>
                                    <span className="session-review-stars">
                                      <Star size={15} fill="currentColor" aria-hidden="true" />
                                      <span>
                                        {currentReviews.tutorReview.rating ??
                                          currentReviews.tutorReview.studentAttitudeRating ??
                                          5}
                                        /5 sao
                                      </span>
                                    </span>
                                  </div>
                                  <p>{currentReviews.tutorReview.comment || 'Gia sư đã gửi nhận xét tích cực về buổi học.'}</p>
                                  {currentReviews.tutorReview.createdAt && (
                                    <small>{formatViDateTime(currentReviews.tutorReview.createdAt)}</small>
                                  )}
                                </div>
                              )}
                            </div>
                          </div>
                        )}

                        {/* Section 6: Báo vắng / Xin đổi lịch cho buổi này */}
                        {currentSession.canReportAbsence && (
                          <div className="session-block">
                            <SessionAbsenceBlock
                              session={currentSession}
                              absenceReason={absenceReason}
                              setAbsenceReason={setAbsenceReason}
                              absenceError={absenceError}
                              onSubmitReport={handleAbsenceSubmit}
                              onAcknowledge={handleAcknowledgeAbsence}
                              autoOpen={isRequestedAbsenceSession}
                            />
                          </div>
                        )}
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
                        <Avatar
                          name={tutor.name}
                          initials={tutor.name
                            .split(' ')
                            .slice(-2)
                            .map((value) => value[0])
                            .join('')}
                          size="md"
                        />
                        <div>
                          <h2>{tutor.name}</h2>
                          <p>Gia sư của lớp</p>
                        </div>
                      </div>
                      <p>{tutor.university || 'Chưa có thông tin học vấn'}</p>
                    </>
                  ) : (
                    <>
                      <h2>Ứng viên gia sư</h2>
                      {applicationsError ? (
                        <ApplicationListError
                          message={applicationsError}
                          retry={() => setApplicationsReload(current => current + 1)}
                        />
                      ) : (
                        <p>
                          {apiMode && liveApplications === null
                            ? 'Đang tải hồ sơ ứng tuyển…'
                            : `${applications.length} hồ sơ ứng tuyển${apiMode ? ' trong trang từ máy chủ' : ''}.`}
                        </p>
                      )}
                      {applications.length > 0 && (
                        <ul className="learner-candidate-mini-list">
                          {applications.map((app) => {
                            const appProfile = profiles.find(
                              (p) => p.id === app.tutorId || p.accountId === app.tutorId || p.id === app.tutorProfileId,
                            );
                            const profileId = apiMode ? app.tutorId : appProfile?.id || app.tutorProfileId || app.tutorId;
                            return (
                              <li key={app.id} className="learner-candidate-mini-item">
                                <strong>{app.tutorName || 'Gia sư'}</strong>
                                <span className="learner-candidate-mini-meta">
                                  {app.tutorUniversity ? `${app.tutorUniversity} · ` : ''}
                                  {fee(apiMode ? app.feePerSessionMinor : app.proposedFee)}
                                </span>
                                <span className="learner-candidate-mini-meta">{learnerApplicationLabel(app.status)}</span>
                                {profileId && (
                                  <Link
                                    className="learner-class-text-link"
                                    to={`/tutors/${encodeURIComponent(profileId)}?classPost=${encodeURIComponent(post.id)}`}
                                  >
                                    Xem hồ sơ gia sư <ArrowRight size={14} />
                                  </Link>
                                )}
                              </li>
                            );
                          })}
                        </ul>
                      )}
                      <Link to="/learner/my-classes" className="button button--primary button--md">
                        <BookOpen size={17} /> Xem &amp; chọn ứng viên
                      </Link>
                    </>
                  )}
                  {apiMode && (
                    <ApiPagination meta={applicationsMeta} onPageChange={setApplicationsPage} label="Hồ sơ ứng tuyển" />
                  )}
                  {request && (
                    <Link className="learner-class-text-link" to={`/requests/${encodeURIComponent(request.id)}`}>
                      Xem yêu cầu học <ArrowRight size={15} />
                    </Link>
                  )}
                </ScrollReveal>

                <ScrollReveal as="section" className="learner-class-panel" variant="fade-up">
                  <h2>Thông tin lớp học</h2>
                  <dl className="learner-class-info">
                    <div>
                      <dt>Môn học</dt>
                      <dd>{post.subject}</dd>
                    </div>
                    <div>
                      <dt>Khối lớp</dt>
                      <dd>{post.grade || 'Chưa có'}</dd>
                    </div>
                    <div>
                      <dt>Học phí cố định</dt>
                      <dd>{post.budgetMode === 'fixed' ? fee(apiMode ? post.feePerSessionMinor : post.budgetAmount) : 'Chưa có học phí cố định'}</dd>
                    </div>
                    <div>
                      <dt>Lịch mong muốn</dt>
                      <dd>{post.scheduleDesc || 'Chưa có lịch'}</dd>
                    </div>
                    {post.trialLessonRequested && (
                      <div>
                        <dt>Học thử yêu cầu</dt>
                        <dd>{post.trialMinutes || 45} phút</dd>
                      </div>
                    )}
                  </dl>
                  {post.learningGoal && (
                    <>
                      <h3>Mục tiêu học tập</h3>
                      <p>{post.learningGoal}</p>
                    </>
                  )}
                </ScrollReveal>

                <ScrollReveal as="section" className="learner-class-panel learner-support-card" variant="fade-up">
                  <div className="learner-support-card__head">
                    <LifeBuoy size={20} aria-hidden="true" />
                    <h2>Hỗ trợ &amp; Kháng cáo</h2>
                  </div>
                  <p>
                    Cần hỗ trợ xử lý sự cố lớp học, đối soát học phí hoặc gửi kháng cáo tới bộ phận quản trị?
                  </p>
                  <div className="learner-support-card__actions">
                    <Link className="button button--secondary button--md" to="/appeals">
                      Gửi kháng cáo / khiếu nại <ArrowRight size={15} />
                    </Link>
                    <Link className="button button--secondary button--md" to="/help">
                      Trung tâm trợ giúp
                    </Link>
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
