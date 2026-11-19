import { canonicalDemoData, canonicalPostClassCatalog } from './canonicalDemoData.js';

export const weekDays = canonicalPostClassCatalog.weekDaysFull;
export const teachingLevels = canonicalDemoData.teachingLevels;
const hour = (time) => time.replace(':00', 'h').replace(':', 'h');
export const scheduleRange = (slot) => `${hour(slot.start)}–${hour(slot.end)}`;
export const tutorHours = (tutor) => [...new Set(tutor.schedule.map(scheduleRange))].join(' · ');

// Additional fictional profile content for the interactive demo.
export const tutorProfiles = Object.fromEntries(
  canonicalDemoData.tutorProfiles.map((profile) => [profile.id, profile])
);

export const profileReviews = canonicalDemoData.reviews;
