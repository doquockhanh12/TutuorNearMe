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
