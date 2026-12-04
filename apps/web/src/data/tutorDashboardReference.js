import { canonicalDemoData, tutorDashboardScheduleReference } from './canonicalDemoData.js';
import { selectTutorIncome } from '../features/domain/incomeSelectors.js';

const formatVnd = (value) => `${new Intl.NumberFormat('vi-VN').format(value)}đ`;

const tutor = canonicalDemoData.tutorProfiles.find(
  (t) => t.accountId === tutorDashboardScheduleReference.primaryTutorAccountId
);
const octoberIncome = selectTutorIncome(
  canonicalDemoData.historicalLessons,
  tutor?.id || tutorDashboardScheduleReference.primaryTutorProfileId,
  new Date(tutorDashboardScheduleReference.reportReferenceIso)
);

export const dashboardProfile = {
  name: tutor.name,
  initials: tutor.initials,
  city: tutor.location,
  subjects: tutor.subjects.join(', '),
  area: tutor.location,
  fee: `${formatVnd(tutor.price)}/buổi`,
  rating: tutor.rating,
  reviewCount: tutor.reviews,
  completion: tutorDashboardScheduleReference.completionPercent,
};

export const dashboardRequests = canonicalDemoData.requests.filter((r) =>
  r.id.startsWith(tutorDashboardScheduleReference.dashboardRequestPrefix)
);

export const dashboardIncome = {
  total: formatVnd(octoberIncome.currentMonth.total),
  month: tutorDashboardScheduleReference.reportMonthLabel,
  items: octoberIncome.currentMonth.lessons.map((lesson) => {
    const [, mm = '', dd = ''] = String(lesson.date || '').split('-');
    return {
      date: `${dd}/${mm}`,
      subject: lesson.level ? `${lesson.subject} - ${lesson.level}` : lesson.subject,
      amount: formatVnd(lesson.sessionFee || 0),
    };
  }),
};

export const scheduleDays = tutorDashboardScheduleReference.scheduleDays;
export const schedulePeriods = tutorDashboardScheduleReference.schedulePeriods;
export const initialScheduleChecks = tutorDashboardScheduleReference.initialScheduleChecks;
export const scheduledCells = tutorDashboardScheduleReference.scheduledCells;
