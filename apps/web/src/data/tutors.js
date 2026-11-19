import { canonicalAvailabilityOptions, canonicalDemoData, canonicalFilterLabels } from './canonicalDemoData.js';

// Read-only seed projection; live screens use the domain selectors.
export const tutors = canonicalDemoData.tutorProfiles;
export const subjectOptions = [
  canonicalFilterLabels.allSubjects,
  ...new Set(tutors.flatMap((tutor) => tutor.subjects)),
];
export const locationOptions = [
  canonicalFilterLabels.allLocations,
  ...new Set(tutors.map((tutor) => tutor.location).filter(Boolean)),
];
export const availabilityOptions = canonicalAvailabilityOptions;
