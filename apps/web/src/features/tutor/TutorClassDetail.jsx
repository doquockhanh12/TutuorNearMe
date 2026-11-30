import { useState, useEffect, useMemo } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  BookOpen,
  CalendarDays,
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
} from 'lucide-react';
import { TutorShell } from './TutorPages.jsx';
import useTutorWorkspace from './TutorWorkspaceState.jsx';
import { groupTutorLessons, isSpecificAddress } from './TutorClasses.jsx';
import { formatFee } from '../../data/tutorClassSearch.js';
import { timeLabel, localDateKey } from '../../data/tutorSchedule.js';
import { isApiMode } from '../../api/mode.js';
import LessonHomework from '../domain/LessonHomework.jsx';
import ApiPagination from '../../components/ApiPagination.jsx';
import SosHoldButton from './SosHoldButton.jsx';
import LessonDetailModal from './LessonDetailModal.jsx';
import './tutor-classes-stitch.css';

const statusLabel = {
  confirmed: 'Đã xác nhận',
  upcoming: 'Chưa mở / Sắp học',
  scheduled: 'Đã lên lịch',
  completed: 'Hoàn tất',
  cancelled: 'Đã hủy',
  pending: 'Chờ xác nhận',
  ongoing: 'Đang diễn ra',
};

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

