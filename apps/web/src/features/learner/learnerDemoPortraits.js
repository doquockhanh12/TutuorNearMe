import { canonicalDemoData, portraitTutorIds } from '../../data/canonicalDemoData.js';

// Cached copies of the existing mock photos; these do not establish tutor identity.
export const learnerDemoPortraits = Object.fromEntries(
  portraitTutorIds.map((id) => {
    const profile = canonicalDemoData.tutorProfiles.find((item) => item.id === id);
    return [id, profile?.image];
  })
);
