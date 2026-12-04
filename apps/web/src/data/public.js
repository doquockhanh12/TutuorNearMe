import { canonicalDemoData, canonicalPublicContent } from './canonicalDemoData.js';

export const photo = canonicalPublicContent.photo;

export const publicContent = canonicalPublicContent;

export const publicTutors = canonicalDemoData.tutorProfiles
  .filter((tutor) => (tutor.moderationStatus || 'approved') === 'approved')
  .map((tutor) => ({
    id: tutor.id,
    name: tutor.name,
    subject: tutor.subjects[0],
    area: tutor.location,
    time: tutor.availability[0],
    fee: tutor.price,
    rating: tutor.rating,
    reviews: tutor.reviews,
    university: tutor.university,
    initials: tutor.initials,
    tone: tutor.avatarTone,
    image: tutor.image,
    bio: tutor.intro,
    verified: tutor.verified,
  }));

export const publicRequests = canonicalPublicContent.publicRequests;

export const money = (value) => new Intl.NumberFormat('vi-VN').format(value);
