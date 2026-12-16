import { trackStagingEvent } from '../analytics/staging-events.js';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Calendar,
  CheckCircle2,
  Clock,
  Home,
  Laptop,
  MapPin,
  Minus,
  Plus,
  ShieldCheck,
  UserCheck,
  X,
} from 'lucide-react';
import useDemoAuth from '../auth/DemoAuthContext.jsx';
import useDemoDomain from '../domain/DemoDomainContext.jsx';
import ComplianceBlockBanner from '../../components/ComplianceBlockBanner.jsx';
import ApiSchoolSelect from '../../components/ApiSchoolSelect.jsx';
import SchoolTreeSelect from '../../components/SchoolTreeSelect.jsx';
import {
  GENERAL_SCHOOL_GROUPS,
  evaluatePrimaryCurriculumGuard,
  findSchoolById,
  isK12GeneralStudentGrade,
} from '../../data/schoolCatalog.js';
import { COMPLIANCE_BLOCK_MESSAGES } from '../../data/legalPolicyDocuments.js';
import TNMIcon from '../../design-system/TNMIcon.jsx';
import LearnerHeader from './LearnerHeader.jsx';
import LearnerStudyAddress from './LearnerStudyAddress.jsx';
import { PublicFooter } from '../public/PublicChrome.jsx';
import Button from '../../components/Button.jsx';
import useDialogFocus from '../../hooks/useDialogFocus.js';
import { localDateKey, proposalLabel, timeLabel } from '../../data/tutorSchedule.js';
import { classOperation, fixedClassFee } from './learnerClassForm.js';
import WeeklyTimeline from '../scheduling/WeeklyTimeline.jsx';
import { canPlaceWeeklySlot, canScheduleSession, emptyWeeklySchedule, weeklyScheduleError, weeklySlotLabel, weekdays } from '../scheduling/weeklySchedule.js';
import { isApiMode } from '../../api/mode.js';
import { canonicalPostClassCatalog } from '../../data/canonicalDemoData.js';
import './learner.css';
import './learner-classes.css';
import './schedule.css';
import '../scheduling/weekly-timeline.css';

const REFERENCE_DATES = canonicalPostClassCatalog.referenceDateStrings.map((iso) => new Date(iso));
const DAY_LABELS = canonicalPostClassCatalog.dayLabels;
const DAY_NAMES = canonicalPostClassCatalog.dayNames;
const FORMAT_ICONS = {
  offline: Home,
  online: Laptop,
};
const STUDENT_SCHOOL_GROUPS = {
  PRIMARY: ['PRIMARY'],
  MIDDLE: ['LOWER_SECONDARY'],
  HIGH: ['UPPER_SECONDARY'],
  UNIVERSITY: ['UNIVERSITY', 'COLLEGE'],
};
const schoolGroupFor = (level, levels) => levels.find(item => item.id === level?.parent_id)?.code;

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