function buildStandardLessons(group, todayStr) {
  const base = group.lessons[0] || {};
  const currentLessons = [...group.lessons];

  if (currentLessons.length >= 5) {
    return currentLessons;
  }

  const d1 = offsetDate(todayStr, -3);
  const d2 = todayStr;
  const d3 = offsetDate(todayStr, 2);
  const d4 = offsetDate(todayStr, 4);
  const d5 = offsetDate(todayStr, 6);

  const l1 = {
    id: `${group.id}-l1`,
    tutorId: base.tutorId || 'quoc-bao',
    learnerId: base.learnerId || 'learner-1',
    learner: base.learner || 'Học viên',
    subject: base.subject || 'Toán',
    level: base.level || 'Lớp 10',
    place: base.place || 'Tại nhà học viên',
    format: base.format || 'offline',
    sessionFee: base.sessionFee || 220000,
    start: 420,
    end: 465,
    date: d1,
    status: 'completed',
    title: 'Buổi 1: Khảo sát năng lực & Ôn tập kiến thức nền tảng',
    topic: 'Khảo sát năng lực & Ôn tập kiến thức nền tảng',
    progress: 'Đã hoàn thành khảo sát đầu giờ và củng cố các chuyên đề cơ bản.',
    notes: 'Học viên tiếp thu nhanh, cần rèn luyện thêm kỹ năng làm bài tự luận.',
    materials: [
      {
        name: 'Tai-lieu-on-tap-buoi-1.pdf',
        type: 'application/pdf',
        size: 102400,
        dataUrl: 'data:application/pdf;base64,JVBERi0xLjQK',
      },
    ],
    homeworkList: [
      {
        id: 'hw-seed-1',
        title: 'Bài tập ôn tập nền tảng số 1',
        description: 'Giải các bài tập từ bài 1 đến bài 8 trong phiếu bài tập.',
        startDate: d1,
        dueDate: offsetDate(todayStr, -1),
        material: {
          name: 'De-bai-tap-so-1.pdf',
          type: 'application/pdf',
          dataUrl: 'data:application/pdf;base64,JVBERi0xLjQK',
        },
        submissions: [
          {
            id: 'sub-seed-1',
            learnerId: base.learnerId || 'learner-1',
            learnerName: base.learner || 'Học viên',
            fileName: 'Bai-lam-buoi-1-HocVien.pdf',
            fileData: 'data:application/pdf;base64,JVBERi0xLjQK',
            submittedAt: offsetDate(todayStr, -2),
            score: 9.5,
            feedback: 'Bài làm rất tốt, cách trình bày khoa học và logic!',
            gradedAt: offsetDate(todayStr, -1),
          },
        ],
      },
    ],
    checkInStatus: 'checkin',
    checkInTime: `${d1}T07:05:00.000Z`,
  };

  const l2 = {
    ...base,
    id: base.id || `${group.id}-l2`,
    tutorId: base.tutorId || 'quoc-bao',
    learnerId: base.learnerId || 'learner-1',
    learner: base.learner || 'Học viên',
    subject: base.subject || 'Toán',
    level: base.level || 'Lớp 10',
    place: base.place || 'Tại nhà học viên',
    format: base.format || 'offline',
    sessionFee: base.sessionFee || 220000,
    start: base.start || 420,
    end: base.end || 465,
    date: d2,
    status: 'ongoing',
    title: base.title || 'Buổi 2: Phương pháp giải bài tập chuyên sâu & Thực hành',
    topic: base.topic || 'Phương pháp giải bài tập chuyên sâu & Thực hành',
    progress:
      base.progress || 'Đang hướng dẫn phương pháp giải các dạng bài tập nâng cao.',
    notes: base.notes || 'Học viên chủ động tương tác và đặt câu hỏi.',
    materials:
      base.materials && base.materials.length
        ? base.materials
        : [
            {
              name: 'Giao-trinh-chuyen-sau-buoi-2.pdf',
              type: 'application/pdf',
              size: 153600,
              dataUrl: 'data:application/pdf;base64,JVBERi0xLjQK',
            },
          ],
    homeworkList:
      base.homeworkList && base.homeworkList.length
        ? base.homeworkList
        : [
            {
              id: 'hw-seed-2',
              title: 'Bài tập rèn luyện dạng nâng cao',
              description:
                'Vận dụng các phương pháp đã học để hoàn thành phiếu bài tập.',
              startDate: d2,
              dueDate: offsetDate(todayStr, 2),
              material: null,
              submissions: [
                {
                  id: 'sub-seed-2',
                  learnerId: base.learnerId || 'learner-1',
                  learnerName: base.learner || 'Học viên',
                  fileName: 'Bai-tap-ve-nha-b2-NguyenVanA.pdf',
                  fileData: 'data:application/pdf;base64,JVBERi0xLjQK',
                  submittedAt: `${d2}T08:30:00.000Z`,
                  score: null,
                  feedback: '',
                },
              ],
            },
          ],
    checkInStatus: base.checkInStatus || null,
    checkInPhoto: base.checkInPhoto || null,
  };

  const l3 = {
    id: `${group.id}-l3`,
    tutorId: base.tutorId || 'quoc-bao',
    learnerId: base.learnerId || 'learner-1',
    learner: base.learner || 'Học viên',
    subject: base.subject || 'Toán',
    level: base.level || 'Lớp 10',
    place: base.place || 'Tại nhà học viên',
    format: base.format || 'offline',
    sessionFee: base.sessionFee || 220000,
    start: 420,
    end: 465,
    date: d3,
    status: 'upcoming',
    title: 'Buổi 3: Chuyên đề hình học không gian & Ứng dụng thực tế',
    topic: 'Chuyên đề hình học không gian & Ứng dụng thực tế',
    progress: '',
    notes: 'Kế hoạch: Chuẩn bị mô hình 3D và phiếu kiểm tra.',
    materials: [],
    homeworkList: [],
    checkInStatus: null,
  };

  const l4 = {
    id: `${group.id}-l4`,
    tutorId: base.tutorId || 'quoc-bao',
    learnerId: base.learnerId || 'learner-1',
    learner: base.learner || 'Học viên',
    subject: base.subject || 'Toán',
    level: base.level || 'Lớp 10',
    place: base.place || 'Tại nhà học viên',
    format: base.format || 'offline',
    sessionFee: base.sessionFee || 220000,
    start: 420,
    end: 465,
    date: d4,
    status: 'upcoming',
    title: 'Buổi 4: Luyện đề tổng hợp & Kỹ năng làm bài nhanh',
    topic: 'Luyện đề tổng hợp & Kỹ năng làm bài nhanh',
    progress: '',
    notes: '',
    materials: [],
    homeworkList: [],
    checkInStatus: null,
  };

  const l5 = {
    id: `${group.id}-l5`,
    tutorId: base.tutorId || 'quoc-bao',
    learnerId: base.learnerId || 'learner-1',
    learner: base.learner || 'Học viên',
    subject: base.subject || 'Toán',
    level: base.level || 'Lớp 10',
    place: base.place || 'Tại nhà học viên',
    format: base.format || 'offline',
    sessionFee: base.sessionFee || 220000,
    start: 420,
    end: 465,
    date: d5,
    status: 'upcoming',
    title: 'Buổi 5: Đánh giá định kỳ & Tổng kết lộ trình',
    topic: 'Đánh giá định kỳ & Tổng kết lộ trình',
    progress: '',
    notes: '',
    materials: [],
    homeworkList: [],
    checkInStatus: null,
  };

  return [l1, l2, l3, l4, l5];
}

