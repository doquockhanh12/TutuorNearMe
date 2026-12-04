/**
 * Single Authoritative SSOT Bridge (Zero-Duplication):
 * Imports directly from apps/web/src (read-only) so Mobile and Web share
 * 100% identical demo seed data, 4-week course schedules, escrow/ledger math,
 * and scheduling geometry.
 */
import './clonePolyfill.js';

export {
  canonicalDemoData,
  canonicalCategoryPills,
  canonicalAvailabilityOptions,
  canonicalTutorOfferings,
  canonicalPublicContent,
  canonicalFilterLabels,
  canonicalPostClassCatalog,
  canonicalFourWeekCourses,
  resolveFourWeekCourseStatus,
  computeFirstCourseSessionDate,
  generateFourWeekCourseLessons,
} from '../../../web/src/data/canonicalDemoData.js';

export { demoReferenceData } from '../../../web/src/data/demoReferenceData.js';

export {
  CANONICAL_TUTOR_ID,
  START_MINUTES,
  END_MINUTES,
  timetableDays,
  normalizeSessionMinutes,
  timeLabel,
  localDateKey,
  weekDates,
  shortDate,
  proposalLabel,
  latestAllowedStart,
  overlaps,
  containsRange,
  normalizeRanges,
  mergeAdjacentRanges,
  getBookableRanges,
  isValidAvailability,
  isValidProposal,
  isFutureSession,
  selectPublicTutorSchedule,
  availabilityLabels,
  rangesSummary,
  proposedLessons,
} from '../../../web/src/data/tutorSchedule.js';

export {
  feeBounds,
  formatFee,
  filterTutorClasses,
} from '../../../web/src/data/tutorClassSearch.js';

export {
  DOMAIN_STORAGE_KEY,
  createDemoState,
  restoreDemoState,
  requestIsCompleted,
  addLearnerRequest,
  updateLearnerRequest,
  decideRequest,
  completeDomainLesson,
  markNotificationRead,
  markAllNotificationsRead,
  depositToWallet,
  requestWalletWithdrawal,
  createClassPost,
  updateClassPostStatus,
  submitTutorProposal,
  selectTutorProposal,
  recordSafetyEvent,
  triggerLessonSOS,
  cancelDomainLessonWithPenalty,
  markDomainLearnerNoShow,
  submitTutorReviewOfLearner,
  selectClassFourWeekSummary,
  selectFourWeekCourses,
  createDomainOffering,
  deleteDomainOffering,
  updateDomainOffering,
} from '../../../web/src/features/domain/demoDomain.js';

export {
  profileForTutor,
  accountForTutor,
  linkedEscrow,
  settleEscrow,
  selectTutorTier,
} from '../../../web/src/features/domain/commerce.js';

export {
  saveVerificationDocuments,
  saveLearningRecord,
  submitLessonReview,
  submitHomework,
  withdrawDomainProposal,
  renewDomainLesson,
  rescheduleDomainLesson,
  reportSuspiciousClass,
  createLessonHomework,
  submitLessonHomeworkAssignment,
  gradeLessonHomeworkSubmission,
  checkInLessonSafety,
} from '../../../web/src/features/domain/learning.js';

export {
  submitAppeal,
  submitAppealEvidence,
  appealLabels,
  appealTones,
  appealReasons,
  accountHistory,
  issueTargetId,
} from '../../../web/src/features/domain/appeals.js';

export {
  eligibleIncomeLessons,
  lastCalendarMonths,
  monthlyIncome,
  selectTutorIncome,
} from '../../../web/src/features/domain/incomeSelectors.js';

export {
  requestStatusMetadata,
  requestLabel,
  requestTone,
} from '../../../web/src/features/domain/statusMetadata.js';

export {
  walletSpendTier,
  tutorIncomeTier,
  learnerWalletMetrics,
} from '../../../web/src/features/learner/workspaceMetrics.js';

export {
  TIMELINE_START,
  TIMELINE_END,
  COLLAPSED_HOUR_HEIGHT,
  EXPANDED_HOUR_HEIGHT,
  minuteToY,
  yToMinute,
  minuteSnap,
  layoutDayBlocks,
} from '../../../web/src/features/scheduling/timelineGeometry.js';

export {
  weekdays,
  emptyWeeklySchedule,
  canScheduleSession,
  canPlaceWeeklySlot,
  weeklyScheduleError,
  weeklySlotLabel,
} from '../../../web/src/features/scheduling/weeklySchedule.js';

export {
  TUTOR_OCCUPATION_TYPES,
  GENERAL_SCHOOL_GROUPS,
  HIGHER_ED_GROUPS,
  SCHOOL_TREE_GROUPS,
  SCHOOL_CATALOG_NODES,
  findSchoolById,
  resolveCanonicalSchoolId,
  getSchoolTreeByGroups,
  isAdultAtVietnamDate,
  validateTutorOccupationProfile,
  ARTS_SPORTS_SKILLS_KEYWORDS,
  classifySubjectCurriculum,
  isPrimaryGradeLabel,
  evaluatePrimaryCurriculumGuard,
  isK12GeneralStudentGrade,
  detectSchoolConflict,
  detectSameSubjectOrUidConflict,
} from '../../../web/src/data/schoolCatalog.js';

export {
  LEGAL_BASELINE_DATE,
  POLICY_VERSIONS,
  DATA_COLLECTION_NOTICE,
  EDUCATION_LAW_REFS,
  COMPLIANCE_BLOCK_MESSAGES,
  TERMS_OF_SERVICE_ARTICLES,
  TERMS_CHECKBOX_LABEL,
  PLATFORM_POLICY_SECTIONS,
  REWARDS_V2_ARTICLES,
  OFFICIAL_LEGAL_DOCUMENTS,
  buildTutorCommitmentDocument,
  buildLearnerCommitmentDocument,
} from '../../../web/src/data/legalPolicyDocuments.js';

export {
  REQUIRED_QUALIFIED_WEEKS,
  REWARD_CAP_MINOR,
  CHARITY_FUND_NAME,
  ANNUAL_REVIEW_DAYS,
  LOCKED_REWARD_MESSAGE,
  CELEBRATION_THANK_YOU_MESSAGE,
  RANK_META,
  RANK_PROGRESSION_STEPS,
  roundHalfUpBps,
  formatBpsPercent,
  nextAnnualRewardReviewDate,
  summarizeCharityFundPool,
  getTutorRewardPool,
  computeRewardPoolSummary,
  claimTutorRewardCycleState,
} from '../../../web/src/features/tutor/tutorRewardsModel.js';

import { evaluatePasswordStrength as _evaluatePasswordStrength } from '../../../web/src/components/passwordStrengthUtils.js';

export function evaluatePasswordStrength(value, minLength = 8) {
  const pw = String(value ?? '');
  const base = _evaluatePasswordStrength(pw, minLength);
  const ok =
    pw.length >= minLength &&
    /[A-Z]/.test(pw) &&
    /[a-z]/.test(pw) &&
    /\d/.test(pw);
  return { ...base, ok };
}
export { sanitizeOtpDigits } from '../../../web/src/components/otpInputUtils.js';
export {
  ICON_CATALOG,
  ICON_REGISTRY,
  getTNMIcon,
  listTNMIcons,
} from '../../../web/src/design-system/iconRegistry.js';