export default function LearnerPostClass() {
  const navigate = useNavigate();
  const { user } = useDemoAuth();
  const { subjects = [], educationLevels = [], skillLevels = [], learnerProfile, postClass } = useDemoDomain();
  const apiMode = isApiMode();

  const savedStudentProfile = apiMode ? learnerProfile?.studentProfile : user?.studentProfile || learnerProfile?.studentProfile;
  const [studentFullName, setStudentFullName] = useState(savedStudentProfile?.fullName || '');
  const [studentSchoolId, setStudentSchoolId] = useState(savedStudentProfile?.schoolId || '');
  const [studentOtherInstitution, setStudentOtherInstitution] = useState(savedStudentProfile?.otherInstitution || '');
  const [guardianConsent, setGuardianConsent] = useState(false);
  const [studentIsMinor, setStudentIsMinor] = useState(false);
  const [studentEnrolled, setStudentEnrolled] = useState(false);
  const [studentLevelId, setStudentLevelId] = useState('');
  const [apiSchool, setApiSchool] = useState(null);
  const studentFieldsEdited = useRef(false);
  const usedSavedProfile = useRef(false);

  const [title, setTitle] = useState('');
  const [subject, setSubject] = useState(canonicalPostClassCatalog.academicSubjects[0] || 'Toán học');
  const [grade, setGrade] = useState(
    canonicalPostClassCatalog.academicGrades.includes('Lớp 8')
      ? 'Lớp 8'
      : canonicalPostClassCatalog.academicGrades[0]
  );
  const [format, setFormat] = useState(canonicalPostClassCatalog.formatOptions[0]?.id || 'offline');
  const [sessionDuration, setSessionDuration] = useState(45);
  const [weeklySchedule, setWeeklySchedule] = useState({
    timezone: 'Asia/Ho_Chi_Minh',
    slots: [
      { weekday: 1, startsAt: '18:00' },
      { weekday: 4, startsAt: '18:00' },
    ],
  });
  const [scheduleModalOpen, setScheduleModalOpen] = useState(false);
  const [budgetAmount, setBudgetAmount] = useState(
    String(canonicalPostClassCatalog.quickFeeChips[2] ?? canonicalPostClassCatalog.quickFeeChips[0] ?? 250000)
  );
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

    if (apiMode) return { academic, talent };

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
  }, [activeSubjects, apiMode]);

  const isTalent = isTalentSubject(subject, subjects);
  const gradeOptions = apiMode
    ? (isTalent ? skillLevels : educationLevels.filter(level => level.is_selectable !== false)).map(level => level.name)
    : isTalent
      ? canonicalPostClassCatalog.talentLevels
      : canonicalPostClassCatalog.academicGrades;
  const actualLevel = apiMode ? educationLevels.find(level => level.is_selectable !== false
    && (isTalent ? level.id === studentLevelId : level.name === grade)) : null;
  const schoolGroup = schoolGroupFor(actualLevel, educationLevels);
  const apiSchoolGroups = STUDENT_SCHOOL_GROUPS[schoolGroup];
  const requiresK12School = apiMode
    ? ['PRIMARY', 'MIDDLE', 'HIGH'].includes(schoolGroup)
    : !isTalent && isK12GeneralStudentGrade(grade);
  const enrolledStudent = requiresK12School || (studentEnrolled && Boolean(apiSchoolGroups));
  const registrantName = apiMode ? learnerProfile?.registrantName || 'Chủ tài khoản' : user?.fullName || 'Nguyễn Minh Anh';
  const primaryGuard = useMemo(
    () =>
      evaluatePrimaryCurriculumGuard({
        subjectName: subject,
        grades: [actualLevel?.name || grade],
        subjectsCatalog: subjects,
      }),
    [subject, actualLevel?.name, grade, subjects],
  );
  const selectedStudentSchool = useMemo(() => findSchoolById(studentSchoolId), [studentSchoolId]);

  const applySavedStudent = useCallback((preset) => {
    setStudentFullName(preset.fullName || '');
    setStudentIsMinor(preset.ageCategory === 'minor');
    const level = educationLevels.find(item => item.is_selectable !== false && item.id === preset.educationLevelId);
    setStudentLevelId(level?.id || '');
    if (level && !isTalent) setGrade(level.name);
    const group = schoolGroupFor(level, educationLevels);
    const enrolled = preset.schoolAttendance === 'enrolled' && Boolean(STUDENT_SCHOOL_GROUPS[group]);
    setStudentEnrolled(enrolled);
    setApiSchool(enrolled && preset.schoolId && preset.schoolStatus === 'active'
      ? { id: preset.schoolId, name: preset.schoolName }
      : null);
    setGuardianConsent(false);
  }, [educationLevels, isTalent]);

  useEffect(() => {
    if (!apiMode || !savedStudentProfile || !educationLevels.length || studentFieldsEdited.current || usedSavedProfile.current) return;
    usedSavedProfile.current = true;
    applySavedStudent(savedStudentProfile);
  }, [apiMode, savedStudentProfile, educationLevels, applySavedStudent]);

  const handleAutoFillStudent = () => {
    if (apiMode) {
      if (savedStudentProfile) {
        studentFieldsEdited.current = true;
        applySavedStudent(savedStudentProfile);
        setError('');
      }
      return;
    }
    const preset = savedStudentProfile || {
      fullName: 'Bé Minh An',
      grade: 'Lớp 8',
      schoolId: 'sch-sec-hcm-le-quy-don',
    };
    setStudentFullName(preset.fullName || 'Bé Minh An');
    if (preset.schoolId) setStudentSchoolId(preset.schoolId);
    if (!isTalent && preset.grade && gradeOptions.includes(preset.grade)) {
      setGrade(preset.grade);
    }
    if (error) setError('');
  };
  useEffect(() => {
    if (isApiMode() && activeSubjects.length && !activeSubjects.some(item => item.name === subject)) setSubject(activeSubjects[0].name);
  }, [activeSubjects, subject]);
  useEffect(() => {
    if (isApiMode() && gradeOptions.length && !gradeOptions.includes(grade)) setGrade(gradeOptions[0]);
  }, [grade, gradeOptions.join('|')]);

  const changeStudentLevel = (next) => {
    studentFieldsEdited.current = true;
    if (schoolGroupFor(next, educationLevels) !== schoolGroup) {
      setStudentEnrolled(false);
      setApiSchool(null);
    }
    setGuardianConsent(false);
  };

  const handleGradeChange = (next) => {
    if (apiMode && !isTalent) {
      changeStudentLevel(educationLevels.find(level => level.is_selectable !== false && level.name === next));
    }
    setGrade(next);
  };

  const handleSubjectChange = (newSubject) => {
    setSubject(newSubject);
    const talentSelected = isTalentSubject(newSubject, subjects);
    if (apiMode) {
      if (talentSelected && !isTalent) setStudentLevelId(actualLevel?.id || '');
      if (!talentSelected && isTalent && actualLevel) setGrade(actualLevel.name);
      return;
    }
    if (talentSelected && !canonicalPostClassCatalog.talentLevels.includes(grade)) {
      setGrade(canonicalPostClassCatalog.talentLevels[0]);
    } else if (!talentSelected && !canonicalPostClassCatalog.academicGrades.includes(grade)) {
      setGrade(
        canonicalPostClassCatalog.academicGrades.includes('Lớp 8')
          ? 'Lớp 8'
          : canonicalPostClassCatalog.academicGrades[0]
      );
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
      const dateKey = localDateKey(REFERENCE_DATES[dayIndex]);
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

  const previewTitle = title.trim() || `${subject} – ${grade}`;

  const scheduleSlotsSummary = useMemo(() => {
    return weeklySchedule.slots.map((slot) => {
      const end = calculateEndTime(slot.startsAt, sessionDuration);
      return `${DAY_NAMES[slot.weekday]} (${slot.startsAt} – ${end})`;
    });
  }, [weeklySchedule.slots, sessionDuration]);

  const scheduleSummaryLabel = weeklySchedule.slots.length
    ? `${scheduleSlotsSummary.join(' · ')} (${weeklySchedule.slots.length} buổi/tuần · ${sessionDuration} phút/buổi)`
    : 'Chưa chọn lịch học';

  const review = (event) => {
    event.preventDefault();
    if (apiMode && trialLessonRequested) {
      setError('Học thử chưa được API hỗ trợ. Bỏ chọn trước khi đăng lớp.');
      return;
    }
    if (primaryGuard.blocked) {
      setError(COMPLIANCE_BLOCK_MESSAGES.PRIMARY_CURRICULUM_NOT_ALLOWED.message);
      return;
    }
    if (!studentFullName.trim()) {
      setError('Vui lòng nhập họ tên học viên thực tế (hoặc bấm "Điền từ hồ sơ học viên").');
      return;
    }
    if (apiMode ? enrolledStudent && !apiSchool?.id : requiresK12School && !studentSchoolId) {
      setError('Vui lòng chọn trường học viên đang theo học từ danh mục trường.');
      return;
    }
    if (!guardianConsent) {
      setError('Vui lòng xác nhận quyền đại diện hợp pháp, sự tự nguyện học tập và tuân thủ bảo vệ dữ liệu trẻ em (Điều 24 Luật 91/2025/QH15).');
      return;
    }
    if (!subject.trim() || !learningGoal.trim()) {
      setError('Nhập môn học và mục tiêu học tập, không chỉ khoảng trắng.');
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
      setError('Học phí không hợp lệ. Kiểm tra lại trước khi đăng tin.');
      setConfirming(false);
      return;
    }

    let mappedSkillLevelIds = [];
    if (isTalent && skillLevels?.length) {
      const codeMap = {
        'Sơ cấp': ['BASIC', 'INTRO'],
        'Trung cấp': ['INTERMEDIATE'],
        'Cao cấp': ['ADVANCED'],
      };
      const targetCodes = codeMap[grade] || [];
      const matched = skillLevels.find(
        (l) => targetCodes.includes(l.code) || l.name === grade
      );
      if (matched) mappedSkillLevelIds = [matched.id];
    }

    const proposals = generateProposalsFromSlots(weeklySchedule.slots, sessionDuration);
    const scheduleDesc = weeklySchedule.slots.map(weeklySlotLabel).join(' · ');

    const payload = {
      title: previewTitle,
      schedule: weeklySchedule,
      sessionMinutes: sessionDuration,
      skillLevelIds: mappedSkillLevelIds,
      subject: subject.trim(),
      grade,
      format,
      location: format === 'online' ? 'Trực tuyến' : 'Tại nhà',
      address: '',
      scheduleDesc,
      proposals,
      budgetMode: 'fixed',
      budgetAmount: amount,
      minBudget: null,
      maxBudget: null,
      allowNegotiation: false,
      learningGoal: learningGoal.trim(),
      trialLessonRequested,
      ...(apiMode ? {
        studentDeclaration: {
          fullName: studentFullName.trim(),
          ageCategory: studentIsMinor ? 'minor' : 'adult',
          schoolAttendance: enrolledStudent ? 'enrolled' : 'not_enrolled',
          ...(actualLevel ? { educationLevelId: actualLevel.id } : {}),
          ...(enrolledStudent && apiSchool?.id ? { schoolId: apiSchool.id } : {}),
          authorizedToEnroll: guardianConsent,
          voluntaryParticipation: guardianConsent,
          ...(studentIsMinor ? { guardianConsent } : {}),
        },
      } : {
        studentFullName: studentFullName.trim(),
        studentSchoolId: requiresK12School ? studentSchoolId : null,
        studentSchoolName: requiresK12School
          ? selectedStudentSchool?.schoolName || ''
          : studentOtherInstitution.trim() || '',
        guardianConsentConfirmed: guardianConsent,
      }),
    };

    operation.current = classOperation(operation.current, payload);
    submitted.current = true;
    setSubmitting(true);

    try {
      const result = await postClass({ ...payload, operationId: operation.current.id });
      if (result?.error || !result?.postId) {
        setError(result?.error || 'Chưa lưu được tin. Hãy thử lại.');
        submitted.current = false;
        setSubmitting(false);
        setConfirming(false);
        return;
      }
      if (result.ok) trackStagingEvent('class_publish');
      navigate(`/learner/classes/${encodeURIComponent(result.postId)}`);
    } catch {
      setError('Chưa lưu được tin. Hãy thử lại với thông tin hiện tại.');
      submitted.current = false;
      setSubmitting(false);
      setConfirming(false);
    }
  };

  return (
    <div className="public-page public-page--learner learner-flow learner-stitch learner-class-page">
      <LearnerHeader stitch />
      <main id="main-content" tabIndex={-1} className="learner-class-container">
        <Link className="learner-class-back" to="/learner/my-classes">
          <ArrowLeft size={16} /> Lớp học của tôi
        </Link>
        <div className="learner-class-intro">
          <div className="learner-class-intro-content">
            <h1>Đăng tin tìm gia sư &amp; Tạo lớp học mới</h1>
            <p>Chia sẻ nhu cầu học tập, chọn lịch phù hợp và đặt mức học phí cho lớp của bạn.</p>
          </div>
          <TNMIcon name="learner_class_post" size={68} animated className="learner-post-hero-icon" />
        </div>

        <div className="learner-class-layout">
          <form className="learner-post-form" onSubmit={review}>
            {error && <p className="learner-class-error" role="alert">{error}</p>}

            {/* 1. Thông tin lớp học */}
            <section className="learner-class-panel">
              <h2>
                <span className="learner-post-number">1</span>
                <TNMIcon name="post_class" size={24} className="learner-panel-icon" />
                Thông tin lớp học
              </h2>
              <label htmlFor="class-name">Tên lớp học</label>
              <input
                id="class-name"
                value={title}
                onChange={(event) => setTitle(event.target.value)}
                placeholder={previewTitle}
                maxLength={160}
              />
              <p className="learner-post-hint">Đặt tên theo nội dung bạn muốn học.</p>

              <div className="learner-post-two-fields">
                <div>
                  <label htmlFor="class-subject">
                    Môn học cần tìm gia sư <span>*</span>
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

                <div>
                  <label htmlFor="class-grade">
                    {isTalent ? 'Cấp độ học viên' : 'Khối lớp học viên'} <span>*</span>
                  </label>
                  <select
                    id="class-grade"
                    value={grade}
                    onChange={(event) => handleGradeChange(event.target.value)}
                    required
                  >
                    {gradeOptions.map(item => <option key={item} value={item}>{item}</option>)}
                  </select>
                </div>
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

              {primaryGuard.blocked && (
                <div style={{ marginTop: 14 }}>
                  {apiMode
                    ? <p className="learner-post-hint">{COMPLIANCE_BLOCK_MESSAGES.PRIMARY_CURRICULUM_NOT_ALLOWED.message}</p>
                    : <ComplianceBlockBanner code="PRIMARY_CURRICULUM_NOT_ALLOWED" tone="danger" />}
                </div>
              )}

              {/* Thông tin người đăng ký & học viên thực tế */}
              <div style={{ marginTop: 18, display: 'flex', flexDirection: 'column', gap: 14 }}>
                <div className="learner-registrant-strip">
                  <div>
                    <span className="learner-registrant-strip__label">Người đăng ký</span>
                    <strong className="learner-registrant-strip__name">{registrantName}</strong>
                  </div>
                  <button
                    type="button"
                    className="lgc-btn lgc-btn--secondary"
                    onClick={handleAutoFillStudent}
                    data-testid="autofill-student-profile-btn"
                    disabled={apiMode && !savedStudentProfile}
                  >
                    <UserCheck size={15} aria-hidden="true" />
                    <span>Điền từ hồ sơ học viên</span>
                  </button>
                </div>

                <div className="lgc-occ__field">
                  <label htmlFor="learner-student-name">
                    Họ tên học viên thực tế<span className="lgc-occ__req">*</span>
                  </label>
                  <input
                    id="learner-student-name"
                    type="text"
                    className="lgc-occ__input"
                    value={studentFullName}
                    onChange={(event) => {
                      studentFieldsEdited.current = true;
                      setStudentFullName(event.target.value);
                      if (apiMode) setGuardianConsent(false);
                    }}
                    placeholder="VD: Nguyễn Minh An"
                    minLength={apiMode ? 2 : undefined}
                    maxLength={apiMode ? 150 : 120}
                    required
                  />
                </div>

                {apiMode ? <>
                  {isTalent && (
                    <div className="lgc-occ__field">
                      <label htmlFor="learner-actual-level">Lớp hoặc bậc học thực tế</label>
                      <select id="learner-actual-level" value={studentLevelId} onChange={(event) => {
                        const id = event.target.value;
                        changeStudentLevel(educationLevels.find(level => level.id === id));
                        setStudentLevelId(id);
                      }}>
                        <option value="">Không áp dụng</option>
                        {educationLevels.filter(level => level.is_selectable !== false).map(level => (
                          <option key={level.id} value={level.id}>{level.name}</option>
                        ))}
                      </select>
                    </div>
                  )}
                  <label className="lgc-modal__checkbox-row">
                    <input type="checkbox" checked={studentIsMinor} onChange={(event) => {
                      studentFieldsEdited.current = true;
                      setStudentIsMinor(event.target.checked);
                      setGuardianConsent(false);
                    }} />
                    <span>Học viên chưa đủ 18 tuổi</span>
                  </label>
                  {apiSchoolGroups && !requiresK12School && (
                    <label className="lgc-modal__checkbox-row">
                      <input type="checkbox" checked={studentEnrolled} onChange={(event) => {
                        studentFieldsEdited.current = true;
                        setStudentEnrolled(event.target.checked);
                        if (!event.target.checked) setApiSchool(null);
                        setGuardianConsent(false);
                      }} />
                      <span>Học viên đang theo học tại trường hoặc cơ sở giáo dục</span>
                    </label>
                  )}
                  {enrolledStudent && apiSchoolGroups && (
                    <ApiSchoolSelect
                      key={schoolGroup}
                      groups={apiSchoolGroups}
                      value={apiSchool?.id || ''}
                      selectedName={apiSchool?.name}
                      selectionLabel="Chọn trường học viên đang theo học"
                      onChange={id => {
                        studentFieldsEdited.current = true;
                        if (!id) setApiSchool(null);
                        setGuardianConsent(false);
                      }}
                      onSelect={school => {
                        if (school) setApiSchool({ id: school.schoolId, name: school.schoolName });
                      }}
                    />
                  )}
                </> : requiresK12School ? (
                  <div className="lgc-occ__field">
                    <label>
                      Trường học viên đang theo học
                      <span className="lgc-occ__req">*</span>
                    </label>
                    <SchoolTreeSelect
                      allowedGroups={GENERAL_SCHOOL_GROUPS}
                      multiple={false}
                      value={studentSchoolId}
                      onChange={(id) => setStudentSchoolId(id)}
                      ariaLabel="Chọn trường học viên đang theo học"
                    />
                  </div>
                ) : (
                  <div className="lgc-occ__field">
                    <label htmlFor="learner-other-institution">
                      Cơ sở học tập / Công tác (tuỳ chọn)
                    </label>
                    <input
                      id="learner-other-institution"
                      type="text"
                      className="lgc-occ__input"
                      value={studentOtherInstitution}
                      onChange={(e) => setStudentOtherInstitution(e.target.value)}
                      placeholder="VD: Sinh viên năm 2 ĐH Kinh tế / Người đi làm..."
                    />
                  </div>
                )}

                <label className="lgc-modal__checkbox-row" style={{ fontSize: 13 }}>
                  <input
                    type="checkbox"
                    checked={guardianConsent}
                    onChange={(event) => {
                      studentFieldsEdited.current = true;
                      setGuardianConsent(event.target.checked);
                    }}
                    data-testid="learner-guardian-consent-checkbox"
                  />
                  <span>
                    Tôi xác nhận đăng ký cho bản thân hoặc học viên mà tôi có quyền đại diện hợp pháp, bảo đảm sự tự nguyện học tập và quyền riêng tư của học viên.
                    {apiMode && studentIsMinor && ' Tôi xác nhận cha mẹ hoặc người giám hộ đã đồng ý cho học viên tham gia.'}
                  </span>
                </label>
              </div>
            </section>

            {/* 2. Hình thức học tập mong muốn */}
            <section className="learner-class-panel">
              <h2>
                <span className="learner-post-number">2</span>
                <TNMIcon name="classroom_location" size={24} className="learner-panel-icon" />
                Hình thức học tập mong muốn
              </h2>
              <div className="learner-post-formats">
                {canonicalPostClassCatalog.formatOptions.map(({ id: value, label: labelText, description }) => {
                  const Icon = FORMAT_ICONS[value] || Home;
                  return (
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
                  );
                })}
              </div>
              {isApiMode() && format === 'offline' && <LearnerStudyAddress />}
            </section>

            {/* 3. Đặt lịch học */}
            <section className="learner-class-panel">
              <h2>
                <span className="learner-post-number">3</span>
                <TNMIcon name="schedule" size={24} className="learner-panel-icon" />
                Đặt lịch học
              </h2>
              <p>Lịch học lặp lại hàng tuần theo các thứ (T2 – CN). Gia sư sẽ theo dõi thời khóa biểu này để ứng tuyển.</p>

              {scheduleSlotsSummary.length > 0 ? (
                <div className="learner-post-slot-chips">
                  {scheduleSlotsSummary.map((slotText, index) => (
                    <span key={index} className="learner-post-slot-badge">
                      <Clock size={14} /> {slotText}
                    </span>
                  ))}
                </div>
              ) : (
                <p className="learner-post-no-schedule">Chưa chọn buổi học nào trong tuần.</p>
              )}

              <p className="learner-post-hint">
                {weeklySchedule.slots.length > 0
                  ? `${weeklySchedule.slots.length} buổi / tuần · ${sessionDuration} phút / buổi`
                  : 'Vui lòng bấm nút bên dưới để chọn thứ và giờ học.'}
              </p>

              <div className="learner-post-schedule-action">
                <Button
                  type="button"
                  variant="secondary"
                  icon={Calendar}
                  onClick={openScheduleModal}
                >
                  Chỉnh sửa buổi học
                </Button>
              </div>

              <label className="learner-post-checkbox">
                <input
                  type="checkbox"
                  checked={trialLessonRequested}
                  onChange={(event) => setTrialLessonRequested(event.target.checked)}
                />
                <span>Yêu cầu học thử 45 phút (gia sư cần xác nhận)</span>
              </label>
            </section>

            {/* 4. Học phí */}
            <section className="learner-class-panel learner-post-fee-panel">
              <h2>
                <span className="learner-post-number">4</span>
                <TNMIcon name="fixed_price" size={24} className="learner-panel-icon" />
                Học phí
              </h2>
              <p>Bạn quyết định học phí cho mỗi buổi. Gia sư ứng tuyển theo mức phí này.</p>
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
                <span className="learner-post-number">5</span>
                <TNMIcon name="goal_target" size={24} className="learner-panel-icon" />
                Ghi chú cho gia sư &amp; Mục tiêu học tập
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
                placeholder="Kiến thức cần củng cố, mục tiêu và điều bạn mong muốn ở gia sư..."
                required
              />
            </section>

            <div className="learner-post-actions">
              <Link to="/learner/my-classes">Hủy bỏ</Link>
              <Button type="submit" icon={ArrowRight}>
                Tiếp tục: Kiểm tra &amp; Đăng tin
              </Button>
            </div>
          </form>

          {/* Sidebar */}
          <aside className="learner-post-sidebar">
            <section className="learner-class-panel learner-post-preview">
              <div className="learner-post-preview-heading">
                <h2>Bản xem trước tin đăng</h2>
                <span>XEM TRƯỚC</span>
              </div>
              <div className="learner-post-preview-body">
                <span className="learner-post-preview-subject">
                  {subject} · {grade}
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
                    {trialLessonRequested ? 'Có yêu cầu học thử 45 phút' : 'Không yêu cầu học thử'}
                  </li>
                </ul>
                <div className="learner-post-preview-fee">
                  <span>Học Phí</span>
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
                  <strong>Đăng tin tìm gia sư</strong>
                  <span>Tin hợp lệ được hiển thị ngay, không cần Admin duyệt trước.</span>
                </li>
                <li>
                  <strong>Xem hồ sơ ứng tuyển</strong>
                  <span>So sánh thông tin đã có và chọn gia sư phù hợp.</span>
                </li>
                <li>
                  <strong>Xác nhận lịch học</strong>
                  <span>Theo dõi các buổi học được liên kết với lớp.</span>
                </li>
              </ol>
            </section>
          </aside>
        </div>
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
              <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
                <TNMIcon name="schedule" size={42} animated className="learner-modal-icon" />
                <div>
                  <h2 id="learner-schedule-modal-title">Thời khóa biểu học tập</h2>
                  <p>Chọn các buổi học bạn mong muốn trong tuần. Lịch hiển thị theo thứ (T2 – CN).</p>
                </div>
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
                  Xác nhận lịch học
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
                      {DAY_NAMES[slot.weekday]} ({slot.startsAt} – {end})
                      <button
                        type="button"
                        aria-label={`Xóa buổi ${DAY_NAMES[slot.weekday]} lúc ${slot.startsAt}`}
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
                dates={REFERENCE_DATES}
                dayLabels={DAY_LABELS}
                showDates={false}
                showLeadInHour
                blocks={timelineBlocks}
                durationMinutes={draftDuration}
                isStartAvailable={(dateKey, start) => {
                  const dayIdx = REFERENCE_DATES.findIndex((date) => localDateKey(date) === dateKey);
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
                  const dayIdx = REFERENCE_DATES.findIndex((d) => localDateKey(d) === dateKey);
                  if (dayIdx >= 0 && canPlaceWeeklySlot(draftSlots, dayIdx + 1, startMinute, draftDuration)) {
                    const weekday = dayIdx + 1;
                    const startsAt = timeLabel(startMinute);
                    if (!draftSlots.some((s) => s.weekday === weekday && s.startsAt === startsAt)) {
                      setDraftSlots([...draftSlots, { weekday, startsAt }]);
                    }
                  }
                }}
                onTimeClick={({ date, start }) => {
                  const dayIdx = REFERENCE_DATES.findIndex((d) => localDateKey(d) === date);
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
                  const targetDayIdx = REFERENCE_DATES.findIndex((date) => localDateKey(date) === candidate.date);
                  return targetDayIdx >= 0 && canPlaceWeeklySlot(
                    draftSlots, targetDayIdx + 1, candidate.start, draftDuration,
                    original ? { weekday: original.weekday, startsAt: timeLabel(original.start) } : null,
                  );
                }}
                onMove={(blockId, candidate) => {
                  const found = timelineBlocks.find((b) => b.id === blockId);
                  const targetDayIdx = REFERENCE_DATES.findIndex(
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
            <div style={{ display: 'flex', alignItems: 'center', gap: '14px', marginBottom: '14px' }}>
              <TNMIcon name="learner_class_post" size={48} animated />
              <div>
                <h2 id="learner-post-confirm-title" style={{ margin: '0 0 4px' }}>Kiểm tra thông tin trước khi đăng tin</h2>
                <p style={{ margin: 0 }}>Kiểm tra thông tin lớp và khai báo học viên trước khi xác nhận.</p>
              </div>
            </div>
            <dl>
              <div>
                <dt>Tên lớp</dt>
                <dd>{previewTitle}</dd>
              </div>
              <div>
                <dt>Môn &amp; Cấp độ</dt>
                <dd>
                  {subject} · {grade}
                </dd>
              </div>
              {apiMode && <>
                <div>
                  <dt>Người đăng ký</dt>
                  <dd>{registrantName}</dd>
                </div>
                <div>
                  <dt>Học viên</dt>
                  <dd>{studentFullName.trim()}{actualLevel && ` · ${actualLevel.name}`}</dd>
                </div>
                {enrolledStudent && apiSchool?.name && (
                  <div>
                    <dt>Trường học viên</dt>
                    <dd>{apiSchool.name}</dd>
                  </div>
                )}
              </>}
              <div>
                <dt>Hình thức</dt>
                <dd>{format === 'online' ? 'Trực tuyến' : 'Tại nhà (Trực tiếp)'}</dd>
              </div>
              <div>
                <dt>Mục tiêu học tập</dt>
                <dd>{learningGoal.trim()}</dd>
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
                Tôi đã kiểm tra thông tin và xác nhận đăng tin tìm gia sư.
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

      <PublicFooter />
    </div>
  );
}