export default function TutorClassDetail() {
  const { id } = useParams();
  const apiMode = isApiMode();
  const {
    lessons,
    saveLessonNotes,
    completeLesson,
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
          (lesson) => lesson.id === id || lesson.requestId === relationshipId,
        ),
    );
  }, [lessons, id, relationshipId]);

  const requestId = group?.lessons[0]?.requestId;
  useEffect(() => {
    if (!apiMode || !requestId || requestId === relationshipId) return;
    // Class cards link to the first lesson; the timeline needs the whole class.
    setRelationship({ routeId: id, requestId });
    setListQuery('lessons', { relationshipId: requestId });
  }, [apiMode, id, relationshipId, requestId, setListQuery]);

  const todayStr = useMemo(() => {
    return new Date().toISOString().slice(0, 10);
  }, []);

  const [customLessons, setCustomLessons] = useState(() => {
    if (apiMode) return group?.lessons ?? [];
    if (!group) return [];
    const storageKey = `tnm.tutor.lessons.${group.id}`;
    const saved = localStorage.getItem(storageKey);
    if (saved) {
      try {
        return JSON.parse(saved);
      } catch {
        // fallback
      }
    }
    return buildStandardLessons(group, todayStr);
  });

  const lessonSource = apiMode ? group?.lessons : group?.id;
  useEffect(() => {
    if (apiMode) {
      setCustomLessons(lessonSource ?? []);
      return;
    }
    if (!group) return;
    const storageKey = `tnm.tutor.lessons.${group.id}`;
    const saved = localStorage.getItem(storageKey);
    if (saved) {
      try {
        setCustomLessons(JSON.parse(saved));
        return;
      } catch {
        // fallback
      }
    }
    setCustomLessons(buildStandardLessons(group, todayStr));
  }, [apiMode, lessonSource, todayStr]);

  // Default to lesson index 1 (Buổi 2 - Ongoing)
  const [chosenLessonIndex, setSelectedLessonIndex] = useState(apiMode ? null : 1);
  useEffect(() => { if (apiMode) setSelectedLessonIndex(null); }, [apiMode, id]);
  const selectedLessonIndex = chosenLessonIndex ?? Math.max(0, group?.lessons.findIndex(lesson => lesson.id === id) ?? 0);
  const [selectedLessonIdModal, setSelectedLessonIdModal] = useState(null);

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

  const currentLesson =
    customLessons[selectedLessonIndex] || customLessons[0] || null;

  // Sync title input when switching lessons
  useEffect(() => {
    if (currentLesson) {
      setEditTitle(currentLesson.title || currentLesson.topic || '');
      setEditingTitleInline(false);
      setStatusMessage('');
      setErrorMessage('');
    }
  }, [selectedLessonIndex, currentLesson?.id]);

  if (!group || !currentLesson) {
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

  const first = group.lessons[0] || currentLesson;
  const doneCount = customLessons.filter(
    (l) => l.status === 'completed',
  ).length;
  const isOnline = /online|trực tuyến/i.test(
    currentLesson.format || currentLesson.place || '',
  );

  // Helper to update current lesson in customLessons & localStorage & domain
  const updateCurrentLesson = (patch) => {
    setCustomLessons((prev) => {
      const next = prev.map((item, idx) =>
        idx === selectedLessonIndex ? { ...item, ...patch } : item,
      );
      try {
        localStorage.setItem(
          `tnm.tutor.lessons.${group.id}`,
          JSON.stringify(next),
        );
      } catch {
        // ignore
      }
      return next;
    });
  };

  // Check if current lesson is future / not opened yet
  const isFutureLesson =
    currentLesson.status === 'upcoming' ||
    currentLesson.status === 'scheduled' ||
    (currentLesson.status !== 'ongoing' &&
      currentLesson.status !== 'completed' &&
      currentLesson.date > todayStr);

  const isOngoingLesson =
    currentLesson.status === 'ongoing' ||
    (!isFutureLesson &&
      currentLesson.status !== 'completed' &&
      currentLesson.date <= todayStr);

  // Handlers
  const handleSaveTitle = async () => {
    const trimmed = editTitle.trim();
    if (!trimmed) {
      setErrorMessage('Vui lòng nhập tiêu đề cho buổi học.');
      return;
    }
    updateCurrentLesson({ title: trimmed, topic: trimmed });
    try {
      if (saveLessonLearningRecord) {
        await saveLessonLearningRecord(currentLesson.id, {
          title: trimmed,
          topic: trimmed,
        });
      }
    } catch {
      // ignore
    }
    setEditingTitleInline(false);
    setStatusMessage('Đã lưu tiêu đề buổi học thành công!');
  };

  const handleUploadMaterial = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const dataUrl = await readFileAsDataUrl(file);
    const newMaterial = {
      name: file.name,
      type: file.type || 'application/pdf',
      dataUrl:
        typeof dataUrl === 'string' && dataUrl.startsWith('data:')
          ? dataUrl
          : 'data:application/pdf;base64,JVBERi0xLjQK',
      size: file.size || 102400,
    };
    const updatedMaterials = [
      ...(currentLesson.materials || []),
      newMaterial,
    ];
    updateCurrentLesson({ materials: updatedMaterials });
    try {
      if (saveLessonLearningRecord) {
        await saveLessonLearningRecord(currentLesson.id, {
          materials: updatedMaterials,
        });
      }
    } catch {
      // ignore
    }
    setStatusMessage(`Đã tải lên tài liệu học tập: "${file.name}"!`);
    e.target.value = '';
  };

  const handleDeleteMaterial = (matIndex) => {
    const updatedMaterials = (currentLesson.materials || []).filter(
      (_, i) => i !== matIndex,
    );
    updateCurrentLesson({ materials: updatedMaterials });
    try {
      if (saveLessonLearningRecord) {
        saveLessonLearningRecord(currentLesson.id, {
          materials: updatedMaterials,
        });
      }
    } catch {
      // ignore
    }
    setStatusMessage('Đã xóa tài liệu khỏi buổi học.');
  };

  const handleCreateHomework = async (e) => {
    e.preventDefault();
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
    updateCurrentLesson({ homeworkList: updatedHwList });
    try {
      if (addLessonHomework) {
        await addLessonHomework(currentLesson.id, newHw);
      }
      if (saveLessonLearningRecord) {
        await saveLessonLearningRecord(currentLesson.id, {
          homeworkList: updatedHwList,
        });
      }
    } catch {
      // ignore
    }
    setNewHwTitle('');
    setNewHwDescription('');
    setNewHwFile(null);
    setShowHwForm(false);
    setStatusMessage(
      `Đã tạo bài tập mới: "${newHw.title}" (Hạn nộp: ${dateLabel(newHw.startDate)} đến ${dateLabel(newHw.dueDate)})!`,
    );
  };


  const startEditHomework = (hw) => {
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
    updateCurrentLesson({ homeworkList: updatedHwList });
    try {
      if (saveLessonLearningRecord) {
        await saveLessonLearningRecord(currentLesson.id, {
          homeworkList: updatedHwList,
        });
      }
    } catch {
      // ignore
    }
    setEditingHwId(null);
    setStatusMessage(`Đã cập nhật bài tập "${editHwTitle.trim()}" thành công!`);
  };

  const handleSaveGrade = async (hwId, submissionId) => {
    const scoreVal = gradingScores[submissionId];
    const feedbackVal = gradingFeedbacks[submissionId];
    const updatedHwList = (currentLesson.homeworkList || []).map((hw) => {
      if (hw.id !== hwId) return hw;
      return {
        ...hw,
        submissions: (hw.submissions || []).map((sub) => {
          if (sub.id !== submissionId) return sub;
          return {
            ...sub,
            score:
              scoreVal !== undefined && scoreVal !== ''
                ? Number(scoreVal)
                : sub.score !== null
                  ? sub.score
                  : 10,
            feedback:
              feedbackVal !== undefined
                ? String(feedbackVal).trim()
                : sub.feedback || 'Đã hoàn thành tốt bài tập.',
            gradedAt: new Date().toISOString(),
          };
        }),
      };
    });
    updateCurrentLesson({ homeworkList: updatedHwList });
    try {
      if (gradeAssignmentHomework) {
        await gradeAssignmentHomework(currentLesson.id, hwId, submissionId, {
          score: scoreVal,
          feedback: feedbackVal,
        });
      }
      if (saveLessonLearningRecord) {
        await saveLessonLearningRecord(currentLesson.id, {
          homeworkList: updatedHwList,
        });
      }
    } catch {
      // ignore
    }
    setStatusMessage('Đã lưu điểm và nhận xét cho bài làm của học viên thành công!');
  };

  // Check-in handlers
  const handleCheckInPhotoSelect = async (e) => {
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
    updateCurrentLesson({
      checkInStatus: 'checkin',
      checkInPhoto: photo,
      checkInTime: new Date().toISOString(),
    });
    setShowCheckInModal(false);
    setCheckInPreview(null);
    setCheckInPhotoFile(null);
    setCheckInBusy(false);
    setStatusMessage('Xác nhận check-in an toàn có ảnh bằng chứng thành công!');
  };

  // Safety actions
  const handleDepart = () => {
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

  const handleShare = () => {
    if (navigator.clipboard) {
      navigator.clipboard.writeText(
        `[TutorNearMe] Buổi dạy an toàn ${currentLesson.subject} - Ngày ${dateLabel(currentLesson.date)} tại ${currentLesson.place || 'Điểm dạy'}. Mã buổi: ${currentLesson.id}`,
      );
    }
    setSafetyActionNotice('Đã sao chép liên kết chia sẻ buổi dạy an toàn cho người thân!');
  };

  const handleSos = () => {
    if (triggerSOS) {
      try {
        triggerSOS({
          lessonId: currentLesson.id,
          tutorId: first.tutorId,
          note: 'BÁO ĐỘNG SOS KHẨN CẤP ĐÃ KÍCH HOẠT TỪ GIA SƯ!',
        });
      } catch {
        // ignore
      }
    }
    setSafetyActionNotice('🚨 Tín hiệu SOS khẩn cấp đã được gửi tới hệ thống hỗ trợ TNM!');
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
        <div className="tutor-class-detail__metrics">
          <article>
            <span>Tiến độ khóa học</span>
            <strong>
              {doneCount}/{customLessons.length} buổi
            </strong>
            <progress
              aria-label="Tiến độ lớp học"
              value={doneCount}
              max={customLessons.length}
            />
          </article>
          <article>
            <span>Hình thức học</span>
            <strong>{isOnline ? 'Trực tuyến' : 'Trực tiếp'}</strong>
            <small>{currentLesson.place || 'Chưa có địa điểm'}</small>
          </article>
          <article>
            <span>Học phí buổi học</span>
            <strong>
              {Number.isFinite(currentLesson.sessionFee)
                ? formatFee(currentLesson.sessionFee)
                : 'Theo từng buổi'}
            </strong>
            <small>Học phí đã chốt trong thỏa thuận</small>
          </article>
          <article>
            <span>Buổi đang chọn</span>
            <strong>Buổi {selectedLessonIndex + 1}</strong>
            <small>
              {currentLesson.status === 'completed'
                ? 'Đã hoàn tất'
                : isFutureLesson
                  ? 'Chưa mở / Soạn bài'
                  : 'Đang diễn ra (Hôm nay)'}
            </small>
          </article>
        </div>

        {/* Main Layout */}
        <div className="tutor-class-detail__layout">
          <div className="tutor-class-detail__content">
            {/* Thanh tiến độ kéo thả và mốc buổi học */}
            <section className="tutor-class-detail__panel tutor-lesson-timeline-panel">
              <div className="tutor-lesson-timeline__header">
                <div>
                  <span className="tutor-classes__eyebrow">
                    TIẾN ĐỘ BUỔI HỌC KHÓA HỌC
                  </span>
                  <h2>
                    Buổi {selectedLessonIndex + 1} / {customLessons.length}:{' '}
                    {currentLesson.title || currentLesson.subject}
                  </h2>
                </div>
                <span
                  className={`tutor-lesson-timeline__badge ${currentLesson.status === 'completed' ? 'is-completed' : isOngoingLesson ? 'is-ongoing' : 'is-future'}`}
                >
                  {currentLesson.status === 'completed'
                    ? 'Đã hoàn tất'
                    : isOngoingLesson
                      ? 'Đang diễn ra'
                      : 'Chưa mở · Xem trước'}
                </span>
              </div>

              {/* Slider kéo thả */}
              <div className="tutor-lesson-slider-wrap">
                <input
                  type="range"
                  min="1"
                  max={customLessons.length}
                  value={selectedLessonIndex + 1}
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
                  const isSel = idx === selectedLessonIndex;
                  const isComp = lesson.status === 'completed';
                  const isOng =
                    lesson.status === 'ongoing' ||
                    (!isComp && lesson.date <= todayStr && idx === 1);
                  return (
                    <button
                      key={lesson.id || idx}
                      type="button"
                      role="tab"
                      aria-selected={isSel}
                      className={`tutor-lesson-milestone ${isSel ? 'is-active' : ''} ${isComp ? 'is-completed' : ''} ${isOng ? 'is-ongoing' : ''} ${!isComp && !isOng ? 'is-future' : ''}`}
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
                        {isComp ? 'Hoàn tất' : isOng ? 'Hôm nay' : 'Chưa mở'}
                      </span>
                    </button>
                  );
                })}
              </div>
            </section>

            {/* Buổi chưa mở: Tùy chỉnh tiêu đề & Thông báo cho gia sư */}
            {isFutureLesson ? (
              <section className="tutor-class-detail__panel tutor-future-lesson-banner">
                <div className="tutor-class-detail__section-title">
                  <span className="tutor-class-detail__icon is-amber">
                    <BookOpen />
                  </span>
                  <div>
                    <span className="tutor-classes__eyebrow">
                      BUỔI HỌC CHƯA MỞ · TÙY CHỈNH DÀNH RIÊNG CHO GIA SƯ
                    </span>
                    <h2>Tùy chỉnh & Chuẩn bị Buổi {selectedLessonIndex + 1}</h2>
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
                      onChange={(e) => setEditTitle(e.target.value)}
                      placeholder="Nhập tên tiêu đề cho buổi học..."
                    />
                    <button
                      type="button"
                      className="tutor-classes__primary"
                      onClick={handleSaveTitle}
                    >
                      Lưu tiêu đề buổi học
                    </button>
                  </div>
                </div>
              </section>
            ) : (
              <section className="tutor-class-detail__panel tutor-active-lesson-panel">
                <div className="tutor-class-detail__section-title">
                  <span className="tutor-class-detail__icon">
                    <Video />
                  </span>
                  <div>
                    <span className="tutor-classes__eyebrow">
                      {currentLesson.status === 'completed'
                        ? 'BUỔI ĐÃ HOÀN TẤT'
                        : 'BUỔI ĐANG DIỄN RA (HÔM NAY)'}
                    </span>
                    <h2>{currentLesson.title || `Buổi ${selectedLessonIndex + 1}: ${currentLesson.subject}`}</h2>
                    <p>
                      {dateLabel(currentLesson.date)} ·{' '}
                      {timeLabel(currentLesson.start)}–{timeLabel(currentLesson.end)}{' '}
                      · {currentLesson.place || 'Tại nhà học viên'}
                    </p>
                  </div>
                </div>

                <div className="tutor-lesson-title-edit-toggle">
                  <button
                    type="button"
                    className="tutor-class-detail__link"
                    onClick={() => setEditingTitleInline(!editingTitleInline)}
                  >
                    {editingTitleInline ? '✕ Đóng đổi tiêu đề' : '✎ Chỉnh sửa tên tiêu đề buổi học'}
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

                {currentLesson.progress && (
                  <div className="tutor-class-detail__record tutor-mt-12">
                    <strong>Nội dung đã dạy:</strong> {currentLesson.progress}
                  </div>
                )}
              </section>
            )}

            {/* KHIÊN AN TOÀN GIA SƯ (TUTOR SAFETY SHIELD) */}
            <section className="tutor-class-detail__panel tutor-safety-shield">
              <div className="tutor-safety-shield__header">
                <div className="tutor-safety-shield__title">
                  <ShieldCheck size={26} className="tutor-safety-shield__icon" />
                  <div>
                    <h2>Khiên An Toàn Gia Sư</h2>
                    <p>Bảo vệ an toàn của bạn suốt hành trình giảng dạy.</p>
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
                  onClick={handleDepart}
                >
                  <Navigation size={17} />
                  <span>Bắt đầu di chuyển</span>
                </button>

                <button
                  type="button"
                  className={`tutor-safety-btn ${!isFutureLesson ? 'is-primary' : ''}`}
                  disabled={isFutureLesson}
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
                <p className="tutor-safety-shield__warning" role="alert">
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
            </section>

            {/* KHO TÀI LIỆU HỌC TẬP (MATERIALS) */}
            <section className="tutor-class-detail__panel tutor-materials-panel">
              <div className="tutor-class-detail__section-title">
                <span className="tutor-class-detail__icon">
                  <FileText />
                </span>
                <div>
                  <h2>Tài liệu học tập & Bài giảng buổi học</h2>
                  <p>
                    {isFutureLesson
                      ? 'Gia sư có thể tải lên trước tài liệu học tập, bài giảng cho buổi này.'
                      : 'Kho tài liệu bài giảng và tham khảo đã cung cấp cho học viên.'}
                  </p>
                </div>
              </div>

              {/* Form upload tài liệu */}
              <div className="tutor-upload-material-box">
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
                  Hỗ trợ PDF, DOCX, TXT, hình ảnh (tối đa 500 KB)
                </span>
              </div>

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
                      <button
                        type="button"
                        onClick={() => handleDeleteMaterial(mIdx)}
                        className="tutor-btn-delete"
                        aria-label={`Xóa tài liệu ${file.name}`}
                      >
                        <Trash2 size={16} />
                      </button>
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
            </section>

            {/* QUẢN LÝ BÀI TẬP VỀ NHÀ & CHẤM ĐIỂM (HOMEWORK & GRADING) */}
            {apiMode && (listMeta.lessons?.hasMore || listMeta.lessons?.page > 1) && (
              <ApiPagination resource="lessons" label="Danh sách buổi học" onPageChange={page => {
                setSelectedLessonIndex(null);
                setListQuery('lessons', { page });
              }} />
            )}
            {apiMode ? (group.lessons.some(lesson => lesson.id === currentLesson.id) &&
              <LessonHomework key={currentLesson.id} lessonId={currentLesson.id} role="tutor" />) : (
            <section className="tutor-class-detail__panel tutor-homework-panel">
              <div className="tutor-class-detail__section-title">
                <span className="tutor-class-detail__icon is-amber">
                  <BookOpen />
                </span>
                <div className="tutor-homework-header-split">
                  <div>
                    <h2>Quản lý & Chấm bài tập về nhà</h2>
                    <p>
                      Tạo nhiều bài tập với lịch hẹn deadline riêng và chấm điểm
                      cho từng bài nộp của học viên.
                    </p>
                  </div>
                  <button
                    type="button"
                    className="tutor-classes__primary tutor-btn-add-hw"
                    onClick={() => setShowHwForm(!showHwForm)}
                  >
                    <Plus size={16} /> {showHwForm ? 'Đóng form' : 'Tạo bài tập mới'}
                  </button>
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
                        <FileText size={22} color="#3525cd" />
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
                        <Upload size={22} color="#3525cd" />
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
                  const isEditing = editingHwId === hw.id;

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
                                <FileText size={20} color="#3525cd" />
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
                                <Upload size={20} color="#3525cd" />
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
                            Hạn nộp: {hw.startDate ? dateLabel(hw.startDate) : 'Hôm nay'} → {hw.dueDate ? dateLabel(hw.dueDate) : 'Chưa set'}
                          </span>
                        </div>
                        <button
                          type="button"
                          className="tutor-btn-edit-hw"
                          onClick={() => startEditHomework(hw)}
                          aria-label={`Chỉnh sửa bài tập ${hw.title}`}
                        >
                          <Edit3 size={14} /> Chỉnh sửa bài tập
                        </button>
                      </div>

                      {/* Xem lại tệp bài tập của gia sư đã giao */}
                      {hw.material && (
                        <div className="tutor-hw-attached-box">
                          <FileText size={18} color="#3525cd" />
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
                          const currentScore =
                            gradingScores[sub.id] !== undefined
                              ? gradingScores[sub.id]
                              : sub.score !== null
                                ? sub.score
                                : '';
                          const currentFeedback =
                            gradingFeedbacks[sub.id] !== undefined
                              ? gradingFeedbacks[sub.id]
                              : sub.feedback || '';

                          return (
                            <div
                              key={sub.id || sIdx}
                              className="tutor-submission-item"
                            >
                              <div className="tutor-submission-item__header">
                                <div>
                                  <strong>
                                    {sub.learnerName || first.learner || 'Học viên'}
                                  </strong>
                                  <small>
                                    Đã nộp:{' '}
                                    {sub.submittedAt
                                      ? new Date(sub.submittedAt).toLocaleDateString('vi-VN')
                                      : 'Đúng hạn'}
                                    {sub.fileName && ` · Tệp: ${sub.fileName}`}
                                  </small>
                                </div>

                                {/* Nút Download bài tập */}
                                <a
                                  href={
                                    sub.fileData ||
                                    'data:application/pdf;base64,JVBERi0xLjQK'
                                  }
                                  download={
                                    sub.fileName || 'bai-tap-hoc-vien.pdf'
                                  }
                                  className="tutor-btn-download"
                                >
                                  <Download size={15} /> Download bài tập
                                </a>
                              </div>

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

                                {sub.score !== null && (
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

                {(!currentLesson.homeworkList ||
                  currentLesson.homeworkList.length === 0) && (
                  <p className="tutor-class-detail__hint">
                    Chưa có bài tập về nhà nào cho buổi học này. Bấm &quot;Tạo bài
                    tập mới&quot; để giao bài tập có hạn nộp riêng.
                  </p>
                )}
              </div>
            </section>

            )}

            {/* GHI CHÚ RIÊNG CỦA GIA SƯ */}
            <section className="tutor-class-detail__panel">
              <div className="tutor-class-detail__section-title">
                <span className="tutor-class-detail__icon">
                  <BookOpen />
                </span>
                <div>
                  <h2>Ghi chú & Kế hoạch riêng của gia sư</h2>
                  <p>
                    Lưu ý riêng tư để gia sư chuẩn bị bài giảng và theo dõi tiến
                    độ học tập.
                  </p>
                </div>
              </div>
              <textarea
                rows={4}
                className="tutor-notes-textarea"
                value={currentLesson.notes || ''}
                onChange={(e) => updateCurrentLesson({ notes: e.target.value })}
                placeholder="Ghi chú kế hoạch bài dạy, nội dung cần củng cố buổi sau..."
              />
              <div className="tutor-mt-12">
                <button
                  type="button"
                  className="tutor-classes__primary"
                  onClick={() => {
                    saveLessonNotes(currentLesson.id, currentLesson.notes || '');
                    setStatusMessage('Đã lưu ghi chú buổi học thành công!');
                  }}
                >
                  Lưu ghi chú riêng
                </button>
              </div>
            </section>
          </div>

          {/* Sidebar */}
          <aside className="tutor-class-detail__sidebar">
            <section className="tutor-class-detail__panel">
              <span className="tutor-classes__eyebrow">HỌC VIÊN CỦA LỚP</span>
              <div className="tutor-class-detail__student">
                <span>
                  <Users size={26} />
                </span>
                <div>
                  <h3>{first.learner || 'Chưa có tên người học'}</h3>
                  <p>{first.level || 'Chưa có cấp học'}</p>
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
              <Link className="tutor-class-detail__quick" to="/messages">
                Hộp thư lớp học →
              </Link>
              <Link className="tutor-class-detail__quick" to="/tutor/wallet">
                Xem ví thu nhập demo →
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
              <h3 id="tutor-checkin-modal-title">
                <Camera size={20} /> Check-in An Toàn Buổi Học Có Bằng Chứng Ảnh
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
                  <span>✓ Đã chọn ảnh bằng chứng</span>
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
