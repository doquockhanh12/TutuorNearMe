import { trackStagingEvent } from '../analytics/staging-events.js';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Calendar,
  Check,
  CheckCircle2,
  ChevronDown,
  Clock,
  Home,
  Laptop,
  Lock,
  MapPin,
  Minus,
  Plus,
  ShieldCheck,
  X,
} from 'lucide-react';
import useDemoAuth from '../auth/DemoAuthContext.jsx';
import useDemoDomain from '../domain/DemoDomainContext.jsx';
import ComplianceBlockBanner from '../../components/ComplianceBlockBanner.jsx';
import {
  TUTOR_OCCUPATION_TYPES,
  classifySubjectCurriculum,
  evaluatePrimaryCurriculumGuard,
} from '../../data/schoolCatalog.js';
import { COMPLIANCE_BLOCK_MESSAGES } from '../../data/legalPolicyDocuments.js';
import TutorHeader from './TutorHeader.jsx';
import TutorSidebar from './TutorSidebar.jsx';
import TutorFooter from './TutorFooter.jsx';
import { createTutorOffering } from '../../api/tutorOfferings.js';
import TutorOfferingsSection from './TutorOfferingsSection.jsx';
import {
  countSelectedInCategory,
  resolveTutorGradeCategories,
  selectGradeCategory,
  summarizeSelectedGrades,
  toggleCategoryAllGrades,
  toggleSingleGrade,
} from './tutorGradeCategories.js';
import TNMIcon from '../../design-system/TNMIcon.jsx';
import { PublicFooter } from '../public/PublicChrome.jsx';
import Button from '../../components/Button.jsx';
import useDialogFocus from '../../hooks/useDialogFocus.js';
import { localDateKey, proposalLabel, timeLabel } from '../../data/tutorSchedule.js';
import { canonicalPostClassCatalog } from '../../data/canonicalDemoData.js';
import { classOperation, fixedClassFee } from '../learner/learnerClassForm.js';
import WeeklyTimeline from '../scheduling/WeeklyTimeline.jsx';
import { canPlaceWeeklySlot, canScheduleSession, emptyWeeklySchedule, weeklyScheduleError, weeklySlotLabel, weekdays } from '../scheduling/weeklySchedule.js';
import { isApiMode } from '../../api/mode.js';
import '../learner/learner.css';
import '../learner/learner-classes.css';
import '../learner/schedule.css';
import '../scheduling/weekly-timeline.css';
import './tutor-classes-stitch.css';

const referenceDates = canonicalPostClassCatalog.referenceDateStrings.map((dateStr) => new Date(dateStr));
const dayLabels = canonicalPostClassCatalog.dayLabels;
const dayNames = canonicalPostClassCatalog.dayNames;

const feeLabel = (amount) => Number(amount || 0).toLocaleString('vi-VN');

function isTalentSubject(name = '', subjectsList = []) {
  const found = subjectsList.find((s) => s.name === name);
  if (found?.level_scheme === 'skill' || found?.category === 'Năng khiếu') return true;
  const lower = name.toLowerCase();
  return canonicalPostClassCatalog.talentSubjectKeywords.some((kw) => lower.includes(kw));
}

function calculateEndTime(startsAt = '18:00', durationMinutes = 45) {
  const [h, m] = startsAt.split(':').map(Number);
  const total = h * 60 + m + durationMinutes;
  return timeLabel(Math.min(1440, total));
}

function generateProposalsFromSlots(slots = [], duration = 45) {
  if (!slots.length) return [];
  const proposals = [];
  const today = new Date();
  for (let week = 0; week < 4; week++) {
    for (const slot of slots) {
      const [h, m] = slot.startsAt.split(':').map(Number);
      const target = new Date(today);
      const currentDay = today.getDay();
      const currentWeekday = currentDay === 0 ? 7 : currentDay;
      let diff = slot.weekday - currentWeekday;
      if (diff <= 0) diff += 7;
      target.setDate(today.getDate() + diff + week * 7);
      proposals.push({
        date: localDateKey(target),
        start: h * 60 + m,
        end: h * 60 + m + duration,
      });
    }
  }
  return proposals.sort((a, b) => a.date.localeCompare(b.date) || a.start - b.start);
}

