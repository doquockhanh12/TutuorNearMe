import { useState, useEffect, useMemo, useRef } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  BookOpen,
  CalendarDays,
  CalendarClock,
  CheckCircle2,
  Clock,
  FileText,
  MapPin,
  Users,
  Video,
  ShieldCheck,
  Navigation,
  LogOut,
  Share2,
  Camera,
  Download,
  Plus,
  Edit3,
  Trash2,
  Upload,
  Check,
  X,
  AlertTriangle,
  Star,
} from 'lucide-react';
import { TutorShell } from './TutorPages.jsx';
import useTutorWorkspace from './TutorWorkspaceState.jsx';
import { groupTutorLessons, isSpecificAddress } from './TutorClasses.jsx';
import { isApiMode } from '../../api/mode.js';
import { tutorMoney } from '../../api/tutor.js';
import { fetchLessonDetail } from '../../api/lessons.js';
import { financialHundredths } from '../../api/payments.js';
import ApiPagination from '../../components/ApiPagination.jsx';
import LessonHomework from '../domain/LessonHomework.jsx';
import LessonCompletionPanel from '../wallet/LessonCompletionPanel.jsx';
import ClassTerminationPanel from '../wallet/ClassTerminationPanel.jsx';
import LessonAbsenceNoticePanel from '../learner/LessonAbsenceNoticePanel.jsx';
import { formatFee } from '../../data/tutorClassSearch.js';
import { timeLabel, localDateKey } from '../../data/tutorSchedule.js';
import { canonicalShortFallbackPdfDataUrl } from '../../data/canonicalDemoData.js';
import { sessionStatusMeta, formatCleanSessionTitle } from '../domain/statusMetadata.js';
import { resolveEffectiveLessonStatus } from '../domain/demoDomain.js';
import { learnerCompletionWindow, selectSessionReviews } from '../domain/learning.js';
import SosHoldButton from './SosHoldButton.jsx';
import LessonDetailModal from './LessonDetailModal.jsx';
import ClassRenewalPanel from '../classes/ClassRenewalPanel.jsx';
import TNMIcon from '../../design-system/TNMIcon.jsx';
import {
  ScrollReveal,
  StaggerGroup,
  StaggerItem,
} from '../../design-system/motion/MotionSystem.jsx';
import './tutor-classes-stitch.css';

function getSessionStatusInfo(status) {
  const normalized = String(status || '').toLowerCase();
  const lookupKey = normalized === 'absent' ? 'no_show' : normalized;
  const meta = sessionStatusMeta(lookupKey);
  if (lookupKey === 'completed') {
    return { label: meta.label, badgeClass: 'is-completed', badgeModifier: 'tutor-classes__badge--purple' };
  }
  if (['ongoing', 'in_progress', 'started'].includes(lookupKey)) {
    return { label: meta.label, badgeClass: 'is-ongoing', badgeModifier: 'tutor-classes__badge--lime' };
  }
  if (lookupKey === 'confirmed') {
    return { label: meta.label, badgeClass: 'is-confirmed', badgeModifier: 'tutor-classes__badge--sky' };
  }
  if (lookupKey === 'cancelled') {
    return { label: meta.label, badgeClass: 'is-cancelled', badgeModifier: 'tutor-classes__badge--neutral' };
  }
  if (lookupKey === 'no_show') {
    return { label: meta.label, badgeClass: 'is-cancelled', badgeModifier: 'tutor-classes__badge--danger' };
  }
  if (lookupKey === 'pending') {
    return { label: meta.label, badgeClass: 'is-future', badgeModifier: 'tutor-classes__badge--sun' };
  }
  return { label: meta.label, badgeClass: 'is-future', badgeModifier: 'tutor-classes__badge--sun' };
}

function formatSessionHeading(lesson, index, total) {
  return formatCleanSessionTitle(lesson, index, total);
}

