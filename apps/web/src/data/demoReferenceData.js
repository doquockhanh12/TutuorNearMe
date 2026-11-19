import { canonicalDemoData } from './canonicalDemoData.js';

function deepFreeze(value) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.values(value).forEach(deepFreeze);
    Object.freeze(value);
  }
  return value;
}

export const demoReferenceData = deepFreeze({
  accounts: canonicalDemoData.accounts,
  users: canonicalDemoData.users,
  learnerProfiles: canonicalDemoData.learnerProfiles,
  tutorProfiles: canonicalDemoData.tutorProfiles,
  tutorOfferings: canonicalDemoData.tutorOfferings,
  requests: canonicalDemoData.requests,
  lessonTemplates: canonicalDemoData.lessonTemplates,
  scheduledLessons: canonicalDemoData.scheduledLessons,
  historicalLessons: canonicalDemoData.historicalLessons,
  reviews: canonicalDemoData.reviews,
  subjects: canonicalDemoData.registrationSubjectNames,
  teachingLevels: canonicalDemoData.teachingLevels,
  locations: canonicalDemoData.legacyLocationNames,
  providerPayloads: canonicalDemoData.providerPayloads,
  legacyRequestProposals: canonicalDemoData.legacyRequestProposals,
  legacyTutorProfileDefaults: canonicalDemoData.legacyTutorProfileDefaults,
  issues: canonicalDemoData.issues,
  appeals: canonicalDemoData.appeals,
});