export default function TutorPostClass() {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const navigate = useNavigate();
  const { user } = useDemoAuth();
  const domain = useDemoDomain();
  const { subjects = [], educationLevels = [], skillLevels = [] } = domain;
  const [selectedGrades, setSelectedGrades] = useState([]);
  const [expandedCategoryId, setExpandedCategoryId] = useState(null);
  const [primaryLockNotice, setPrimaryLockNotice] = useState(false);

  const [title, setTitle] = useState('');
  const [subject, setSubject] = useState('Toán học');
  const [grade, setGrade] = useState('');
  const [format, setFormat] = useState('offline');
  const [sessionDuration, setSessionDuration] = useState(45);
  const [weeklySchedule, setWeeklySchedule] = useState({
    timezone: 'Asia/Ho_Chi_Minh',
    slots: [
      { weekday: 1, startsAt: '18:00' },
      { weekday: 4, startsAt: '18:00' },
    ],
  });
  const [scheduleModalOpen, setScheduleModalOpen] = useState(false);
  const [budgetAmount, setBudgetAmount] = useState('250000');
  const [learningGoal, setLearningGoal] = useState('');
  const [trialLessonRequested, setTrialLessonRequested] = useState(false);
  const [error, setError] = useState('');
  const [confirming, setConfirming] = useState(false);
  const [consent, setConsent] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  // Temporary schedule state inside popup modal
  const [draftSlots, setDraftSlots] = useState([]);
  const [draftDuration, setDraftDuration] = useState(45);
  const [scheduleModalError, setScheduleModalError] = useState('');
  const [quickWeekday, setQuickWeekday] = useState(1);
  const [quickTime, setQuickTime] = useState('18:00');

  const operation = useRef(null);
  const submitted = useRef(false);
  const dialogRef = useDialogFocus(() => setConfirming(false), confirming);
  const scheduleDialogRef = useDialogFocus(() => setScheduleModalOpen(false), scheduleModalOpen);

  const activeSubjects = useMemo(() => subjects.filter((item) => item.isActive !== false), [subjects]);

  const categorizedSubjects = useMemo(() => {
    const academic = [];
    const talent = [];
    const seen = new Set();

    activeSubjects.forEach((item) => {
      if (item.level_scheme === 'skill' || isTalentSubject(item.name, activeSubjects)) {
        talent.push(item.name);
      } else {
        academic.push(item.name);
      }
      seen.add(item.name);
    });

    if (isApiMode()) return { academic, talent };

    canonicalPostClassCatalog.academicSubjects.forEach((name) => {
      if (!seen.has(name) && !seen.has(name.replace(' học', ''))) {
        academic.push(name);
        seen.add(name);
      }
    });

    canonicalPostClassCatalog.talentSubjects.forEach((name) => {
      if (!seen.has(name) && !seen.has(name.split(' (')[0])) {
        talent.push(name);
        seen.add(name);
      }
    });

    return { academic, talent };
  }, [activeSubjects]);

  const isTalent = isTalentSubject(subject, subjects);
  const curriculumType = classifySubjectCurriculum(subject, subjects);
  const gradeCategories = useMemo(
    () => resolveTutorGradeCategories(educationLevels, isApiMode()),
    [educationLevels],
  );
  const expandedCategory = useMemo(
    () => gradeCategories.find((cat) => cat.id === expandedCategoryId) || null,
    [gradeCategories, expandedCategoryId],
  );
  const talentOptions = isApiMode()
    ? skillLevels.map((level) => level.name)
    : canonicalPostClassCatalog.talentLevels;
  const chosenGrades = isTalent
    ? (selectedGrades.length ? selectedGrades : grade ? [grade] : [])
    : selectedGrades;
  const primaryGuard = useMemo(
    () =>
      evaluatePrimaryCurriculumGuard({
        subjectName: subject,
        grades: chosenGrades,
        subjectsCatalog: subjects,
      }),
    [subject, chosenGrades, subjects],
  );
  const isPrimaryLockedOnUi = !isTalent && curriculumType === 'general_curriculum';
  const tutorProfile = useMemo(
    () =>
      (domain.profiles || []).find(
        (p) => (domain.tutorId && p.id === domain.tutorId) || (user?.id && p.accountId === user.id),
      ) || null,
    [domain.profiles, domain.tutorId, user?.id],
  );
  const apiMode = isApiMode();
  const { tutorProfileRaw, tutorProfileLoadError, loading, refresh } = domain;
  const legalTutorFullName = apiMode
    ? tutorProfileRaw?.tutorLegalName
    : user?.fullName || tutorProfile?.name || 'Trần Gia Bảo';
  const savedOcc = tutorProfile?.occupationProfile || user?.occupationProfile || null;
  const liveOccupation = tutorProfileRaw?.occupation;
  const liveOccupationKind = liveOccupation?.kind === 'school_teacher' ? 'active_school_teacher' : liveOccupation?.kind;
  const tutorOccupationDisplay = apiMode
    ? liveOccupationKind === 'other'
      ? liveOccupation.occupationName
      : TUTOR_OCCUPATION_TYPES.find(item => item.id === liveOccupationKind)?.label
    : savedOcc
    ? savedOcc.occupationType === 'other'
      ? savedOcc.customOccupation || 'Chưa khai báo nghề nghiệp'
      : TUTOR_OCCUPATION_TYPES.find((t) => t.id === savedOcc.occupationType)?.label || 'Gia sư'
    : 'Giảng viên đại học';
  const tutorWorkplaceDisplay = apiMode
    ? liveOccupationKind === 'other' ? liveOccupation.workplaceName : liveOccupation?.schoolName
    : savedOcc
    ? savedOcc.workplaceDisplay || savedOcc.customWorkplace || 'Chưa khai báo đơn vị'
    : tutorProfile?.university || 'Trường Đại học Sư phạm TP. Hồ Chí Minh';
  const schoolWorkplaces = apiMode && Array.isArray(tutorProfileRaw?.currentSchoolWorkplaces)
    ? tutorProfileRaw.currentSchoolWorkplaces.map(item => item.schoolName).filter(Boolean)
    : [];
  const occupationDetails = [tutorOccupationDisplay, ...new Set([tutorWorkplaceDisplay, ...schoolWorkplaces].filter(Boolean))].filter(Boolean);
  const chosenGradesSummary = isTalent
    ? chosenGrades.join(', ')
    : summarizeSelectedGrades(chosenGrades, gradeCategories);

  useEffect(() => {
    if (isApiMode() && activeSubjects.length && !activeSubjects.some(item => item.name === subject)) setSubject(activeSubjects[0].name);
  }, [activeSubjects, subject]);
  useEffect(() => {
    if (isTalent && talentOptions.length && !selectedGrades.length && !talentOptions.includes(grade)) {
      setGrade(talentOptions[0]);
      setSelectedGrades([talentOptions[0]]);
    }
  }, [isTalent, grade, selectedGrades.length, talentOptions.join('|')]);

  const handleCategoryClick = (categoryId) => {
    if (categoryId === 'cap-1' && isPrimaryLockedOnUi) {
      const cap1Cat = gradeCategories.find((c) => c.id === 'cap-1');
      const hasExistingCap1 = countSelectedInCategory(selectedGrades, cap1Cat) > 0;
      setPrimaryLockNotice(true);
      if (!hasExistingCap1) {
        return;
      }
      // If draft already contains primary grades, expand so Tutor can explicitly remove them (never silently strip)
      setExpandedCategoryId(expandedCategoryId === 'cap-1' ? null : 'cap-1');
      return;
    }
    const next = selectGradeCategory({
      expandedCategoryId,
      selectedGrades,
      categoryId,
      categories: gradeCategories,
    });
    setExpandedCategoryId(next.expandedCategoryId);
    setSelectedGrades(next.selectedGrades);
    setGrade(next.selectedGrades[0] || '');
    if (next.selectedGrades.length > 0 && error) setError('');
  };

  const handleGradeToggle = (gradeName) => {
    if (isPrimaryLockedOnUi && !selectedGrades.includes(gradeName) && /^Lớp\s*[1-5]\b/i.test(gradeName)) {
      setPrimaryLockNotice(true);
      return;
    }
    const next = toggleSingleGrade({
      selectedGrades,
      gradeName,
      categories: gradeCategories,
    });
    setSelectedGrades(next);
    setGrade(next[0] || '');
    if (next.length > 0 && error) setError('');
  };

  const handleToggleCategoryAll = (categoryId) => {
    if (categoryId === 'cap-1' && isPrimaryLockedOnUi) {
      const cap1Cat = gradeCategories.find((c) => c.id === 'cap-1');
      const hasExistingCap1 = countSelectedInCategory(selectedGrades, cap1Cat) > 0;
      if (!hasExistingCap1) {
        setPrimaryLockNotice(true);
        return;
      }
      // Allow explicit "Bỏ chọn cấp này" to clear blocked primary grades
      const cleared = selectedGrades.filter((g) => !(cap1Cat?.grades || []).includes(g));
      setSelectedGrades(cleared);
      setGrade(cleared[0] || '');
      return;
    }
    const next = toggleCategoryAllGrades({
      selectedGrades,
      categoryId,
      categories: gradeCategories,
    });
    setSelectedGrades(next);
    setGrade(next[0] || '');
  };

  const handleSubjectChange = (newSubject) => {
    const wasTalent = isTalentSubject(subject, subjects);
    const talentSelected = isTalentSubject(newSubject, subjects);
    setSubject(newSubject);
    if (!talentSelected) {
      // Do NOT silently drop existing primary grades if switching into general curriculum; let blocker explain clearly
      const nextGuard = evaluatePrimaryCurriculumGuard({
        subjectName: newSubject,
        grades: selectedGrades,
        subjectsCatalog: subjects,
      });
      if (nextGuard.blocked) {
        setPrimaryLockNotice(true);
      } else {
        setPrimaryLockNotice(false);
      }
    } else {
      setPrimaryLockNotice(false);
    }
    if (wasTalent !== talentSelected) {
      setExpandedCategoryId(null);
      if (talentSelected) {
        const firstTalent = talentOptions[0] || canonicalPostClassCatalog.talentLevels[0];
        setSelectedGrades(firstTalent ? [firstTalent] : []);
        setGrade(firstTalent || '');
      } else if (!selectedGrades.some((g) => /^Lớp\s*[1-5]\b/i.test(g))) {
        setSelectedGrades([]);
        setGrade('');
      }
    }
  };

  const openScheduleModal = () => {
    // Older drafts may contain a cross-midnight slot; do not reproduce it.
    const validSlots = weeklySchedule.slots.filter((slot) => {
      const [h, m] = slot.startsAt.split(':').map(Number);
      return canScheduleSession(h * 60 + m, sessionDuration);
    });
    setDraftSlots(validSlots);
    setDraftDuration(sessionDuration);
    setScheduleModalError(validSlots.length < weeklySchedule.slots.length
      ? 'Đã bỏ các buổi cũ vượt quá 24:00. Vui lòng chọn lại giờ hợp lệ.' : '');
    setScheduleModalOpen(true);
  };

  const closeScheduleModal = () => {
    setScheduleModalError('');
    setScheduleModalOpen(false);
  };

  const confirmScheduleModal = () => {
    const check = weeklyScheduleError({ timezone: 'Asia/Ho_Chi_Minh', slots: draftSlots }, draftDuration);
    if (check) {
      setScheduleModalError(check);
      return;
    }
    setWeeklySchedule({
      timezone: 'Asia/Ho_Chi_Minh',
      slots: [...draftSlots].sort((a, b) => a.weekday - b.weekday || a.startsAt.localeCompare(b.startsAt)),
    });
    setSessionDuration(draftDuration);
    setScheduleModalError('');
    setError('');
    setScheduleModalOpen(false);
  };

  const addQuickSlot = () => {
    const [h, m] = quickTime.split(':').map(Number);
    const start = h * 60 + m;
    const end = start + draftDuration;
    if (!canScheduleSession(start, draftDuration)) {
      setScheduleModalError('Buổi học phải bắt đầu từ 06:00 và kết thúc chậm nhất lúc 24:00.');
      return;
    }
    if (!canPlaceWeeklySlot(draftSlots, quickWeekday, start, draftDuration)) {
      setScheduleModalError('Khung giờ đã trùng với một buổi học khác trong cùng ngày.');
      return;
    }
    setDraftSlots([...draftSlots, { weekday: quickWeekday, startsAt: quickTime }]);
    setScheduleModalError('');
    setError('');
  };

  const removeSlot = (weekday, startsAt) => {
    setDraftSlots(draftSlots.filter((slot) => !(slot.weekday === weekday && slot.startsAt === startsAt)));
  };

  const timelineBlocks = useMemo(() => {
    return draftSlots.map((slot) => {
      const dayIndex = Math.max(0, Math.min(6, slot.weekday - 1));
      const dateKey = localDateKey(referenceDates[dayIndex]);
      const [h, m] = slot.startsAt.split(':').map(Number);
      const start = h * 60 + m;
      const end = start + draftDuration;
      return {
        id: `slot-${slot.weekday}-${slot.startsAt}`,
        date: dateKey,
        weekday: slot.weekday,
        start,
        end,
        title: subject || 'Buổi học',
        subtitle: `${timeLabel(start)} – ${timeLabel(end)}`,
        kind: 'availability',
      };
    });
  }, [draftSlots, draftDuration, subject]);

  const previewTitle = title.trim() || (chosenGradesSummary ? `${subject} – ${chosenGradesSummary}` : subject);

  const scheduleSlotsSummary = useMemo(() => {
    return weeklySchedule.slots.map((slot) => {
      const end = calculateEndTime(slot.startsAt, sessionDuration);
      return `${dayNames[slot.weekday]} (${slot.startsAt} – ${end})`;
    });
  }, [weeklySchedule.slots, sessionDuration]);

  const scheduleSummaryLabel = weeklySchedule.slots.length
    ? `${scheduleSlotsSummary.join(' · ')} (${weeklySchedule.slots.length} buổi/tuần · ${sessionDuration} phút/buổi)`
    : 'Chưa chọn lịch học';

  const review = (event) => {
    event.preventDefault();
    if (isApiMode() && trialLessonRequested) {
      setError('Học thử chưa được API hỗ trợ. Bỏ chọn trước khi đăng lớp.');
      return;
    }
    if (!subject.trim() || !learningGoal.trim()) {
      setError('Nhập môn học và mục tiêu học tập, không chỉ khoảng trắng.');
      return;
    }
    if (!chosenGrades.length) {
      setError(
        isTalent
          ? 'Vui lòng chọn ít nhất một cấp độ chuyên môn nhận dạy.'
          : 'Vui lòng chọn ít nhất một khối lớp gia sư nhận dạy.',
      );
      return;
    }
    if (primaryGuard.blocked) {
      setPrimaryLockNotice(true);
      setError(
        `${COMPLIANCE_BLOCK_MESSAGES.PRIMARY_CURRICULUM_NOT_ALLOWED.message}. Vui lòng bỏ chọn các lớp Tiểu học (${primaryGuard.blockedGrades.join(', ')}) trước khi đăng tin.`,
      );
      return;
    }
    if (fixedClassFee(budgetAmount) === null) {
      setError('Nhập học phí là số nguyên dương, tối đa 100.000.000 đ / buổi.');
      return;
    }
    const scheduleCheck = weeklyScheduleError(weeklySchedule, sessionDuration);
    if (scheduleCheck) {
      setError(scheduleCheck);
      return;
    }
    setError('');
    setConsent(false);
    setConfirming(true);
  };

  const submit = async () => {
    if (!consent || submitted.current) return;
    const amount = fixedClassFee(budgetAmount);
    if (amount === null) {
      setError('Học phí không hợp lệ. Vui lòng kiểm tra lại.');
      setConfirming(false);
      return;
    }

    const selectedSubject = subjects.find(s => s.name === subject);
    if (isApiMode() && !selectedSubject) { setError('Chọn môn học từ danh mục máy chủ.'); return; }
    if (!chosenGrades.length) {
      setError('Vui lòng chọn ít nhất một khối lớp gia sư nhận dạy.');
      setConfirming(false);
      return;
    }
    const educationLevelIds = isTalent ? [] : educationLevels.filter(level => chosenGrades.includes(level.name)).map(level => level.id);
    const skillLevelIds = isTalent ? skillLevels.filter(level => chosenGrades.includes(level.name)).map(level => level.id) : [];

    const payload = {
      title: previewTitle,
      subjectId:
        selectedSubject?.id ||
        (isApiMode()
          ? ''
          : canonicalPostClassCatalog.tutorAvailableSubjects.find((s) => s.name === subject)?.id ||
            canonicalPostClassCatalog.tutorAvailableSubjects[0]?.id ||
            ''),
      subjectName: selectedSubject?.name || subject.trim(),
      sessionMinutes: sessionDuration,
      feePerSessionMinor: amount,
      teachingFormats: format === 'online' ? ['online'] : ['in_person'],
      educationLevelIds,
      skillLevelIds,
      schedule: weeklySchedule,
      description: learningGoal.trim(),
      published: true,
    };

    operation.current = classOperation(operation.current, payload);
    submitted.current = true;
    setSubmitting(true);
    try {
      if (!isApiMode() && domain?.createOffering) {
        const result = await domain.createOffering({
          ...payload,
          subject: payload.subjectName,
          level: chosenGrades.join(', '),
          levels: chosenGrades,
          format: format === 'online' ? 'Online' : 'Tại nhà',
          price: amount,
          scheduleSummary: scheduleSummaryLabel,
        });
        if (result?.error) {
          setError(result.error);
          submitted.current = false;
          setSubmitting(false);
          setConfirming(false);
          return;
        }
        navigate('/tutor/classes?tab=created');
        return;
      }
      const result = await createTutorOffering({ ...payload, operationId: operation.current.id });
      if (!result?.ok) {
        setError(result.error || 'Chưa lưu được tin lớp dạy. Hãy thử lại.');
        submitted.current = false;
        setSubmitting(false);
        setConfirming(false);
        return;
      }
      trackStagingEvent('class_publish');
      if (domain?.refresh) await domain.refresh();
      navigate('/tutor/classes');
    } catch {
      setError('Chưa lưu được tin lớp dạy. Hãy thử lại với thông tin hiện tại.');
      submitted.current = false;
      setSubmitting(false);
      setConfirming(false);
    }
  };

  return (
    <div className="tutor-stitch learner-class-page">
      <TutorSidebar open={sidebarOpen} onClose={() => setSidebarOpen(false)} />
      <TutorHeader onOpen={() => setSidebarOpen(true)} />
      <main id="main-content" tabIndex={-1} className="learner-class-container">
        <Link className="learner-class-back" to="/tutor/classes">
          <ArrowLeft size={16} /> Lớp dạy của tôi
        </Link>
        <div className="learner-class-intro">
          <h1>Đăng tin tìm lớp &amp; Mở lớp dạy mới</h1>
          <p>Chia sẻ thông tin môn dạy, chọn lịch phù hợp và đặt mức học phí cho lớp của bạn.</p>
        </div>

        <div className="learner-class-layout">
          <form className="learner-post-form" onSubmit={review}>
            {error && <p className="learner-class-error" role="alert">{error}</p>}

            {/* Thông tin gia sư phụ trách */}
            <section className="learner-class-panel" aria-label="Thông tin gia sư phụ trách">
              <div className="lgc-occ__profile-row" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
                <div>
                  <span style={{ fontSize: 13, color: 'var(--muted, #64748b)', display: 'block' }}>Gia sư phụ trách</span>
                  {tutorProfileLoadError ? (
                    <p role="status">
                      Không tải được hồ sơ gia sư.
                      {tutorProfileLoadError.requestId && <> Mã yêu cầu: {tutorProfileLoadError.requestId}.</>}
                      {' '}<button type="button" className="lgc-btn lgc-btn--secondary" onClick={refresh} disabled={loading}>Thử lại</button>
                    </p>
                  ) : apiMode && loading && !tutorProfileRaw ? <p role="status">Đang tải hồ sơ gia sư…</p> : <>
                    <strong data-testid="offering-ekyc-name" style={{ fontSize: 15 }}>
                      {legalTutorFullName || 'Chưa có tên đã xác minh'}
                    </strong>
                    <span style={{ fontSize: 13.5, color: 'var(--muted, #64748b)', marginLeft: 8 }}>
                      · {occupationDetails.join(' — ') || 'Chưa khai báo nghề nghiệp và đơn vị'}
                    </span>
                  </>}
                </div>
                <Link to="/tutor/profile" className="lgc-btn lgc-btn--secondary">
                  Cập nhật hồ sơ
                </Link>
              </div>
            </section>

            {/* 1. Thông tin lớp học */}
            <section className="learner-class-panel">
              <h2>
                <span className="learner-post-number">1</span><TNMIcon name="tutor_subject_offering" size={24} style={{ margin: '0 0.35rem' }} /> Thông tin lớp học
              </h2>
              <label htmlFor="class-name">Tên lớp học</label>
              <input
                id="class-name"
                value={title}
                onChange={(event) => setTitle(event.target.value)}
                placeholder={previewTitle}
                maxLength={160}
              />
              <p className="learner-post-hint">Đặt tên theo nội dung bạn nhận giảng dạy.</p>

              <div>
                <label htmlFor="class-subject">
                  Môn học gia sư giảng dạy <span>*</span>
                </label>
                <select
                  id="class-subject"
                  value={subject}
                  onChange={(event) => handleSubjectChange(event.target.value)}
                  required
                >
                  <optgroup label="Môn học thuật">
                    {categorizedSubjects.academic.map((item) => (
                      <option key={item} value={item}>
                        {item}
                      </option>
                    ))}
                  </optgroup>
                  <optgroup label="Môn năng khiếu &amp; Kỹ năng">
                    {categorizedSubjects.talent.map((item) => (
                      <option key={item} value={item}>
                        {item}
                      </option>
                    ))}
                  </optgroup>
                </select>
              </div>

              <div className="learner-post-chips">
                {canonicalPostClassCatalog.quickSubjectChips.map((name) => (
                  <button
                    className={subject === name ? 'is-selected' : ''}
                    aria-pressed={subject === name}
                    key={name}
                    type="button"
                    onClick={() => handleSubjectChange(name)}
                  >
                    {name}
                  </button>
                ))}
              </div>

              <div className="tutor-grade-picker">
                <div className="tutor-grade-picker__label">
                  <label>
                    {isTalent ? 'Cấp độ chuyên môn nhận dạy' : 'Khối lớp gia sư nhận dạy'} <span>*</span>
                  </label>
                  {!isTalent && (
                    <p className="tutor-grade-picker__hint">
                      Chọn cấp học để mở chi tiết các lớp (mặc định tích sẵn, bấm để bỏ từng lớp).
                    </p>
                  )}
                </div>

                {isTalent ? (
                  <div className="tutor-post-grade-chips" role="group" aria-label="Cấp độ chuyên môn nhận dạy">
                    {talentOptions.map((item) => {
                      const isPicked = chosenGrades.includes(item);
                      return (
                        <button
                          key={item}
                          type="button"
                          className={`tutor-post-grade-chip ${isPicked ? 'is-selected' : ''}`}
                          aria-pressed={isPicked}
                          onClick={() => {
                            const next = isPicked
                              ? chosenGrades.filter((v) => v !== item)
                              : [...chosenGrades, item];
                            setSelectedGrades(next);
                            setGrade(next[0] || '');
                          }}
                        >
                          {item}
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <>
                    <div
                      className="tutor-grade-cat-grid"
                      role="group"
                      aria-label="Chọn cấp học gia sư nhận dạy"
                    >
                      {gradeCategories.map((cat) => {
                        const isExpanded = expandedCategoryId === cat.id;
                        const pickedCount = countSelectedInCategory(selectedGrades, cat);
                        const hasSelection = pickedCount > 0;
                        const isLockedPrimary = cat.id === 'cap-1' && isPrimaryLockedOnUi;
                        return (
                          <button
                            key={cat.id}
                            type="button"
                            data-category-id={cat.id}
                            data-primary-locked={isLockedPrimary ? 'true' : undefined}
                            className={`tutor-grade-cat-btn ${isExpanded ? 'is-expanded' : ''} ${hasSelection ? 'has-selection' : ''} ${isLockedPrimary ? 'is-locked-primary' : ''}`.trim()}
                            aria-expanded={isExpanded}
                            aria-disabled={isLockedPrimary && !hasSelection}
                            title={isLockedPrimary && !hasSelection ? 'Môn phổ thông không mở dạy thêm cấp Tiểu học' : undefined}
                            onClick={() => handleCategoryClick(cat.id)}
                          >
                            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                              {isLockedPrimary && <Lock size={14} aria-hidden="true" />}
                              <span>{cat.label}</span>
                            </span>
                            <span className="tutor-grade-cat-btn__meta">
                              {hasSelection && (
                                <span className="tutor-grade-cat-badge">
                                  {pickedCount}/{cat.grades.length}
                                </span>
                              )}
                              <ChevronDown size={16} className="tutor-grade-cat-chevron" aria-hidden="true" />
                            </span>
                          </button>
                        );
                      })}
                    </div>

                    {(primaryGuard.blocked || primaryLockNotice) && (
                      <div style={{ marginTop: 12 }}>
                        <ComplianceBlockBanner
                          code="PRIMARY_CURRICULUM_NOT_ALLOWED"
                          tone="danger"
                        />
                      </div>
                    )}

                    {expandedCategory && (
                      <div
                        className="tutor-grade-detail-panel"
                        data-testid={`grade-detail-${expandedCategory.id}`}
                        role="region"
                        aria-label={`Chi tiết khối lớp ${expandedCategory.label}`}
                      >
                        <div className="tutor-grade-detail-panel__head">
                          <span className="tutor-grade-detail-panel__title">
                            {expandedCategory.label} · Đã chọn{' '}
                            {countSelectedInCategory(selectedGrades, expandedCategory)}/
                            {expandedCategory.grades.length} lớp
                          </span>
                          <button
                            type="button"
                            className="tutor-grade-detail-panel__toggle"
                            onClick={() => handleToggleCategoryAll(expandedCategory.id)}
                          >
                            {countSelectedInCategory(selectedGrades, expandedCategory) > 0
                              ? 'Bỏ chọn cấp này'
                              : 'Chọn tất cả'}
                          </button>
                        </div>

                        <div
                          className="tutor-grade-detail-chips"
                          role="group"
                          aria-label={`Các lớp thuộc ${expandedCategory.label}`}
                        >
                          {expandedCategory.grades.map((item) => {
                            const isPicked = selectedGrades.includes(item);
                            return (
                              <button
                                key={item}
                                type="button"
                                className={`tutor-grade-detail-chip ${isPicked ? 'is-selected' : ''}`}
                                aria-pressed={isPicked}
                                onClick={() => handleGradeToggle(item)}
                              >
                                {isPicked && <Check size={14} strokeWidth={2.75} aria-hidden="true" />}
                                <span>{item}</span>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {selectedGrades.length > 0 && (
                      <div className="tutor-grade-selected-bar" aria-label="Danh sách khối lớp đã chọn">
                        <strong>Đã chọn ({selectedGrades.length}):</strong>
                        {selectedGrades.map((item) => (
                          <button
                            key={item}
                            type="button"
                            className="tutor-grade-selected-tag"
                            title={`Bỏ chọn ${item}`}
                            onClick={() => handleGradeToggle(item)}
                          >
                            <span>{item}</span>
                            <X size={12} aria-hidden="true" />
                          </button>
                        ))}
                      </div>
                    )}
                  </>
                )}
              </div>
            </section>

            {/* 2. Hình thức giảng dạy */}
            <section className="learner-class-panel">
              <h2>
                <span className="learner-post-number">2</span><TNMIcon name="classroom_location" size={24} style={{ margin: '0 0.35rem' }} /> Hình thức học tập mong muốn
              </h2>
              <div className="learner-post-formats">
                {[
                  ['offline', Home, 'Tại nhà học viên (Trực tiếp)', 'Gia sư đến tận nơi học viên để giảng dạy'],
                  ['online', Laptop, 'Trực tuyến (Online)', 'Học qua phòng học trực tuyến'],
                ].map(([value, Icon, labelText, description]) => (
                  <button
                    key={value}
                    type="button"
                    className={format === value ? 'is-selected' : ''}
                    aria-pressed={format === value}
                    onClick={() => setFormat(value)}
                  >
                    <Icon size={24} />
                    <strong>{labelText}</strong>
                    <span>{description}</span>
                    {format === value && <CheckCircle2 size={18} />}
                  </button>
                ))}
              </div>
            </section>

            {/* 3. Đặt lịch học */}
            <section className="learner-class-panel">
              <h2>
                <span className="learner-post-number">3</span><TNMIcon name="schedule" size={24} style={{ margin: '0 0.35rem' }} /> Thời khóa biểu giảng dạy
              </h2>
              <p>Lịch giảng dạy lặp lại hàng tuần theo các thứ (T2 – CN). Học viên sẽ theo dõi lịch này để đăng ký học.</p>

              {scheduleSlotsSummary.length > 0 ? (
                <div className="learner-post-slot-chips">
                  {scheduleSlotsSummary.map((slotText, index) => (
                    <span key={index} className="learner-post-slot-badge">
                      <Clock size={14} /> {slotText}
                    </span>
                  ))}
                </div>
              ) : (
                <p className="learner-post-no-schedule">Chưa chọn buổi dạy nào trong tuần.</p>
              )}

              <p className="learner-post-hint">
                {weeklySchedule.slots.length > 0
                  ? `${weeklySchedule.slots.length} buổi / tuần · ${sessionDuration} phút / buổi`
                  : 'Vui lòng bấm nút bên dưới để thiết lập thời khóa biểu.'}
              </p>

              <div className="learner-post-schedule-action">
                <Button
                  type="button"
                  variant="secondary"
                  icon={Calendar}
                  onClick={openScheduleModal}
                >
                  Chỉnh sửa thời khóa biểu
                </Button>
              </div>

              <label className="learner-post-checkbox">
                <input
                  type="checkbox"
                  checked={trialLessonRequested}
                  onChange={(event) => setTrialLessonRequested(event.target.checked)}
                />
                <span>Sẵn sàng dạy thử 45 phút cho học viên mới</span>
              </label>
            </section>

            {/* 4. Học phí */}
            <section className="learner-class-panel learner-post-fee-panel">
              <h2>
                <span className="learner-post-number">4</span><TNMIcon name="fixed_price" size={24} style={{ margin: '0 0.35rem' }} /> Học phí
              </h2>
              <p>Bạn quyết định học phí cho mỗi buổi dạy. Học viên đăng ký học theo mức phí này.</p>
              <label htmlFor="class-budget">
                Học phí cố định (đ / buổi) <span>*</span>
              </label>
              <div className="learner-post-fee-control">
                <button
                  type="button"
                  aria-label="Giảm học phí 10.000 đồng"
                  onClick={() =>
                    setBudgetAmount(String(Math.max(10000, (Number(budgetAmount) || 0) - 10000)))
                  }
                >
                  <Minus size={18} />
                </button>
                <input
                  id="class-budget"
                  type="number"
                  min="1"
                  max="100000000"
                  step="1"
                  value={budgetAmount}
                  onChange={(event) => setBudgetAmount(event.target.value)}
                  required
                />
                <span>đ / buổi</span>
                <button
                  type="button"
                  aria-label="Tăng học phí 10.000 đồng"
                  onClick={() =>
                    setBudgetAmount(String(Math.min(100000000, (Number(budgetAmount) || 0) + 10000)))
                  }
                >
                  <Plus size={18} />
                </button>
              </div>
              <div className="learner-post-chips">
                {canonicalPostClassCatalog.quickFeeChips.map((amount) => (
                  <button
                    key={amount}
                    type="button"
                    onClick={() => setBudgetAmount(String(amount))}
                  >
                    {feeLabel(amount)} đ
                  </button>
                ))}
              </div>
            </section>

            {/* 5. Ghi chú cho gia sư & Mục tiêu học tập */}
            <section className="learner-class-panel">
              <h2>
                <span className="learner-post-number">5</span><TNMIcon name="create_offering" size={24} style={{ margin: '0 0.35rem' }} /> Giới thiệu lớp học &amp; Mục tiêu giảng dạy
              </h2>
              <label htmlFor="class-goal">
                Mục tiêu học tập cụ thể <span>*</span>
              </label>
              <textarea
                id="class-goal"
                rows={5}
                maxLength={2000}
                value={learningGoal}
                onChange={(event) => setLearningGoal(event.target.value)}
                placeholder="Mô tả phương pháp giảng dạy, kiến thức trọng tâm, đối tượng học viên phù hợp và cam kết chất lượng..."
                required
              />
            </section>

            <div className="learner-post-actions">
              <Link to="/tutor/classes">Hủy bỏ</Link>
              <Button type="submit" icon={ArrowRight}>
                Tiếp tục: Kiểm tra &amp; Đăng tin
              </Button>
            </div>
          </form>

          {/* Sidebar */}
          <aside className="learner-post-sidebar">
            <section className="learner-class-panel learner-post-preview">
              <div className="learner-post-preview-heading">
                <h2 style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}><TNMIcon name="tutor_subject_offering" size={20} /> Bản xem trước tin đăng</h2>
                <span>XEM TRƯỚC</span>
              </div>
              <div className="learner-post-preview-body">
                <span className="learner-post-preview-subject">
                  {subject} · {chosenGradesSummary || 'Chưa chọn khối lớp'}
                </span>
                <h3>{previewTitle}</h3>
                <ul>
                  <li>
                    <MapPin size={16} />
                    {format === 'online' ? 'Trực tuyến' : 'Tại nhà (Trực tiếp)'}
                  </li>
                  <li>
                    <Clock size={16} />
                    {scheduleSummaryLabel}
                  </li>
                  <li>
                    <BookOpen size={16} />
                    {trialLessonRequested ? 'Sẵn sàng dạy thử 45 phút' : 'Bắt đầu ngay theo lịch khóa 4 tuần'}
                  </li>
                </ul>
                <div className="learner-post-preview-fee">
                  <span>Học phí</span>
                  <strong>
                    {feeLabel(budgetAmount)} đ <small>/ buổi</small>
                  </strong>
                </div>
              </div>
            </section>

            <section className="learner-class-panel learner-post-process">
              <h2>Quy trình kết nối 3 bước</h2>
              <ol>
                <li>
                  <strong>Đăng tin mở lớp</strong>
                  <span>Tin lớp dạy hợp lệ được hiển thị ngay đến học viên tìm kiếm.</span>
                </li>
                <li>
                  <strong>Tiếp nhận yêu cầu học</strong>
                  <span>Học viên tìm thấy lớp và gửi yêu cầu học hoặc liên hệ trực tiếp.</span>
                </li>
                <li>
                  <strong>Bắt đầu giảng dạy</strong>
                  <span>Thống nhất lịch học và nhận thù lao minh bạch qua nền tảng.</span>
                </li>
              </ol>
            </section>
          </aside>
        </div>
        <section style={{ marginTop: '3rem' }}><TutorOfferingsSection /></section>
      </main>

      {/* Center-screen Weekly Timetable Modal */}
      {scheduleModalOpen && (
        <div className="learner-post-modal-scrim" onClick={closeScheduleModal}>
          <div
            ref={scheduleDialogRef}
            className="learner-schedule-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="learner-schedule-modal-title"
            tabIndex={-1}
            onClick={(event) => event.stopPropagation()}
          >
            <div className="learner-schedule-modal-header">
              <div>
                <h2 id="learner-schedule-modal-title">Thời khóa biểu giảng dạy</h2>
                <p>Chọn các khung giờ bạn có thể giảng dạy trong tuần. Lịch hiển thị theo thứ (T2 – CN).</p>
              </div>
              <button
                type="button"
                className="learner-schedule-modal-close"
                onClick={closeScheduleModal}
                aria-label="Đóng popup thời khóa biểu"
              >
                <X size={18} />
              </button>
            </div>

            <div className="learner-schedule-modal-toolbar">
              <div className="learner-schedule-modal-duration">
                <label htmlFor="modal-duration-input">Thời lượng buổi học (phút):</label>
                <input
                  id="modal-duration-input"
                  type="number"
                  min="15"
                  max="480"
                  step="5"
                  value={draftDuration}
                  onChange={(event) => {
                    const val = Number(event.target.value);
                    if (!Number.isInteger(val) || val < 15 || val > 480) return;
                    const conflict = weeklyScheduleError({
                      timezone: 'Asia/Ho_Chi_Minh', slots: draftSlots,
                    }, val);
                    if (draftSlots.length && conflict) {
                      setScheduleModalError(conflict.includes('24:00') ? 'Thời lượng mới làm buổi học vượt quá 24:00 (kết thúc chậm nhất lúc 24:00).' : conflict);
                      return;
                    }
                    setDraftDuration(val);
                    setScheduleModalError('');
                  }}
                  style={{
                    width: '84px',
                    padding: '6px 10px',
                    borderRadius: '8px',
                    border: '1px solid #cbd5e1',
                    fontSize: '14px',
                    fontWeight: 700,
                    textAlign: 'center',
                  }}
                />
              </div>

              <div className="learner-schedule-modal-actions-top" style={{ display: 'flex', alignItems: 'center', gap: '8px', marginLeft: 'auto' }}>
                <Button variant="secondary" size="sm" onClick={closeScheduleModal}>
                  Hủy bỏ
                </Button>
                <Button size="sm" onClick={confirmScheduleModal}>
                  Xác nhận lịch dạy
                </Button>
              </div>
            </div>

            {scheduleModalError && (
              <p className="learner-schedule-modal-error" role="alert">{scheduleModalError}</p>
            )}

            {/* List of currently chosen slots inside modal */}
            {draftSlots.length > 0 && (
              <div className="learner-schedule-modal-chips">
                <span className="schedule-modal-selected-label">
                  Đã chọn ({draftSlots.length} buổi):
                </span>
                {draftSlots.map((slot) => {
                  const end = calculateEndTime(slot.startsAt, draftDuration);
                  return (
                    <span key={`${slot.weekday}-${slot.startsAt}`} className="learner-schedule-slot-pill">
                      <Clock size={12} />
                      {dayNames[slot.weekday]} ({slot.startsAt} – {end})
                      <button
                        type="button"
                        aria-label={`Xóa buổi ${dayNames[slot.weekday]} lúc ${slot.startsAt}`}
                        onClick={() => removeSlot(slot.weekday, slot.startsAt)}
                      >
                        <X size={12} />
                      </button>
                    </span>
                  );
                })}
              </div>
            )}

            {/* Weekly Timetable Board */}
            <div className="learner-schedule-modal-timeline">
              <WeeklyTimeline
                dates={referenceDates}
                dayLabels={dayLabels}
                showDates={false}
                showLeadInHour
                blocks={timelineBlocks}
                durationMinutes={draftDuration}
                isStartAvailable={(dateKey, start) => {
                  const dayIdx = referenceDates.findIndex((date) => localDateKey(date) === dateKey);
                  if (dayIdx < 0) return false;
                  const weekday = dayIdx + 1;
                  const startsAt = timeLabel(start);
                  const existing = draftSlots.some((slot) => slot.weekday === weekday && slot.startsAt === startsAt);
                  return canPlaceWeeklySlot(draftSlots, weekday, start, draftDuration,
                    existing ? { weekday, startsAt } : null);
                }}
                editable
                label="Thời khóa biểu theo thứ"
                onDayAdd={(dateKey, startMinute) => {
                  const dayIdx = referenceDates.findIndex((d) => localDateKey(d) === dateKey);
                  if (dayIdx >= 0 && canPlaceWeeklySlot(draftSlots, dayIdx + 1, startMinute, draftDuration)) {
                    const weekday = dayIdx + 1;
                    const startsAt = timeLabel(startMinute);
                    if (!draftSlots.some((s) => s.weekday === weekday && s.startsAt === startsAt)) {
                      setDraftSlots([...draftSlots, { weekday, startsAt }]);
                    }
                  }
                }}
                onTimeClick={({ date, start }) => {
                  const dayIdx = referenceDates.findIndex((d) => localDateKey(d) === date);
                  if (dayIdx >= 0 && canScheduleSession(start, draftDuration)) {
                    const weekday = dayIdx + 1;
                    const startsAt = timeLabel(start);
                    const exists = draftSlots.some(
                      (s) => s.weekday === weekday && s.startsAt === startsAt
                    );
                    if (exists) {
                      setDraftSlots(
                        draftSlots.filter(
                          (s) => !(s.weekday === weekday && s.startsAt === startsAt)
                        )
                      );
                    } else if (canPlaceWeeklySlot(draftSlots, weekday, start, draftDuration)) {
                      setDraftSlots([...draftSlots, { weekday, startsAt }]);
                      setScheduleModalError('');
                    }
                  }
                }}
                onDelete={(blockId) => {
                  const found = timelineBlocks.find((b) => b.id === blockId);
                  if (found) {
                    removeSlot(found.weekday, timeLabel(found.start));
                  }
                }}
                isRangeAllowed={(candidate, originalId) => {
                  const original = timelineBlocks.find((block) => block.id === originalId);
                  const targetDayIdx = referenceDates.findIndex((date) => localDateKey(date) === candidate.date);
                  return targetDayIdx >= 0 && canPlaceWeeklySlot(
                    draftSlots, targetDayIdx + 1, candidate.start, draftDuration,
                    original ? { weekday: original.weekday, startsAt: timeLabel(original.start) } : null,
                  );
                }}
                onMove={(blockId, candidate) => {
                  const found = timelineBlocks.find((b) => b.id === blockId);
                  const targetDayIdx = referenceDates.findIndex(
                    (d) => localDateKey(d) === candidate.date
                  );
                  if (found && targetDayIdx >= 0 && !candidate.invalid &&
                    canPlaceWeeklySlot(draftSlots, targetDayIdx + 1, candidate.start, draftDuration,
                      { weekday: found.weekday, startsAt: timeLabel(found.start) })) {
                    const nextWeekday = targetDayIdx + 1;
                    const nextStartsAt = timeLabel(candidate.start);
                    setDraftSlots(
                      draftSlots.map((s) =>
                        s.weekday === found.weekday && s.startsAt === timeLabel(found.start)
                          ? { weekday: nextWeekday, startsAt: nextStartsAt }
                          : s
                      )
                    );
                  }
                }}
              />
            </div>

            </div>
        </div>
      )}

      {/* Confirmation Modal */}
      {confirming && (
        <div className="learner-post-modal-scrim" onClick={() => !submitting && setConfirming(false)}>
          <div
            ref={dialogRef}
            className="learner-post-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="learner-post-confirm-title"
            tabIndex={-1}
            onClick={(event) => event.stopPropagation()}
          >
            <h2 id="learner-post-confirm-title">Kiểm tra thông tin trước khi đăng tin</h2>
            <p>
              Thông tin dưới đây sẽ được lưu vào tin mở lớp của bạn.
            </p>
            <dl>
              <div>
                <dt>Tên lớp</dt>
                <dd>{previewTitle}</dd>
              </div>
              <div>
                <dt>Môn &amp; Cấp độ</dt>
                <dd>
                  {subject} · {chosenGrades.join(', ')}
                </dd>
              </div>
              <div>
                <dt>Hình thức</dt>
                <dd>{format === 'online' ? 'Trực tuyến' : 'Tại nhà (Trực tiếp)'}</dd>
              </div>
              <div>
                <dt>Lịch mong muốn</dt>
                <dd>{scheduleSummaryLabel}</dd>
              </div>
              <div>
                <dt>Học phí</dt>
                <dd>{feeLabel(budgetAmount)} đ / buổi</dd>
              </div>
            </dl>
            <label className="learner-post-checkbox">
              <input
                type="checkbox"
                checked={consent}
                onChange={(event) => setConsent(event.target.checked)}
              />
              <span>
                Tôi đã kiểm tra thông tin và xác nhận mở lớp dạy mới.
              </span>
            </label>
            <div className="learner-post-modal-actions">
              <Button
                variant="secondary"
                disabled={submitting}
                onClick={() => setConfirming(false)}
              >
                Kiểm tra lại (Chỉnh sửa)
              </Button>
              <Button disabled={!consent || submitting} onClick={submit}>
                {submitting ? 'Đang lưu...' : 'Xác nhận & Đăng tin ngay'}
              </Button>
            </div>
          </div>
        </div>
      )}

      <TutorFooter />
    </div>
  );
}