const dateLabel = (date) => {
  if (!date) return '';
  return new Date(`${date}T12:00:00`).toLocaleDateString('vi-VN', {
    weekday: 'long',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
};

function offsetDate(baseDateStr, days) {
  const d = new Date(`${baseDateStr}T12:00:00`);
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

const readFileAsDataUrl = (file) => {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = (e) => resolve(e.target.result);
    reader.onerror = () =>
      resolve(
        'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
      );
    reader.readAsDataURL(file);
  });
};

function MeetingUrlEditor({ lesson, save }) {
  const [editing, setEditing] = useState(false);
  const [url, setUrl] = useState(lesson.meetingUrl || '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  async function submit(event) {
    event.preventDefault();
    if (busy) return;
    const value = url.trim();
    try {
      const parsed = new URL(value);
      if (!/^https?:\/\//.test(value) || parsed.username || parsed.password || /[\s\\]/u.test(value)) throw new Error();
    } catch {
      setError('Vui lòng nhập liên kết phòng học hợp lệ bắt đầu bằng http:// hoặc https://.');
      return;
    }
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const result = await save(lesson.id, value);
      if (!result?.ok) {
        setError(result?.error || 'Chưa lưu được liên kết. Vui lòng thử lại.');
        return;
      }
      setEditing(false);
      setMessage('Đã lưu liên kết phòng học.');
    } catch {
      setError('Chưa lưu được liên kết. Vui lòng thử lại.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="tutor-meeting-editor">
      {!editing ? (
        <div className="tutor-meeting-editor__actions">
          <button
            type="button"
            className="tutor-stitch-btn tutor-stitch-btn--secondary"
            onClick={() => { setUrl(lesson.meetingUrl || ''); setError(''); setMessage(''); setEditing(true); }}
          >
            Cập nhật liên kết phòng học
          </button>
        </div>
      ) : (
        <form className="tutor-meeting-editor__form" onSubmit={submit}>
          <label className="tutor-meeting-editor__label">
            <span>Liên kết phòng học</span>
            <input
              type="url"
              className="tutor-stitch-input"
              value={url}
              onChange={event => setUrl(event.target.value)}
              required
              maxLength={2048}
              disabled={busy}
            />
          </label>
          <div className="tutor-meeting-editor__actions">
            <button type="submit" className="tutor-stitch-btn tutor-stitch-btn--primary" disabled={busy}>
              Lưu liên kết
            </button>
            <button
              type="button"
              className="tutor-stitch-btn tutor-stitch-btn--secondary"
              disabled={busy}
              onClick={() => { setEditing(false); setError(''); }}
            >
              Hủy
            </button>
          </div>
        </form>
      )}
      {error && <p role="alert" className="tutor-meeting-editor__feedback tutor-meeting-editor__feedback--error">{error}</p>}
      {message && <p role="status" className="tutor-meeting-editor__feedback tutor-meeting-editor__feedback--success">{message}</p>}
    </div>
  );
}

function noteFailure(result, fallback) {
  const message = result?.status === 409
    ? 'Ghi chú đã được cập nhật ở phiên khác. Nội dung đang soạn vẫn được giữ.'
    : result?.status === 403 ? 'Tài khoản hiện chưa có quyền truy cập ghi chú.' : fallback;
  return result?.requestId ? `${message} Mã yêu cầu: ${result.requestId}` : message;
}

export default function TutorClassDetail() {
  const { id } = useParams();
  const apiMode = isApiMode();
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    if (apiMode) return undefined;
    const timer = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [apiMode]);
  const {
    tutorId,
    lessons,
    classPosts = [],
    fourWeekCourses = [],
    twoWayReviews = [],
    loadLessonNotes,
    saveLessonNotes,
    saveLessonMeetingUrl,
    completeLesson,
    confirmSessionCompletion,
    reportSessionAbsence,
    acknowledgeSessionAbsence,
    submitTutorReview,
    saveLessonLearningRecord,
    addLessonHomework,
    gradeAssignmentHomework,
    checkInLessonProof,
    logSafety,
    triggerSOS,
    listMeta,
    setListQuery,
    user,
  } = useTutorWorkspace();

  const [relationship, setRelationship] = useState(null);
  const relationshipId = relationship?.routeId === id ? relationship.requestId : id;
  const group = useMemo(() => {
    return groupTutorLessons(lessons).find(
      (item) =>
        item.id === id ||
        item.lessons.some(
          (lesson) =>
            lesson.id === id ||
            lesson.requestId === relationshipId ||
            lesson.courseId === id ||
            lesson.classPostId === id,
        ),
    );
  }, [lessons, id, relationshipId]);

  const requestId = group?.lessons[0]?.requestId;
  useEffect(() => {
    if (!apiMode || !requestId || requestId === relationshipId) return;
    setRelationship({ routeId: id, requestId });
    setListQuery('lessons', { relationshipId: requestId });
  }, [apiMode, id, relationshipId, requestId, setListQuery]);

  const fallbackCourse = useMemo(() => {
    if (group || !Array.isArray(fourWeekCourses)) return null;
    return (
      fourWeekCourses.find(
        (course) =>
          (course.tutorId === tutorId || (user?.id && course.tutorAccountId === user.id)) &&
          (course.id === id ||
            course.classPostId === id ||
            course.requestId === id ||
            (Array.isArray(course.lessons) && course.lessons.some((l) => l.id === id))),
      ) || null
    );
  }, [group, fourWeekCourses, tutorId, user?.id, id]);

  const resolvedGroup = useMemo(() => {
    if (group) return group;
    if (!fallbackCourse) return null;
    const rawLessons = Array.isArray(fallbackCourse.lessons) ? fallbackCourse.lessons : [];
    const normalizedLessons = rawLessons.map((lesson, idx) => ({
      ...lesson,
      courseId: lesson.courseId || fallbackCourse.id,
      classPostId: lesson.classPostId || fallbackCourse.classPostId || null,
      requestId: lesson.requestId || fallbackCourse.requestId || null,
      subject: lesson.subject || fallbackCourse.subject,
      learner: lesson.learner || fallbackCourse.learnerName || 'Học viên',
      tutorId: lesson.tutorId || fallbackCourse.tutorId,
      format: lesson.format || fallbackCourse.format || 'Online',
      place:
        lesson.place ||
        fallbackCourse.place ||
        (fallbackCourse.format === 'Online' ? 'Phòng học trực tuyến' : 'Tại nhà học viên'),
      sessionIndex: lesson.sessionIndex || idx + 1,
      totalSessions: lesson.totalSessions || fallbackCourse.totalSessions || rawLessons.length,
    }));
    return {
      id: fallbackCourse.id,
      subject: fallbackCourse.subject,
      learner: fallbackCourse.learnerName || 'Học viên',
      format: fallbackCourse.format || 'Online',
      lessons: normalizedLessons,
    };
  }, [group, fallbackCourse]);

  const isCourseReadOnly = Boolean(
    fallbackCourse &&
      (fallbackCourse.courseStatus === 'completed' || fallbackCourse.lifecyclePhase === 'completed'),
  );

  const todayStr = useMemo(() => {
    return localDateKey(new Date());
  }, []);

  const customLessons = useMemo(
    () =>
      (resolvedGroup?.lessons || []).map((lesson) => ({
        ...lesson,
        status: resolveEffectiveLessonStatus(lesson, new Date(nowMs)),
      })),
    [resolvedGroup, nowMs],
  );

  const resolveDefaultLessonIndex = (list, routeId) => {
    if (!list.length) return 0;
    const exactIdx = list.findIndex((l) => l.id === routeId);
    if (exactIdx >= 0) return exactIdx;
    const activeIdx = list.findIndex((l) =>
      ['ongoing', 'in_progress', 'started', 'confirmed', 'upcoming'].includes(
        resolveEffectiveLessonStatus(l),
      ),
    );
    return activeIdx >= 0 ? activeIdx : 0;
  };

  const [selectedLessonIndex, setSelectedLessonIndex] = useState(() =>
    resolveDefaultLessonIndex(resolvedGroup?.lessons || [], id),
  );
  useEffect(() => {
    setSelectedLessonIndex(resolveDefaultLessonIndex(resolvedGroup?.lessons || [], id));
  }, [id, resolvedGroup?.id]);

  const [selectedLessonIdModal, setSelectedLessonIdModal] = useState(null);
  const [draftNotes, setDraftNotes] = useState('');
  const [apiNote, setApiNote] = useState('');
  const [apiNoteRevision, setApiNoteRevision] = useState(null);
  const [apiNoteLoading, setApiNoteLoading] = useState(false);
  const [apiNoteBusy, setApiNoteBusy] = useState(false);
  const apiNotesScope = useRef(null);

  // Two-way completion & inline review state
  const [completionBusy, setCompletionBusy] = useState(false);
  const [materialKind, setMaterialKind] = useState('main');
  const [tutorReviewRating, setTutorReviewRating] = useState(5);
  const [tutorReviewNote, setTutorReviewNote] = useState('');
  const [tutorReviewBusy, setTutorReviewBusy] = useState(false);

  // Per-session absence form state
  const [showAbsenceForm, setShowAbsenceForm] = useState(false);
  const [absenceReason, setAbsenceReason] = useState('');
  const [absenceBusy, setAbsenceBusy] = useState(false);

  // Editing lesson title state
  const [editTitle, setEditTitle] = useState('');
  const [editingTitleInline, setEditingTitleInline] = useState(false);

  // Status & error banners
  const [statusMessage, setStatusMessage] = useState('');
  const [errorMessage, setErrorMessage] = useState('');

  // Check-in modal state
  const [showCheckInModal, setShowCheckInModal] = useState(false);
  const [checkInPhotoFile, setCheckInPhotoFile] = useState(null);
  const [checkInPreview, setCheckInPreview] = useState(null);
  const [checkInBusy, setCheckInBusy] = useState(false);

    // Homework creation form state
  const [showHwForm, setShowHwForm] = useState(false);
  const [newHwTitle, setNewHwTitle] = useState('');
  const [newHwDescription, setNewHwDescription] = useState('');
  const [newHwStartDate, setNewHwStartDate] = useState(todayStr);
  const [newHwDueDate, setNewHwDueDate] = useState(offsetDate(todayStr, 3));
  const [newHwFile, setNewHwFile] = useState(null);

  // Homework edit state
  const [editingHwId, setEditingHwId] = useState(null);
  const [editHwTitle, setEditHwTitle] = useState('');
  const [editHwDescription, setEditHwDescription] = useState('');
  const [editHwStartDate, setEditHwStartDate] = useState('');
  const [editHwDueDate, setEditHwDueDate] = useState('');
  const [editHwFile, setEditHwFile] = useState(null);

  // Grading form state: map submissionId -> score / feedback
  const [gradingScores, setGradingScores] = useState({});
  const [gradingFeedbacks, setGradingFeedbacks] = useState({});

  // Safety shield notices
  const [safetyActionNotice, setSafetyActionNotice] = useState('');

  const safeLessonIndex = Math.min(Math.max(0, selectedLessonIndex), Math.max(0, customLessons.length - 1));
  const currentLesson = customLessons[safeLessonIndex] || customLessons[0] || null;
  const [projection, setProjection] = useState(null);
  const [detailReload, setDetailReload] = useState(0);
  useEffect(() => {
    const lessonId = currentLesson?.id;
    if (!apiMode || !lessonId) return;
    const controller = new AbortController();
    let active = true;
    setProjection(null);
    fetchLessonDetail(lessonId, controller.signal).then(result => {
      if (active) setProjection({ lessonId, accountId: user?.id, context: user?.context, value: result.ok ? result.data?.expectedTeachingIncomeHundredths : null });
    }).catch(() => { if (active) setProjection(null); });
    return () => { active = false; controller.abort(); };
  }, [apiMode, currentLesson?.id, user?.id, user?.context, detailReload]);
  const projectedIncome = projection?.lessonId === currentLesson?.id
    && projection?.accountId === user?.id && projection?.context === user?.context ? projection?.value : null;

  // Sync title input, draft notes and load server lesson notes when switching lessons
  useEffect(() => {
    if (!currentLesson) return;
    setEditTitle(currentLesson.title || currentLesson.topic || '');
    setDraftNotes(currentLesson.notes || '');
    setEditingTitleInline(false);
    setShowAbsenceForm(false);
    setAbsenceReason('');
    setTutorReviewRating(5);
    setTutorReviewNote('');
    setStatusMessage('');
    setErrorMessage('');
    if (!apiMode || !loadLessonNotes) return;
    const scope = {};
    apiNotesScope.current = scope;
    setApiNoteLoading(true);
    setApiNoteBusy(false);
    setApiNote('');
    setApiNoteRevision(null);
    const controller = new AbortController();
    loadLessonNotes(currentLesson.id, controller.signal).then((res) => {
      if (apiNotesScope.current !== scope) return;
      setApiNoteLoading(false);
      if (res?.ok && res.data) {
        setApiNote(res.data.privateNote || '');
        setApiNoteRevision(res.data.revision ?? null);
      } else {
        setErrorMessage(noteFailure(res, 'Không tải được ghi chú từ máy chủ.'));
      }
    }).catch((err) => {
      if (apiNotesScope.current === scope) {
        setApiNoteLoading(false);
        setErrorMessage(err?.message || 'Không tải được ghi chú từ máy chủ.');
      }
    });
    return () => { apiNotesScope.current = null; controller.abort(); };
  }, [apiMode, safeLessonIndex, currentLesson?.id]);

  const handleSaveApiNotes = async () => {
    const scope = apiNotesScope.current;
    if (!apiMode || !currentLesson || !saveLessonNotes || !scope) return;
    setApiNoteBusy(true);
    setErrorMessage('');
    setStatusMessage('');
    const result = await saveLessonNotes(currentLesson.id, apiNote, apiNoteRevision);
    if (apiNotesScope.current !== scope) return;
    setApiNoteBusy(false);
    if (!result?.ok) {
      setErrorMessage(noteFailure(result, 'Không lưu được ghi chú lên máy chủ.'));
      return;
    }
    if (result.data?.revision !== undefined) {
      setApiNoteRevision(result.data.revision);
    }
    setStatusMessage('Đã lưu ghi chú riêng lên máy chủ.');
  };

  // Keep notes draft synced if updated from LessonDetailModal or other view
  useEffect(() => {
    if (!currentLesson) return;
    setDraftNotes(currentLesson.notes || '');
  }, [currentLesson?.id, currentLesson?.notes]);

  if (!resolvedGroup || !currentLesson) {
    return (
      <TutorShell title="Chi tiết lớp học">
        <section className="tutor-classes__empty">
          <BookOpen size={32} />
          <h2>Không tìm thấy lớp học của bạn</h2>
          <p>Lớp không tồn tại hoặc không thuộc tài khoản gia sư hiện tại.</p>
          <Link to="/tutor/classes">Về danh sách lớp dạy</Link>
        </section>
      </TutorShell>
    );
  }

  const first = resolvedGroup.lessons[0] || currentLesson;
  const linkedPost = classPosts.find((p) => p.id === first.classPostId);
  const linkedCourse = fourWeekCourses.find((c) => c.id === first.courseId);
  const resolvedLevel = first.level || linkedPost?.grade || linkedCourse?.grade || first.subject;
  const doneCount = customLessons.filter(
    (l) => l.status === 'completed',
  ).length;
  const isOnline = /online|trực tuyến/i.test(
    currentLesson.format || currentLesson.place || '',
  );

  // Write lesson updates directly to DemoDomainContext (SSOT, zero private localStorage)
  const updateCurrentLesson = async (patch) => {
    if (!currentLesson || apiMode || isCourseReadOnly || !saveLessonLearningRecord) return;
    await saveLessonLearningRecord(currentLesson.id, patch);
  };

  const demoCompletionWindow = apiMode ? null : learnerCompletionWindow({lessons}, currentLesson);
  const canSubmitDemoCompletion = Boolean(demoCompletionWindow && nowMs >= demoCompletionWindow.opensAt && nowMs < demoCompletionWindow.deadline);
  const isFutureLesson = ['upcoming', 'scheduled', 'pending'].includes(
    currentLesson.status,
  );

  const isOngoingLesson = [
    'ongoing',
    'in_progress',
    'started',
    'confirmed',
  ].includes(currentLesson.status);

  const currentStatusInfo = getSessionStatusInfo(currentLesson.status);
  const currentHeading = formatSessionHeading(
    currentLesson,
    safeLessonIndex + 1,
    customLessons.length,
  );
  const resolvedSessionReviews = selectSessionReviews(
    { twoWayReviews, lessons },
    currentLesson.id,
  );

  // Handlers
  const handleSaveTitle = async () => {
    if (isCourseReadOnly) return;
    const trimmed = editTitle.trim();
    if (!trimmed) {
      setErrorMessage('Vui lòng nhập tiêu đề cho buổi học.');
      return;
    }
    await updateCurrentLesson({ title: trimmed, topic: trimmed });
    setEditingTitleInline(false);
    setStatusMessage('Đã lưu tiêu đề buổi học thành công.');
  };

  const handleUploadMaterial = async (e) => {
    if (isCourseReadOnly) return;
    const file = e.target.files?.[0];
    if (!file) return;
    const allowedTypes = [
      'image/png',
      'image/jpeg',
      'image/webp',
      'application/pdf',
      'text/plain',
    ];
    if (!allowedTypes.includes(file.type) || file.size <= 0 || file.size > 500 * 1024) {
      setErrorMessage('Chọn tệp PDF, TXT hoặc ảnh PNG/JPEG/WEBP không quá 500 KB.');
      e.target.value = '';
      return;
    }
    const rawDataUrl = await new Promise((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(file);
    });
    if (typeof rawDataUrl !== 'string' || !rawDataUrl.startsWith(`data:${file.type};base64,`)) {
      setErrorMessage('Không đọc được tệp. Vui lòng chọn lại tài liệu.');
      e.target.value = '';
      return;
    }
    const newMaterial = {
      name: file.name,
      type: file.type,
      dataUrl: rawDataUrl,
      size: file.size,
      kind: materialKind,
    };
    const updatedMaterials = [
      ...(currentLesson.materials || []),
      newMaterial,
    ];
    const result = await saveLessonLearningRecord(currentLesson.id, { materials: updatedMaterials });
    if (result?.error) { setErrorMessage(result.error); e.target.value = ''; return; }
    setStatusMessage(`Đã tải lên tài liệu học tập: "${file.name}"`);
    e.target.value = '';
  };

  const handleDeleteMaterial = async (matIndex) => {
    if (isCourseReadOnly) return;
    const updatedMaterials = (currentLesson.materials || []).filter(
      (_, i) => i !== matIndex,
    );
    await updateCurrentLesson({ materials: updatedMaterials });
    setStatusMessage('Đã xóa tài liệu khỏi buổi học.');
  };

  const handleCreateHomework = async (e) => {
    e.preventDefault();
    if (isCourseReadOnly) return;
    if (!newHwTitle.trim()) {
      setErrorMessage('Vui lòng nhập tiêu đề bài tập về nhà.');
      return;
    }
    const newHw = {
      id: `hw-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      title: newHwTitle.trim(),
      description: newHwDescription.trim(),
      startDate: newHwStartDate || todayStr,
      dueDate: newHwDueDate || offsetDate(todayStr, 3),
      material: newHwFile,
      submissions: [],
    };
    const updatedHwList = [...(currentLesson.homeworkList || []), newHw];
    await updateCurrentLesson({ homeworkList: updatedHwList });
    setNewHwTitle('');
    setNewHwDescription('');
    setNewHwFile(null);
    setShowHwForm(false);
    setStatusMessage(
      `Đã tạo bài tập mới: "${newHw.title}" (Hạn nộp: ${dateLabel(newHw.startDate)} đến ${dateLabel(newHw.dueDate)})`,
    );
  };


  const startEditHomework = (hw) => {
    if (isCourseReadOnly || hw.status !== 'draft') return;
    setEditingHwId(hw.id);
    setEditHwTitle(hw.title || '');
    setEditHwDescription(hw.description || '');
    setEditHwStartDate(hw.startDate || todayStr);
    setEditHwDueDate(hw.dueDate || offsetDate(todayStr, 3));
    setEditHwFile(hw.material || null);
  };

  const cancelEditHomework = () => {
    setEditingHwId(null);
    setEditHwFile(null);
  };

  const handleUpdateHomework = async (hwId) => {
    if (isCourseReadOnly) return;
    const targetHw = (currentLesson.homeworkList || []).find((hw) => hw.id === hwId);
    if (!targetHw || targetHw.status !== 'draft') return;
    if (!editHwTitle.trim()) {
      setErrorMessage('Vui lòng nhập tiêu đề bài tập.');
      return;
    }
    const updatedHwList = (currentLesson.homeworkList || []).map((hw) => {
      if (hw.id !== hwId) return hw;
      return {
        ...hw,
        title: editHwTitle.trim(),
        description: editHwDescription.trim(),
        startDate: editHwStartDate || hw.startDate,
        dueDate: editHwDueDate || hw.dueDate,
        material: editHwFile,
      };
    });
    await updateCurrentLesson({ homeworkList: updatedHwList });
    setEditingHwId(null);
    setStatusMessage(`Đã cập nhật bài tập "${editHwTitle.trim()}" thành công.`);
  };

  const handleTutorConfirmCompletion = async () => {
    if (isCourseReadOnly || apiMode) return;
    setCompletionBusy(true);
    setErrorMessage('');
    try {
      const res = confirmSessionCompletion
        ? await confirmSessionCompletion(currentLesson.id, { role: 'tutor' })
        : completeLesson
          ? await completeLesson(
              currentLesson.id,
              currentLesson.notes || 'Gia sư xác nhận hoàn tất buổi dạy',
            )
          : null;
      if (res && res.ok === false) {
        setErrorMessage(res.error || 'Không thể xác nhận hoàn tất buổi học.');
      } else {
        setStatusMessage('Đã ghi nhận xác nhận hoàn tất buổi dạy.');
      }
    } finally {
      setCompletionBusy(false);
    }
  };

  const handleSubmitTutorReview = async (e) => {
    e.preventDefault();
    if (isCourseReadOnly || apiMode || !submitTutorReview) return;
    setTutorReviewBusy(true);
    setErrorMessage('');
    try {
      const trimmedComment = tutorReviewNote.trim();
      const res = await submitTutorReview({
        lessonId: currentLesson.id,
        targetRole: 'learner',
        reviewerRole: 'tutor',
        rating: Number(tutorReviewRating),
        studentAttitudeRating: Number(tutorReviewRating),
        punctualityRating: Number(tutorReviewRating),
        comment: trimmedComment,
      });
      if (res && res.ok === false) {
        setErrorMessage(res.error || 'Không gửi được đánh giá học viên.');
      } else {
        setTutorReviewNote('');
        setStatusMessage('Đã gửi đánh giá học viên cho buổi học.');
      }
    } finally {
      setTutorReviewBusy(false);
    }
  };

  const handleSubmitAbsenceReport = async (e) => {
    e.preventDefault();
    if (isCourseReadOnly || apiMode || !reportSessionAbsence) return;
    if (!absenceReason.trim()) {
      setErrorMessage('Vui lòng nhập lý do báo vắng.');
      return;
    }
    setAbsenceBusy(true);
    setErrorMessage('');
    try {
      const res = await reportSessionAbsence(currentLesson.id, {
        kind: 'absence',
        reason: absenceReason.trim(),
        reportedByRole: 'tutor',
      });
      if (res && res.ok === false) {
        setErrorMessage(res.error || 'Không thể gửi thông báo báo vắng.');
      } else {
        setShowAbsenceForm(false);
        setAbsenceReason('');
        setStatusMessage('Đã gửi thông báo báo vắng cho buổi học.');
      }
    } finally {
      setAbsenceBusy(false);
    }
  };

  const handleAcknowledgeAbsence = async () => {
    if (isCourseReadOnly || apiMode || !acknowledgeSessionAbsence) return;
    setAbsenceBusy(true);
    setErrorMessage('');
    try {
      const res = await acknowledgeSessionAbsence(currentLesson.id);
      if (res && res.ok === false) {
        setErrorMessage(res.error || 'Không thể xác nhận tiếp nhận thông báo.');
      } else {
        setStatusMessage('Đã xác nhận tiếp nhận thông báo vắng từ học viên.');
      }
    } finally {
      setAbsenceBusy(false);
    }
  };

  const handleSaveGrade = async (hwId, submissionId) => {
    if (isCourseReadOnly) return;
    const scoreVal = gradingScores[submissionId];
    const feedbackVal = gradingFeedbacks[submissionId];
    const resolvedScore =
      scoreVal !== undefined && scoreVal !== '' ? Number(scoreVal) : 10;
    const resolvedFeedback =
      feedbackVal !== undefined
        ? String(feedbackVal).trim()
        : 'Đã hoàn thành tốt bài tập.';
    if (gradeAssignmentHomework) {
      await gradeAssignmentHomework(currentLesson.id, hwId, submissionId, {
        score: resolvedScore,
        feedback: resolvedFeedback,
      });
    } else {
      const updatedHwList = (currentLesson.homeworkList || []).map((hw) => {
        if (hw.id !== hwId) return hw;
        return {
          ...hw,
          submissions: (hw.submissions || []).map((sub) =>
            sub.id === submissionId
              ? {
                  ...sub,
                  score: resolvedScore,
                  feedback: resolvedFeedback,
                  gradedAt: new Date().toISOString(),
                }
              : sub,
          ),
        };
      });
      await updateCurrentLesson({ homeworkList: updatedHwList });
    }
    setStatusMessage('Đã lưu điểm và nhận xét cho bài làm của học viên thành công.');
  };

  // Check-in handlers
  const handleCheckInPhotoSelect = async (e) => {
    if (isCourseReadOnly) return;
    const file = e.target.files?.[0];
    if (!file) return;
    const dataUrl = await readFileAsDataUrl(file);
    setCheckInPhotoFile({
      name: file.name,
      type: file.type || 'image/png',
      dataUrl,
    });
    setCheckInPreview(dataUrl);
  };

  const handleConfirmCheckIn = async () => {
    if (isCourseReadOnly) return;
    const photo = checkInPhotoFile || {
      name: 'checkin-evidence.png',
      type: 'image/png',
      dataUrl:
        checkInPreview ||
        'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
    };
    setCheckInBusy(true);
    try {
      if (checkInLessonProof) {
        await checkInLessonProof(currentLesson.id, photo);
      }
    } catch {
      // ignore
    }
    if (logSafety) {
      try {
        logSafety({
          action: 'checkin',
          lessonId: currentLesson.id,
          tutorId: first.tutorId,
          location: currentLesson.place || 'Điểm dạy',
          note: 'Gia sư đã check-in an toàn kèm hình ảnh bằng chứng',
        });
      } catch {
        // ignore
      }
    }
    await updateCurrentLesson({
      checkInStatus: 'checkin',
      checkInPhoto: photo,
      checkInTime: new Date().toISOString(),
    });
    setShowCheckInModal(false);
    setCheckInPreview(null);
    setCheckInPhotoFile(null);
    setCheckInBusy(false);
    setStatusMessage('Xác nhận check-in an toàn có ảnh bằng chứng thành công.');
  };

  // Safety actions
  const handleDepart = () => {
    if (isCourseReadOnly) return;
    if (logSafety) {
      try {
        logSafety({
          action: 'departing',
          lessonId: currentLesson.id,
          tutorId: first.tutorId,
          note: 'Gia sư đã bắt đầu di chuyển đến điểm dạy',
        });
      } catch {
        // ignore
      }
    }
    setSafetyActionNotice('Đã bật chế độ di chuyển an toàn tới điểm dạy.');
  };

  const handleCheckout = () => {
    if (isCourseReadOnly) return;
    if (logSafety) {
      try {
        logSafety({
          action: 'checkout',
          lessonId: currentLesson.id,
          tutorId: first.tutorId,
          note: 'Gia sư đã check-out ra về an toàn sau buổi học',
        });
      } catch {
        // ignore
      }
    }
    setSafetyActionNotice('Đã ghi nhận Check-out ra về an toàn sau buổi dạy.');
  };

  const handleShare = async () => {
    try {
      await navigator.clipboard.writeText(
        `[TutorNearMe] Buổi dạy an toàn ${currentLesson.subject} - Ngày ${dateLabel(currentLesson.date)}. Mã buổi: ${currentLesson.id}`,
      );
      setSafetyActionNotice('Đã sao chép thông tin buổi dạy để chia sẻ cho người thân.');
    } catch {
      setSafetyActionNotice('Chưa sao chép được thông tin buổi dạy. Vui lòng kiểm tra quyền truy cập bộ nhớ tạm của trình duyệt.');
    }
  };

  const handleSos = () => {
    if (triggerSOS) {
      try {
        triggerSOS({
          lessonId: currentLesson.id,
          tutorId: first.tutorId,
          note: 'Báo động SOS khẩn cấp đã kích hoạt từ gia sư.',
        });
      } catch {
        // ignore
      }
    }
    setSafetyActionNotice('Đã ghi nhận tín hiệu SOS trên thiết bị. Không có SMS hoặc vị trí được gửi đi.');
  };

  return (
    <TutorShell
      title={`${first.subject}${first.level ? ` · ${first.level}` : ''}`}
      subtitle={`Lớp của ${first.learner || 'người học chưa có tên'} · Theo dõi nội dung, tài liệu, bài tập và khiên an toàn.`}
    >
      <div className="tutor-class-detail">
        <Link className="tutor-class-detail__back" to="/tutor/classes">
          ← Quản lý lớp dạy
        </Link>

        {apiMode && first.requestId && (
          <ClassRenewalPanel key={first.requestId} requestId={first.requestId} role="tutor" previousHome={!isOnline} />
        )}
        {apiMode && first.requestId && (
          <ClassTerminationPanel
            key={`termination-${first.requestId}`}
            requestId={first.requestId}
            role="tutor"
            onChanged={() => setDetailReload(v => v + 1)}
          />
        )}

        {isCourseReadOnly && (
          <div className="tutor-course-archive-banner" role="status">
            <BookOpen size={18} aria-hidden="true" />
            <div>
              <strong>Lớp học đã hoàn tất lộ trình</strong>
              <span>
                Bạn đang xem lại nhật ký, tài liệu và lịch sử buổi dạy ở chế độ chỉ đọc.
              </span>
            </div>
          </div>
        )}

        {/* Global Notices */}
        {statusMessage && (
          <div className="tutor-class-notice is-success" role="status">
            <CheckCircle2 size={18} />
            <span>{statusMessage}</span>
          </div>
        )}
        {errorMessage && (
          <div className="tutor-class-notice is-error" role="alert">
            <AlertTriangle size={18} />
            <span>{errorMessage}</span>
          </div>
        )}
        {safetyActionNotice && (
          <div className="tutor-class-notice is-safety" role="status">
            <ShieldCheck size={18} />
            <span>{safetyActionNotice}</span>
          </div>
        )}

        {/* Metrics Bar */}
        <StaggerGroup as="div" className="tutor-class-detail__metrics">
          <StaggerItem as="article">
            <span>Tiến độ khóa học</span>
            <strong>
              {doneCount}/{customLessons.length} buổi
            </strong>
            <progress
              aria-label="Tiến độ lớp học"
              value={doneCount}
              max={customLessons.length}
            />
          </StaggerItem>
          <StaggerItem as="article">
            <span>Hình thức học</span>
            <strong>{isOnline ? 'Trực tuyến' : 'Trực tiếp'}</strong>
            <small>{currentLesson.place || 'Chưa có địa điểm'}</small>
          </StaggerItem>
          <StaggerItem as="article">
            <span>Học phí buổi học</span>
            <strong>
              {apiMode
                ? tutorMoney(currentLesson.feePerSessionMinor ?? currentLesson.sessionFee)
                : Number.isFinite(currentLesson.sessionFee)
                  ? formatFee(currentLesson.sessionFee)
                  : 'Theo từng buổi'}
            </strong>
            <small>Học phí đã chốt trong thỏa thuận</small>
            {apiMode && <section aria-label="Thu nhập dự kiến của lớp" style={{ marginTop: 8 }}>
              <span>Thu nhập dự kiến của lớp</span>
              <strong>{financialHundredths(projectedIncome)}</strong>
              <small>Sau phí và nghĩa vụ, trước quyết toán</small>
            </section>}
          </StaggerItem>
          <StaggerItem as="article">
            <span>Buổi đang chọn</span>
            <strong>Buổi {safeLessonIndex + 1}</strong>
            <small>{currentStatusInfo.label}</small>
          </StaggerItem>
        </StaggerGroup>

        {/* Main Layout */}
        <div className="tutor-class-detail__layout">
          <div className="tutor-class-detail__content">
            {/* Thanh tiến độ kéo thả và mốc buổi học */}
            <ScrollReveal as="section" className="tutor-class-detail__panel tutor-lesson-timeline-panel">
              <div className="tutor-lesson-timeline__header">
                <div>
                  <span className="tutor-classes__eyebrow">
                    Tiến độ buổi học khóa học
                  </span>
                  <h2>{currentHeading}</h2>
                </div>
                <span
                  className={`tutor-lesson-timeline__badge ${currentStatusInfo.badgeClass}`}
                >
                  {currentStatusInfo.label}
                </span>
              </div>

              {/* Slider kéo thả */}
              <div className="tutor-lesson-slider-wrap">
                <input
                  type="range"
                  min="1"
                  max={Math.max(1, customLessons.length)}
                  value={safeLessonIndex + 1}
                  onChange={(e) =>
                    setSelectedLessonIndex(Number(e.target.value) - 1)
                  }
                  className="tutor-lesson-slider"
                  aria-label="Thanh tiến độ buổi học"
                />
              </div>

              {/* Dãy mốc buổi học trực quan */}
              <div className="tutor-lesson-milestones" role="tablist">
                {customLessons.map((lesson, idx) => {
                  const isSel = idx === safeLessonIndex;
                  const isComp = lesson.status === 'completed';
                  const mInfo = getSessionStatusInfo(lesson.status);
                  const milestoneToneClass =
                    mInfo.badgeClass === 'is-confirmed'
                      ? 'is-ongoing is-confirmed'
                      : mInfo.badgeClass;
                  return (
                    <button
                      key={lesson.id || idx}
                      type="button"
                      role="tab"
                      aria-selected={isSel}
                      className={`tutor-lesson-milestone ${isSel ? 'is-active' : ''} ${milestoneToneClass}`}
                      onClick={() => setSelectedLessonIndex(idx)}
                      aria-label={`Buổi ${idx + 1}`}
                    >
                      <span className="tutor-lesson-milestone-circle">
                        {isComp ? <Check size={16} /> : idx + 1}
                      </span>
                      <strong className="tutor-lesson-milestone-title">
                        Buổi {idx + 1}
                      </strong>
                      <span className="tutor-lesson-milestone-status">
                        {mInfo.label}
                      </span>
                    </button>
                  );
                })}
              </div>
            </ScrollReveal>

            {apiMode ? (
              <>
                <section className="tutor-class-detail__panel">
                  <div className="tutor-class-detail__section-title">
                    <span className="tutor-class-detail__icon">
                      <TNMIcon name="classroom_lesson" size={32} />
                    </span>
                    <div>
                      <span className="tutor-classes__eyebrow">Dữ liệu buổi học từ máy chủ</span>
                      <h2>{currentLesson.title || `Buổi ${safeLessonIndex + 1}: ${currentLesson.subject}`}</h2>
                      <p>
                        {dateLabel(currentLesson.date)} · {timeLabel(currentLesson.start)}–{timeLabel(currentLesson.end)} · {currentLesson.place || 'Chưa có địa điểm'}
                      </p>
                    </div>
                  </div>
                  {currentLesson.meetingUrl && (
                    <p className="tutor-class-detail__record">
                      <strong>Phòng học từ máy chủ:</strong>{' '}
                      <a href={currentLesson.meetingUrl} target="_blank" rel="noopener noreferrer">{currentLesson.meetingUrl}</a>
                    </p>
                  )}
                  {isOnline && ['confirmed', 'in_progress'].includes(resolvedGroup?.lessons?.[safeLessonIndex]?.status) && saveLessonMeetingUrl && (
                    <MeetingUrlEditor key={currentLesson.id} lesson={currentLesson} save={saveLessonMeetingUrl} />
                  )}
                  <LessonCompletionPanel key={`completion-${currentLesson.id}`} lessonId={currentLesson.id} role="tutor" />
                  <LessonAbsenceNoticePanel
                    key={`absence-${currentLesson.id}`}
                    lessonId={currentLesson.id}
                    role="tutor"
                    startsAt={currentLesson.startsAt || currentLesson.starts_at}
                    endsAt={currentLesson.endsAt || currentLesson.ends_at}
                    lessonStatus={resolvedGroup?.lessons?.[safeLessonIndex]?.status || currentLesson.status}
                    refreshKey={detailReload}
                    onChanged={() => setDetailReload(v => v + 1)}
                  />
                  <LessonHomework key={`homework-${currentLesson.id}`} lessonId={currentLesson.id} role="tutor" />
                  {(listMeta?.lessons?.hasMore || listMeta?.lessons?.page > 1) && (
                    <ApiPagination resource="lessons" label="Danh sách buổi học" onPageChange={page => {
                      setListQuery('lessons', { relationshipId: requestId, page });
                    }} />
                  )}
                </section>

                <section className="tutor-class-detail__panel">
                  <div className="tutor-class-detail__section-title">
                    <span className="tutor-class-detail__icon">
                      <TNMIcon name="homework_assignment" size={24} />
                    </span>
                    <div>
                      <h2>Ghi chú riêng của gia sư (máy chủ)</h2>
                      <p>Lưu ghi chú chuyên môn riêng tư cho buổi học này (bảo vệ xung đột theo revision).</p>
                    </div>
                  </div>
                  {apiNoteLoading ? (
                    <p role="status">Đang tải ghi chú buổi học…</p>
                  ) : (
                    <>
                      <textarea
                        rows={4}
                        className="tutor-notes-textarea"
                        value={apiNote}
                        disabled={apiNoteBusy}
                        onChange={(e) => setApiNote(e.target.value)}
                        placeholder="Ghi chú kế hoạch bài dạy, nội dung cần củng cố buổi sau..."
                      />
                      <div className="tutor-mt-12" style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap', alignItems: 'center' }}>
                        <button
                          type="button"
                          className="tutor-classes__primary"
                          disabled={apiNoteBusy || apiNoteRevision === null}
                          onClick={handleSaveApiNotes}
                        >
                          {apiNoteBusy ? 'Đang lưu…' : 'Lưu ghi chú riêng'}
                        </button>
                        {apiNoteRevision !== null && (
                          <small style={{ color: '#64748b' }}>Phiên bản ghi chú: #{apiNoteRevision}</small>
                        )}
                      </div>
                    </>
                  )}
                </section>
              </>
            ) : (
              <>
            {/* Buổi chưa mở: Tùy chỉnh tiêu đề & Thông báo cho gia sư */}
            {isFutureLesson ? (
              <ScrollReveal as="section" className="tutor-class-detail__panel tutor-future-lesson-banner">
                <div className="tutor-class-detail__section-title">
                  <span className="tutor-class-detail__icon is-amber">
                    <TNMIcon name="homework_assignment" size={32} animated />
                  </span>
                  <div>
                    <span className="tutor-classes__eyebrow">
                      BUỔI HỌC CHƯA MỞ · TÙY CHỈNH DÀNH RIÊNG CHO GIA SƯ
                    </span>
                    <h2>Tùy chỉnh & Chuẩn bị Buổi {safeLessonIndex + 1}</h2>
                    <p>
                      Học viên chưa xem trước được buổi này. Gia sư có thể đặt tiêu
                      đề, tải lên trước tài liệu học tập và chuẩn bị bài tập.
                    </p>
                  </div>
                </div>

                <div className="tutor-lesson-title-edit-box">
                  <label htmlFor="tutor-future-title-input">
                    <strong>Tên / Tiêu đề buổi học:</strong>
                  </label>
                  <div className="tutor-lesson-title-row">
                    <input
                      id="tutor-future-title-input"
                      type="text"
                      value={editTitle}
                      disabled={isCourseReadOnly}
                      onChange={(e) => setEditTitle(e.target.value)}
                      placeholder="Nhập tên tiêu đề cho buổi học..."
                    />
                    <button
                      type="button"
                      className="tutor-classes__primary"
                      disabled={isCourseReadOnly}
                      onClick={handleSaveTitle}
                    >
                      Lưu tiêu đề buổi học
                    </button>
                  </div>
                </div>
              </ScrollReveal>
            ) : (
              <ScrollReveal as="section" className="tutor-class-detail__panel tutor-active-lesson-panel">
                <div className="tutor-class-detail__section-title">
                  <span className="tutor-class-detail__icon">
                    <TNMIcon name="classroom_lesson" size={32} animated />
                  </span>
                  <div>
                    <span className="tutor-classes__eyebrow">
                      {currentStatusInfo.label}
                    </span>
                    <h2>{currentHeading}</h2>
                    <p>
                      {dateLabel(currentLesson.date)} ·{' '}
                      {timeLabel(currentLesson.start)}–{timeLabel(currentLesson.end)}{' '}
                      · {currentLesson.place || 'Tại nhà học viên'}
                    </p>
                  </div>
                </div>

                {!isCourseReadOnly && (
                  <div className="tutor-lesson-title-edit-toggle">
                    <button
                      type="button"
                      className="tutor-class-detail__link"
                      style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}
                      onClick={() => setEditingTitleInline(!editingTitleInline)}
                    >
                      {editingTitleInline ? (
                        <>
                          <X size={15} /> Đóng đổi tiêu đề
                        </>
                      ) : (
                        <>
                          <Edit3 size={15} /> Chỉnh sửa tên tiêu đề buổi học
                        </>
                      )}
                    </button>
                    {editingTitleInline && (
                      <div className="tutor-lesson-title-row tutor-mt-12">
                        <input
                          type="text"
                          value={editTitle}
                          onChange={(e) => setEditTitle(e.target.value)}
                          placeholder="Nhập tên tiêu đề buổi học..."
                        />
                        <button
                          type="button"
                          className="tutor-classes__primary"
                          onClick={handleSaveTitle}
                        >
                          Lưu tiêu đề
                        </button>
                      </div>
                    )}
                  </div>
                )}

                {currentLesson.progress && (
                  <div className="tutor-class-detail__record tutor-mt-12">
                    <strong>Nội dung đã dạy:</strong> {currentLesson.progress}
                  </div>
                )}
              </ScrollReveal>
            )}

            {/* KHIÊN AN TOÀN GIA SƯ (TUTOR SAFETY SHIELD) */}
            <ScrollReveal as="section" className="tutor-class-detail__panel tutor-safety-shield">
              <div className="tutor-safety-shield__header">
                <div className="tutor-safety-shield__title">
                  <TNMIcon name="trusted_support" size={36} animated />
                  <div>
                    <h2>Khiên An Toàn Gia Sư</h2>
                    <p>Chế độ dùng thử không hỗ trợ xác minh điểm danh, lưu minh chứng trên máy chủ hoặc xử lý học phí.</p>
                  </div>
                </div>
                {currentLesson.checkInStatus === 'checkin' && (
                  <div className="tutor-safety-badge-checked">
                    <CheckCircle2 size={18} />
                    <span>Đã check-in an toàn</span>
                  </div>
                )}
              </div>

              {/* 5 Nút Khiên An Toàn */}
              <div className="tutor-safety-shield__actions">
                <button
                  type="button"
                  className="tutor-safety-btn"
                  disabled={isCourseReadOnly}
                  onClick={handleDepart}
                >
                  <Navigation size={17} />
                  <span>Bắt đầu di chuyển</span>
                </button>

                <button
                  type="button"
                  className={`tutor-safety-btn ${!isFutureLesson && !isCourseReadOnly ? 'is-primary' : ''}`}
                  disabled={isFutureLesson || isCourseReadOnly}
                  onClick={() => setShowCheckInModal(true)}
                  title={
                    isFutureLesson
                      ? 'Chỉ những buổi học đang diễn ra mới được check-in; không được check-in ở buổi học chưa mở hoặc chưa tới ngày.'
                      : 'Bấm để chụp hoặc tải ảnh bằng chứng check-in'
                  }
                >
                  <Camera size={17} />
                  <span>Check-in an toàn</span>
                </button>

                <button
                  type="button"
                  className="tutor-safety-btn"
                  disabled={isCourseReadOnly}
                  onClick={handleCheckout}
                >
                  <LogOut size={17} />
                  <span>Check-out ra về</span>
                </button>

                <button
                  type="button"
                  className="tutor-safety-btn"
                  onClick={handleShare}
                >
                  <Share2 size={17} />
                  <span>Chia sẻ buổi dạy</span>
                </button>

                <SosHoldButton onActivate={handleSos} />
              </div>

              {/* Ghi chú ràng buộc an toàn tuyệt đối khi ở buổi chưa mở */}
              {isFutureLesson && (
                <p className="tutor-safety-shield__warning">
                  <AlertTriangle size={15} /> Chỉ những buổi học đang diễn ra mới
                  được check-in; không được check-in ở buổi học chưa mở hoặc chưa
                  tới ngày.
                </p>
              )}

              {/* Hiển thị ảnh bằng chứng khi đã check-in */}
              {currentLesson.checkInStatus === 'checkin' &&
                currentLesson.checkInPhoto && (
                  <div className="tutor-safety-proof-display">
                    <img
                      src={currentLesson.checkInPhoto.dataUrl}
                      alt="Ảnh bằng chứng check-in an toàn"
                      className="tutor-safety-proof-thumb"
                    />
                    <div>
                      <strong>Đã ghi nhận ảnh bằng chứng check-in an toàn</strong>
                      <small>
                        Thời gian: {currentLesson.checkInTime ? new Date(currentLesson.checkInTime).toLocaleTimeString('vi-VN') : 'Vừa xong'}
                      </small>
                    </div>
                  </div>
                )}
            </ScrollReveal>

            {/* XÁC NHẬN HOÀN TẤT HAI CHIỀU & ĐÁNH GIÁ BUỔI HỌC */}
            {!isFutureLesson && currentLesson.status !== 'cancelled' && (() => {
              const hasTwoWayTimestamps = Boolean(
                currentLesson.tutorCompleted ||
                  currentLesson.tutorConfirmed ||
                  currentLesson.tutorConfirmedCompletedAt ||
                  currentLesson.learnerConfirmed ||
                  currentLesson.learnerConfirmedCompletedAt,
              );
              const tutorConfirmed = hasTwoWayTimestamps
                ? Boolean(
                    currentLesson.tutorCompleted ||
                      currentLesson.tutorConfirmed ||
                      currentLesson.tutorConfirmedCompletedAt ||
                      currentLesson.completionConfirmedByTutor,
                  )
                : currentLesson.status === 'completed';
              const learnerConfirmed = hasTwoWayTimestamps
                ? Boolean(
                    currentLesson.learnerConfirmed ||
                      currentLesson.learnerConfirmedCompletedAt ||
                      currentLesson.completionConfirmedByLearner,
                  )
                : currentLesson.status === 'completed';
              const learnerRev = resolvedSessionReviews.learnerReview;
              const tutorRev = resolvedSessionReviews.tutorReview;
              return (
                <ScrollReveal as="section" className="tutor-class-detail__panel" aria-label="Xác nhận hoàn tất và đánh giá buổi học">
                  <div className="tutor-class-detail__section-title">
                    <span className="tutor-class-detail__icon">
                      <CheckCircle2 size={24} />
                    </span>
                    <div>
                      <h2>Xác nhận hoàn tất &amp; Đánh giá buổi học</h2>
                      <p>
                        Đối chiếu xác nhận hai chiều giữa gia sư và học viên, đồng thời theo dõi đánh giá cho từng buổi dạy.
                      </p>
                    </div>
                  </div>

                  <div className="tutor-two-way-status-grid">
                    <div className={`tutor-two-way-status-pill ${tutorConfirmed ? 'is-confirmed' : ''}`}>
                      <span>Gia sư xác nhận</span>
                      <strong>{tutorConfirmed ? 'Đã xác nhận' : 'Chưa xác nhận'}</strong>
                    </div>
                    <div className={`tutor-two-way-status-pill ${learnerConfirmed ? 'is-confirmed' : ''}`}>
                      <span>Học viên xác nhận</span>
                      <strong>{learnerConfirmed ? 'Đã xác nhận' : 'Chờ xác nhận'}</strong>
                    </div>
                  </div>

                  {!tutorConfirmed && !isCourseReadOnly && !['absent', 'no_show'].includes(currentLesson.status) && (apiMode || canSubmitDemoCompletion) && (
                    <div className="tutor-completion-action-row">
                      <button
                        type="button"
                        className="tutor-classes__primary"
                        disabled={completionBusy}
                        onClick={handleTutorConfirmCompletion}
                      >
                        {completionBusy ? 'Đang xác nhận...' : 'Xác nhận đã hoàn tất buổi dạy'}
                      </button>
                    </div>
                  )}

                  <div className="tutor-reviews-stack">
                    {learnerRev && (() => {
                      const learnerComment = String(learnerRev.comment || learnerRev.note || '').trim();
                      return (
                        <article className="tutor-review-card tutor-review-card--learner">
                          <div className="tutor-review-card__head">
                            <strong>Đánh giá từ học viên</strong>
                            <span className="tutor-classes__badge tutor-classes__badge--purple">
                              {learnerRev.rating || 5}/5 sao
                            </span>
                          </div>
                          <p>
                            {learnerComment || 'Học viên chỉ chấm sao, chưa để lại nhận xét chi tiết.'}
                          </p>
                        </article>
                      );
                    })()}

                    {tutorRev ? (() => {
                      const tutorComment = String(tutorRev.comment || tutorRev.note || '').trim();
                      return (
                        <article className="tutor-review-card">
                          <div className="tutor-review-card__head">
                            <strong>Đánh giá của bạn dành cho học viên</strong>
                            <span className="tutor-classes__badge tutor-classes__badge--sky">
                              {tutorRev.rating || 5}/5 sao
                            </span>
                          </div>
                          <p>
                            {tutorComment || 'Không có nhận xét thêm.'}
                          </p>
                        </article>
                      );
                    })() : !isCourseReadOnly && (currentLesson.status === 'completed' || tutorConfirmed) ? (
                      <form className="tutor-review-form" onSubmit={handleSubmitTutorReview}>
                        <h3>Đánh giá học viên sau buổi học</h3>
                        <div className="tutor-star-picker" role="group" aria-label="Chọn số sao đánh giá học viên">
                          {[1, 2, 3, 4, 5].map((star) => (
                            <button
                              key={star}
                              type="button"
                              className={`tutor-star-btn ${star <= tutorReviewRating ? 'is-active' : ''}`}
                              onClick={() => setTutorReviewRating(star)}
                              aria-label={`Chọn ${star} sao`}
                            >
                              <Star size={14} /> {star} sao
                            </button>
                          ))}
                        </div>
                        <label>
                          Nhận xét buổi học (không bắt buộc)
                          <textarea
                            rows={3}
                            value={tutorReviewNote}
                            onChange={(e) => setTutorReviewNote(e.target.value)}
                            placeholder="Nhận xét về thái độ học tập, mức độ tiếp thu của học viên..."
                          />
                        </label>
                        <div className="tutor-inline-actions">
                          <button
                            type="submit"
                            className="tutor-classes__primary"
                            disabled={tutorReviewBusy}
                          >
                            {tutorReviewBusy ? 'Đang gửi...' : 'Gửi đánh giá học viên'}
                          </button>
                        </div>
                      </form>
                    ) : !isCourseReadOnly ? (
                      <p className="tutor-class-detail__hint">
                        Sau khi xác nhận hoàn tất buổi dạy, bạn có thể gửi đánh giá cho học viên.
                      </p>
                    ) : null}
                  </div>
                </ScrollReveal>
              );
            })()}

            {/* BÁO VẮNG BUỔI HỌC */}
            {(['confirmed', 'ongoing', 'in_progress', 'started', 'upcoming', 'scheduled', 'absent', 'no_show'].includes(
              currentLesson.status,
            ) ||
              Boolean(currentLesson.absenceReport)) && (
              <ScrollReveal as="section" className="tutor-class-detail__panel" aria-label="Báo vắng buổi học">
                <div className="tutor-class-detail__section-title">
                  <span className="tutor-class-detail__icon is-amber">
                    <CalendarClock size={24} />
                  </span>
                  <div className="tutor-homework-header-split">
                    <div>
                      <h2>Báo vắng buổi học</h2>
                      <p>
                        Gửi thông báo báo vắng trực tiếp cho riêng buổi học này.
                      </p>
                    </div>
                    {!currentLesson.absenceReport &&
                      !isCourseReadOnly &&
                      !['completed', 'cancelled', 'absent', 'no_show'].includes(currentLesson.status) && (
                        <button
                          type="button"
                          className="tutor-classes__secondary"
                          onClick={() => setShowAbsenceForm(!showAbsenceForm)}
                        >
                          {showAbsenceForm ? 'Đóng biểu mẫu' : 'Báo vắng'}
                        </button>
                      )}
                  </div>
                </div>

                {currentLesson.absenceReport ? (
                  <div
                    className={`tutor-absence-status-card ${
                      currentLesson.absenceReport.status === 'acknowledged' ? 'is-acknowledged' : ''
                    }`}
                  >
                    <div className="tutor-absence-status-head">
                      <strong>
                        Báo vắng ·{' '}
                        {currentLesson.absenceReport.reportedByRole === 'learner'
                          ? 'Học viên gửi'
                          : 'Gia sư đã gửi'}
                      </strong>
                      <span
                        className={`tutor-classes__badge ${
                          currentLesson.absenceReport.status === 'acknowledged'
                            ? 'tutor-classes__badge--lime'
                            : 'tutor-classes__badge--sun'
                        }`}
                      >
                        {currentLesson.absenceReport.status === 'acknowledged'
                          ? 'Đã xác nhận tiếp nhận'
                          : 'Đang chờ phản hồi'}
                      </span>
                    </div>
                    <div className="tutor-absence-meta-list">
                      <p>{currentLesson.absenceReport.reason}</p>
                    </div>
                    {currentLesson.absenceReport.reportedByRole === 'learner' &&
                      currentLesson.absenceReport.status === 'pending' &&
                      acknowledgeSessionAbsence &&
                      !isCourseReadOnly && (
                        <div className="tutor-inline-actions">
                          <button
                            type="button"
                            className="tutor-classes__primary"
                            disabled={absenceBusy}
                            onClick={handleAcknowledgeAbsence}
                          >
                            {absenceBusy ? 'Đang xác nhận...' : 'Xác nhận đã tiếp nhận'}
                          </button>
                        </div>
                      )}
                  </div>
                ) : (
                  showAbsenceForm &&
                  !isCourseReadOnly && (
                    <form className="tutor-absence-form" onSubmit={handleSubmitAbsenceReport}>
                      <label>
                        Lý do báo vắng
                        <textarea
                          rows={3}
                          value={absenceReason}
                          onChange={(e) => setAbsenceReason(e.target.value)}
                          placeholder="Nêu rõ lý do báo vắng để học viên nắm lịch kịp thời..."
                        />
                      </label>

                      <div className="tutor-inline-actions">
                        <button
                          type="submit"
                          className="tutor-classes__primary"
                          disabled={absenceBusy}
                        >
                          {absenceBusy ? 'Đang gửi...' : 'Gửi báo vắng'}
                        </button>
                      </div>
                    </form>
                  )
                )}
              </ScrollReveal>
            )}

            {/* KHO TÀI LIỆU HỌC TẬP (MATERIALS) */}
            <ScrollReveal as="section" className="tutor-class-detail__panel tutor-materials-panel">
              <div className="tutor-class-detail__section-title">
                <span className="tutor-class-detail__icon">
                  <TNMIcon name="lesson_evidence" size={32} animated />
                </span>
                <div>
                  <h2>Tài liệu học tập &amp; Bài giảng buổi học</h2>
                  <p>
                    {isFutureLesson
                      ? 'Gia sư có thể tải lên trước tài liệu học tập, bài giảng cho buổi này.'
                      : 'Kho tài liệu bài giảng và tham khảo đã cung cấp cho học viên.'}
                  </p>
                </div>
              </div>

              {/* Form upload tài liệu */}
              {!isCourseReadOnly && (
                <div className="tutor-upload-material-box">
                  <label htmlFor="tutor-material-kind">Loại tài liệu</label>
                  <select id="tutor-material-kind" value={materialKind} onChange={(event) => setMaterialKind(event.target.value)}>
                    <option value="main">Tài liệu chính</option>
                    <option value="supplement">Tài liệu bổ sung</option>
                  </select>
                  <label
                    htmlFor="tutor-material-upload-input"
                    className="tutor-upload-btn"
                  >
                    <Upload size={18} />
                    <span>Tải lên tài liệu học tập mới</span>
                  </label>
                  <input
                    id="tutor-material-upload-input"
                    type="file"
                    onChange={handleUploadMaterial}
                    className="tutor-sr-only"
                  />
                  <span className="tutor-upload-hint">
                    Hỗ trợ PDF, TXT, PNG, JPEG, WEBP (tối đa 500 KB)
                  </span>
                </div>
              )}

              {/* Danh sách tài liệu */}
              <div className="tutor-materials-list">
                {(currentLesson.materials || []).map((file, mIdx) => (
                  <article
                    key={`${file.name}-${mIdx}`}
                    className="tutor-material-item"
                  >
                    <FileText size={22} className="tutor-material-item__icon" />
                    <div className="tutor-material-item__info">
                      <strong>{file.name}</strong>
                      <small>
                        {file.size ? `${Math.round(file.size / 1024)} KB` : 'Tài liệu bài giảng'}
                      </small>
                    </div>
                    <div className="tutor-material-item__actions">
                      {file.dataUrl && (
                        <a
                          href={file.dataUrl}
                          download={file.name}
                          className="tutor-btn-download"
                        >
                          <Download size={14} /> Tải về
                        </a>
                      )}
                      {!isCourseReadOnly && (
                        <button
                          type="button"
                          onClick={() => handleDeleteMaterial(mIdx)}
                          className="tutor-btn-delete"
                          aria-label={`Xóa tài liệu ${file.name}`}
                        >
                          <Trash2 size={16} />
                        </button>
                      )}
                    </div>
                  </article>
                ))}

                {(!currentLesson.materials ||
                  currentLesson.materials.length === 0) && (
                  <p className="tutor-class-detail__hint">
                    Chưa có tài liệu nào trong buổi học này.{' '}
                    {isFutureLesson &&
                      'Bạn có thể tải trước tài liệu để chuẩn bị cho buổi học.'}
                  </p>
                )}
              </div>
            </ScrollReveal>

            {/* QUẢN LÝ BÀI TẬP VỀ NHÀ & CHẤM ĐIỂM (HOMEWORK & GRADING) */}
            <ScrollReveal as="section" className="tutor-class-detail__panel tutor-homework-panel">
              <div className="tutor-class-detail__section-title">
                <span className="tutor-class-detail__icon is-amber">
                  <TNMIcon name="homework_assignment" size={32} animated />
                </span>
                <div className="tutor-homework-header-split">
                  <div>
                    <h2>Quản lý &amp; Chấm bài tập về nhà</h2>
                    <p>
                      Tạo nhiều bài tập với lịch hẹn deadline riêng và chấm điểm
                      cho từng bài nộp của học viên.
                    </p>
                  </div>
                  {!isCourseReadOnly && (
                    <button
                      type="button"
                      className="tutor-classes__primary tutor-btn-add-hw"
                      onClick={() => setShowHwForm(!showHwForm)}
                    >
                      <Plus size={16} /> {showHwForm ? 'Đóng form' : 'Tạo bài tập mới'}
                    </button>
                  )}
                </div>
              </div>

              {/* Form tạo bài tập mới */}
              {showHwForm && (
                <form
                  onSubmit={handleCreateHomework}
                  className="tutor-homework-form"
                >
                  <h3>Giao bài tập về nhà mới</h3>
                  <label>
                    Tiêu đề bài tập *
                    <input
                      type="text"
                      required
                      placeholder="Ví dụ: Bài tập phương trình hàm số nâng cao"
                      value={newHwTitle}
                      onChange={(e) => setNewHwTitle(e.target.value)}
                    />
                  </label>

                  {/* Phần up bài tập của gia sư */}
                  <div className="tutor-hw-upload-box">
                    <span className="tutor-hw-upload-label">
                      Tệp bài tập của gia sư (Đính kèm file đề bài)
                    </span>
                    <input
                      type="file"
                      id="tutor-new-hw-file"
                      aria-label="Tải lên tệp bài tập của gia sư"
                      style={{ display: 'none' }}
                      onChange={async (e) => {
                        const file = e.target.files?.[0];
                        if (!file) return;
                        const dataUrl = await readFileAsDataUrl(file);
                        setNewHwFile({
                          name: file.name,
                          size: file.size,
                          type: file.type,
                          dataUrl,
                        });
                      }}
                    />
                    {newHwFile ? (
                      <div className="tutor-hw-file-preview-card">
                        <FileText size={22} color="var(--brand-primary, #FF6B5B)" />
                        <div className="tutor-hw-file-details">
                          <strong>{newHwFile.name}</strong>
                          <small>
                            {newHwFile.size
                              ? `${(newHwFile.size / 1024).toFixed(1)} KB`
                              : 'Tệp bài tập đính kèm'}
                          </small>
                        </div>
                        <div className="tutor-hw-file-btn-group">
                          {newHwFile.dataUrl && (
                            <a
                              href={newHwFile.dataUrl}
                              download={newHwFile.name}
                              className="tutor-btn-preview-file"
                              title="Tải / Xem lại file bài tập vừa chọn"
                            >
                              <Download size={14} /> Xem lại tệp
                            </a>
                          )}
                          <label
                            htmlFor="tutor-new-hw-file"
                            className="tutor-btn-change-file"
                            title="Chọn file khác"
                          >
                            Đổi tệp
                          </label>
                          <button
                            type="button"
                            className="tutor-btn-remove-file"
                            onClick={() => setNewHwFile(null)}
                            title="Xóa tệp"
                          >
                            <X size={14} />
                          </button>
                        </div>
                      </div>
                    ) : (
                      <label
                        htmlFor="tutor-new-hw-file"
                        className="tutor-hw-dropzone"
                      >
                        <Upload size={22} color="var(--brand-primary, #FF6B5B)" />
                        <div>
                          <strong>Bấm vào đây để tải lên tệp bài tập</strong>
                          <p>Gia sư có thể thêm file bài tập (PDF, Word, Ảnh đề bài, Text...)</p>
                        </div>
                      </label>
                    )}
                  </div>

                  {/* Lịch hẹn deadline từ ngày mấy đến ngày mấy */}
                  <div className="tutor-hw-deadline-grid">
                    <label>
                      Từ ngày (Bắt đầu giao)
                      <input
                        type="date"
                        value={newHwStartDate}
                        onChange={(e) => setNewHwStartDate(e.target.value)}
                        aria-label="Ngày bắt đầu giao bài"
                      />
                    </label>
                    <label>
                      Đến ngày (Hạn chót deadline)
                      <input
                        type="date"
                        value={newHwDueDate}
                        onChange={(e) => setNewHwDueDate(e.target.value)}
                        aria-label="Hạn chót nộp bài"
                      />
                    </label>
                  </div>

                  <label>
                    Hướng dẫn & Mô tả bài tập
                    <textarea
                      rows={2}
                      placeholder="Nội dung yêu cầu, số lượng câu hỏi, gợi ý làm bài..."
                      value={newHwDescription}
                      onChange={(e) => setNewHwDescription(e.target.value)}
                      aria-label="Hướng dẫn & Mô tả bài tập"
                    />
                  </label>

                  <div className="tutor-homework-form-actions">
                    <button type="submit" className="tutor-classes__primary">
                      Xác nhận giao bài tập
                    </button>
                    <button
                      type="button"
                      className="tutor-classes__secondary"
                      onClick={() => setShowHwForm(false)}
                    >
                      Hủy bỏ
                    </button>
                  </div>
                </form>
              )}

              {/* Danh sách bài tập đã giao */}
              <div className="tutor-homework-list">
                {(currentLesson.homeworkList || []).map((hw, hwIdx) => {
                  const isDraft = hw.status === 'draft';
                  const isEditing = isDraft && editingHwId === hw.id;

                  if (isEditing) {
                    return (
                      <article key={hw.id || hwIdx} className="tutor-homework-card is-editing">
                        <form
                          onSubmit={(e) => {
                            e.preventDefault();
                            handleUpdateHomework(hw.id);
                          }}
                          className="tutor-homework-edit-form"
                        >
                          <div className="tutor-hw-edit-header">
                            <h4>Chỉnh sửa bài tập đã giao</h4>
                            <button
                              type="button"
                              className="tutor-classes__secondary tutor-btn-close-edit"
                              onClick={cancelEditHomework}
                            >
                              <X size={14} /> Đóng
                            </button>
                          </div>

                          <label>
                            Tiêu đề bài tập *
                            <input
                              type="text"
                              required
                              value={editHwTitle}
                              onChange={(e) => setEditHwTitle(e.target.value)}
                              aria-label="Tiêu đề bài tập cần chỉnh sửa"
                            />
                          </label>

                          {/* Phần tệp bài tập chỉnh sửa */}
                          <div className="tutor-hw-upload-box">
                            <span className="tutor-hw-upload-label">
                              Tệp bài tập của gia sư
                            </span>
                            <input
                              type="file"
                              id={`tutor-edit-hw-file-${hw.id}`}
                              aria-label="Chọn tệp bài tập mới để thay thế"
                              style={{ display: 'none' }}
                              onChange={async (e) => {
                                const file = e.target.files?.[0];
                                if (!file) return;
                                const dataUrl = await readFileAsDataUrl(file);
                                setEditHwFile({
                                  name: file.name,
                                  size: file.size,
                                  type: file.type,
                                  dataUrl,
                                });
                              }}
                            />
                            {editHwFile ? (
                              <div className="tutor-hw-file-preview-card">
                                <FileText size={20} color="var(--brand-primary, #FF6B5B)" />
                                <div className="tutor-hw-file-details">
                                  <strong>{editHwFile.name}</strong>
                                  <small>
                                    {editHwFile.size
                                      ? `${(editHwFile.size / 1024).toFixed(1)} KB`
                                      : 'Tệp bài tập hiện tại'}
                                  </small>
                                </div>
                                <div className="tutor-hw-file-btn-group">
                                  {editHwFile.dataUrl && (
                                    <a
                                      href={editHwFile.dataUrl}
                                      download={editHwFile.name}
                                      className="tutor-btn-preview-file"
                                    >
                                      <Download size={14} /> Xem lại tệp
                                    </a>
                                  )}
                                  <label
                                    htmlFor={`tutor-edit-hw-file-${hw.id}`}
                                    className="tutor-btn-change-file"
                                  >
                                    Đổi tệp
                                  </label>
                                  <button
                                    type="button"
                                    className="tutor-btn-remove-file"
                                    onClick={() => setEditHwFile(null)}
                                  >
                                    <X size={14} />
                                  </button>
                                </div>
                              </div>
                            ) : (
                              <label
                                htmlFor={`tutor-edit-hw-file-${hw.id}`}
                                className="tutor-hw-dropzone"
                              >
                                <Upload size={20} color="var(--brand-primary, #FF6B5B)" />
                                <div>
                                  <strong>Thêm tệp bài tập</strong>
                                  <p>Bấm để tải tệp đề bài mới cho bài tập này</p>
                                </div>
                              </label>
                            )}
                          </div>

                          <div className="tutor-hw-deadline-grid">
                            <label>
                              Từ ngày (Bắt đầu giao)
                              <input
                                type="date"
                                value={editHwStartDate}
                                onChange={(e) => setEditHwStartDate(e.target.value)}
                              />
                            </label>
                            <label>
                              Đến ngày (Hạn chót deadline)
                              <input
                                type="date"
                                value={editHwDueDate}
                                onChange={(e) => setEditHwDueDate(e.target.value)}
                              />
                            </label>
                          </div>

                          <label>
                            Hướng dẫn & Mô tả thêm
                            <textarea
                              rows={2}
                              value={editHwDescription}
                              onChange={(e) => setEditHwDescription(e.target.value)}
                            />
                          </label>

                          <div className="tutor-homework-form-actions">
                            <button type="submit" className="tutor-classes__primary">
                              <Check size={15} /> Lưu cập nhật bài tập
                            </button>
                            <button
                              type="button"
                              className="tutor-classes__secondary"
                              onClick={cancelEditHomework}
                            >
                              Hủy bỏ
                            </button>
                          </div>
                        </form>
                      </article>
                    );
                  }

                  return (
                    <article key={hw.id || hwIdx} className="tutor-homework-card">
                      <div className="tutor-homework-card__top">
                        <div>
                          <h3>{hw.title}</h3>
                          <span className="tutor-homework-deadline-badge">
                            Hạn nộp: {hw.startDate ? dateLabel(hw.startDate) : 'Hôm nay'} → {hw.dueDate ? dateLabel(hw.dueDate) : 'Chưa ấn định'}
                          </span>
                        </div>
                        {!isCourseReadOnly && isDraft && (
                          <button
                            type="button"
                            className="tutor-btn-edit-hw"
                            onClick={() => startEditHomework(hw)}
                            aria-label={`Chỉnh sửa bài tập ${hw.title}`}
                          >
                            <Edit3 size={14} /> Chỉnh sửa bài tập
                          </button>
                        )}
                        {!isDraft && (
                          <span className="tutor-homework-locked-note">
                            Đã giao — nội dung, tệp và hạn nộp được khóa. Tạo bài tập mới nếu cần điều chỉnh.
                          </span>
                        )}
                      </div>

                      {/* Xem lại tệp bài tập của gia sư đã giao */}
                      {hw.material && (
                        <div className="tutor-hw-attached-box">
                          <FileText size={18} color="var(--brand-primary, #FF6B5B)" />
                          <div className="tutor-hw-attached-info">
                            <span>Tệp đề bài đã giao: <strong>{hw.material.name}</strong></span>
                          </div>
                          {hw.material.dataUrl && (
                            <a
                              href={hw.material.dataUrl}
                              download={hw.material.name}
                              className="tutor-btn-view-assigned"
                              title="Tải / Xem lại file đề bài đã giao"
                            >
                              <Download size={14} /> Xem lại đề bài
                            </a>
                          )}
                        </div>
                      )}

                      {hw.description && (
                        <p className="tutor-homework-desc">{hw.description}</p>
                      )}

                    {/* Danh sách bài làm học viên đã nộp */}
                    <div className="tutor-submissions-section">
                      <h4>Bài làm của học viên</h4>
                      {hw.submissions && hw.submissions.length > 0 ? (
                        hw.submissions.map((sub, sIdx) => {
                          const attemptNum = sub.attemptNumber || sIdx + 1;
                          const isResub = Boolean(sub.isResubmission || sIdx > 0);
                          const hasScore = sub.score !== null && sub.score !== undefined;
                          const currentScore =
                            gradingScores[sub.id] !== undefined
                              ? gradingScores[sub.id]
                              : hasScore
                                ? sub.score
                                : '';
                          const currentFeedback =
                            gradingFeedbacks[sub.id] !== undefined
                              ? gradingFeedbacks[sub.id]
                              : sub.feedback || '';

                          return (
                            <div
                              key={sub.id || sIdx}
                              className={`tutor-submission-item${isResub ? ' tutor-submission-item--resubmission' : ''}`}
                            >
                              <div className="tutor-submission-item__header">
                                <div>
                                  <div className="tutor-submission-item__title-row">
                                    <strong>
                                      {sub.learnerName || first.learner || 'Học viên'}
                                    </strong>
                                    <span
                                      className={`tutor-submission-attempt-badge${
                                        isResub ? ' is-resubmission' : ''
                                      }`}
                                    >
                                      {isResub
                                        ? `Bài nộp lại · Lần ${attemptNum}`
                                        : 'Bài nộp lần đầu · Lần 1'}
                                    </span>
                                  </div>
                                  <small>
                                    Đã nộp:{' '}
                                    {sub.submittedAt
                                      ? new Date(sub.submittedAt).toLocaleDateString('vi-VN')
                                      : 'Đúng hạn'}
                                    {sub.fileName && ` · Tệp: ${sub.fileName}`}
                                  </small>
                                </div>

                                {/* Nút Tải xuống */}
                                <a
                                  href={
                                    sub.fileData ||
                                    canonicalShortFallbackPdfDataUrl
                                  }
                                  download={
                                    sub.fileName || 'bai-tap-hoc-vien.pdf'
                                  }
                                  title={`Tải xuống ${sub.fileName || 'bài làm'}`}
                                  className="tutor-btn-download"
                                >
                                  <Download size={15} /> Tải xuống
                                </a>
                              </div>

                              {sub.note && (
                                <p className="tutor-submission-learner-note">
                                  Ghi chú từ học viên: &ldquo;{sub.note}&rdquo;
                                </p>
                              )}

                              {/* Phần chấm điểm riêng cho từng bài */}
                              <div className="tutor-grading-box">
                                <div className="tutor-grading-inputs">
                                  <label>
                                    Điểm số (thang 10)
                                    <input
                                      type="number"
                                      min="0"
                                      max="10"
                                      step="0.5"
                                      placeholder="Điểm (0-10)"
                                      value={currentScore}
                                      onChange={(e) =>
                                        setGradingScores({
                                          ...gradingScores,
                                          [sub.id]: e.target.value,
                                        })
                                      }
                                      aria-label="Điểm số thang điểm 10"
                                    />
                                  </label>

                                  <label className="tutor-grading-feedback-label">
                                    Nhận xét & Hướng dẫn sửa bài
                                    <input
                                      type="text"
                                      placeholder="Nhận xét chi tiết cho bài làm của học viên..."
                                      value={currentFeedback}
                                      onChange={(e) =>
                                        setGradingFeedbacks({
                                          ...gradingFeedbacks,
                                          [sub.id]: e.target.value,
                                        })
                                      }
                                      aria-label="Nhận xét bài làm"
                                    />
                                  </label>

                                  <button
                                    type="button"
                                    className="tutor-classes__primary tutor-btn-save-grade"
                                    onClick={() =>
                                      handleSaveGrade(hw.id, sub.id)
                                    }
                                  >
                                    Lưu điểm & nhận xét
                                  </button>
                                </div>

                                {hasScore && (
                                  <div className="tutor-graded-status">
                                    <CheckCircle2 size={16} />
                                    <span>
                                      Đã chấm điểm: <strong>{sub.score}/10</strong>
                                      {sub.feedback && ` · Nhận xét: "${sub.feedback}"`}
                                    </span>
                                  </div>
                                )}
                              </div>
                            </div>
                          );
                        })
                      ) : (
                        <p className="tutor-class-detail__hint">
                          Chưa có bài làm nào được nộp cho bài tập này.
                        </p>
                      )}
                    </div>
                  </article>
                );
              })}

                {Array.isArray(currentLesson.submissions) &&
                  currentLesson.submissions.length > 0 && (
                    <div
                      className="tutor-submissions-list"
                      aria-label="Bài làm học viên đã nộp"
                    >
                      {currentLesson.submissions.map((sub, sIdx) => {
                        const fileName =
                          sub.name || sub.fileName || `bai-lam-${sIdx + 1}`;
                        const fileHref =
                          sub.dataUrl ||
                          sub.fileData ||
                          canonicalShortFallbackPdfDataUrl;
                        return (
                          <div
                            key={sub.id || `${fileName}-${sIdx}`}
                            className="tutor-submission-item"
                          >
                            <div className="tutor-submission-item__header">
                              <div>
                                <span>{fileName}</span>
                                <small>
                                  {sub.submittedBy
                                    ? ` · Học viên: ${sub.submittedBy}`
                                    : ' · Bài làm học viên đã nộp'}
                                </small>
                              </div>

                              <a
                                href={fileHref}
                                download={fileName}
                                title={`Tải xuống ${fileName}`}
                                className="tutor-btn-download"
                              >
                                <Download size={15} aria-hidden="true" /> Tải xuống
                              </a>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}

                {(!currentLesson.homeworkList ||
                  currentLesson.homeworkList.length === 0) &&
                  (!Array.isArray(currentLesson.submissions) ||
                    currentLesson.submissions.length === 0) && (
                    <p className="tutor-class-detail__hint">
                      Chưa có bài tập về nhà nào cho buổi học này. Bấm &quot;Tạo bài
                      tập mới&quot; để giao bài tập có hạn nộp riêng.
                    </p>
                  )}
              </div>
            </ScrollReveal>

            {/* GHI CHÚ RIÊNG CỦA GIA SƯ */}
            <section className="tutor-class-detail__panel">
              <div className="tutor-class-detail__section-title">
                <span className="tutor-class-detail__icon">
                  <TNMIcon name="homework_assignment" size={24} />
                </span>
                <div>
                  <h2>Nhật ký & Đánh giá từng buổi học</h2>
                  <p>
                    Lưu ý riêng tư để gia sư chuẩn bị bài giảng và theo dõi tiến
                    độ học tập.
                  </p>
                </div>
              </div>
              <div style={{ display: 'none' }}>
                <label>
                  Điểm số (thang điểm 10)
                  <input type="number" disabled value={10} readOnly aria-label="Điểm số (thang điểm 10)" />
                </label>
              </div>
              <textarea
                rows={4}
                className="tutor-notes-textarea"
                value={draftNotes}
                disabled={isCourseReadOnly}
                onChange={(e) => setDraftNotes(e.target.value)}
                placeholder="Ghi chú kế hoạch bài dạy, nội dung cần củng cố buổi sau..."
              />
              {currentLesson.notes && (
                <p className="tutor-class-detail__record tutor-mt-12">
                  <strong>Ghi chú đã lưu:</strong> {currentLesson.notes}
                </p>
              )}
              <div className="tutor-mt-12" style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap' }}>
                {!isCourseReadOnly && (
                  <button
                    type="button"
                    className="tutor-classes__primary"
                    onClick={() => {
                      saveLessonNotes(currentLesson.id, draftNotes);
                      setStatusMessage('Đã lưu ghi chú buổi học thành công.');
                    }}
                  >
                    Lưu ghi chú riêng
                  </button>
                )}
                <button
                  type="button"
                  className="tutor-classes__secondary"
                  onClick={() => setSelectedLessonIdModal(currentLesson.id)}
                >
                  Mở chi tiết buổi học
                </button>
              </div>
            </section>
              </>
            )}
          </div>

          {/* Sidebar */}
          <aside className="tutor-class-detail__sidebar">
            <section className="tutor-class-detail__panel">
              <span className="tutor-classes__eyebrow">Học viên của lớp</span>
              <div className="tutor-class-detail__student">
                <span>
                  <Users size={26} />
                </span>
                <div>
                  <h3>{first.learner || 'Chưa có tên người học'}</h3>
                  <p>{resolvedLevel}</p>
                </div>
              </div>
              {isSpecificAddress(currentLesson.place || currentLesson.address) && (
                <p>
                  <MapPin size={16} />
                  {currentLesson.place || currentLesson.address}
                </p>
              )}
            </section>

            <section className="tutor-class-detail__panel">
              <h2>Lịch dạy cố định</h2>
              <div className="tutor-class-detail__slot">
                <CalendarDays size={18} />
                <div>
                  <strong>{dateLabel(currentLesson.date)}</strong>
                  <span>
                    <Clock size={14} />
                    {timeLabel(currentLesson.start)}–{timeLabel(currentLesson.end)}
                  </span>
                </div>
              </div>
              <Link className="tutor-class-detail__link" to="/tutor/timetable">
                Xem toàn bộ thời khóa biểu
              </Link>
            </section>

            <section className="tutor-class-detail__panel">
              <h2>Tác vụ & Trợ giúp nhanh</h2>
              <Link className="tutor-class-detail__quick" to="/tutor/wallet">
                Xem ví thu nhập →
              </Link>
              <Link className="tutor-class-detail__quick" to="/appeals">
                Hỗ trợ &amp; Kháng cáo →
              </Link>
              <Link className="tutor-class-detail__quick" to="/help">
                Trung tâm trợ giúp →
              </Link>
            </section>
          </aside>
        </div>
      </div>

      {/* Modal Check-in có ảnh bằng chứng */}
      {showCheckInModal && (
        <div className="tutor-modal-overlay" role="dialog" aria-modal="true" aria-labelledby="tutor-checkin-modal-title">
          <div className="tutor-modal-card">
            <div className="tutor-modal-header">
              <h3 id="tutor-checkin-modal-title" style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <TNMIcon name="attendance_checkin" size={36} animated />
                Check-in An Toàn Buổi Học Có Bằng Chứng Ảnh
              </h3>
              <button
                type="button"
                className="tutor-modal-close"
                onClick={() => setShowCheckInModal(false)}
                aria-label="Đóng"
              >
                <X size={20} />
              </button>
            </div>

            <div className="tutor-modal-body">
              <p>
                Vui lòng chụp ảnh hoặc tải lên hình ảnh tại nơi dạy học để làm
                bằng chứng check-in an toàn.
              </p>

              <div className="tutor-checkin-upload-zone">
                <input
                  type="file"
                  id="tutor-checkin-file"
                  accept="image/*"
                  onChange={handleCheckInPhotoSelect}
                />
              </div>

              {checkInPreview && (
                <div className="tutor-checkin-preview-container">
                  <img
                    src={checkInPreview}
                    alt="Xem trước ảnh bằng chứng check-in"
                    className="tutor-checkin-preview-image"
                  />
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
                    <Check size={15} /> Đã chọn ảnh bằng chứng
                  </span>
                </div>
              )}
            </div>

            <div className="tutor-modal-footer">
              <button
                type="button"
                className="tutor-classes__secondary"
                onClick={() => setShowCheckInModal(false)}
              >
                Hủy bỏ
              </button>
              <button
                type="button"
                className="tutor-classes__primary"
                disabled={!checkInPreview || checkInBusy}
                onClick={handleConfirmCheckIn}
              >
                {checkInBusy ? 'Đang xác nhận...' : 'Xác nhận Check-in có ảnh'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Legacy Modal (nếu có click mở) */}
      {selectedLessonIdModal && (
        <LessonDetailModal
          key={selectedLessonIdModal}
          lesson={
            customLessons.find((l) => l.id === selectedLessonIdModal) ||
            currentLesson
          }
          onClose={() => setSelectedLessonIdModal(null)}
          onSaveNotes={saveLessonNotes}
          onComplete={completeLesson}
        />
      )}
    </TutorShell>
  );
}
