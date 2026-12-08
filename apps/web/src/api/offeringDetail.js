import { learnerRead, formatName, displayMoneyNumber } from './learner.js';
import { apiClient } from './client.js';

export async function loadOfferingDetail(tutorId, offeringId) {
  return mapOfferingDetail(await learnerRead(`/tutors/${encodeURIComponent(tutorId)}/offerings/${encodeURIComponent(offeringId)}`));
}

export function reportOffering(tutorId, offeringId, body) {
  return apiClient(`/api/tutors/${encodeURIComponent(tutorId)}/offerings/${encodeURIComponent(offeringId)}/reports`, {
    method: 'POST',
    body,
  });
}

export function mapOfferingDetail(row) {
  const offering = { id: row.id, title: row.title, description: row.description, disciplineId: row.discipline.id,
    subject: row.discipline.name, levels: row.educationLevels.map(level => level.name),
    formats: row.formats.map(formatName), sessionMinutes: row.sessionMinutes,
    feePerSessionMinor: row.feePerSessionMinor, currency: row.currency, schedule: row.schedule,
    topics: row.topics, skillLevels: row.skillLevels, minAge: row.minAge, maxAge: row.maxAge, publicRevision: row.publicRevision };
  const tutor = row.tutor;
  return { id: tutor.id, name: tutor.displayName, initials: tutor.displayName.split(' ').slice(-2).map(word => word[0]).join(''),
    publicSlug: tutor.publicSlug, intro: tutor.bio || '', university: tutor.university || '', major: tutor.major || '',
    approach: tutor.teachingApproach || '', teachingApproach: tutor.teachingApproach || '',
    experience: tutor.experienceMonths ? `${tutor.experienceMonths} tháng kinh nghiệm` : '',
    rating: tutor.rating.average, reviews: tutor.rating.count,
    ratingSummary: { averageRating: tutor.rating.average, reviewCount: tutor.rating.count, hasReviews: tutor.rating.count > 0 },
    subjects: [offering.subject], levels: offering.levels, formats: offering.formats,
    price: displayMoneyNumber(row.feePerSessionMinor), sessionMinutes: row.sessionMinutes,
    offerings: [offering], selectedOffering: offering, schedule: row.schedule,
    areas: [], location: '', image: null, moderationStatus: 'approved', apiRecord: true };
}
