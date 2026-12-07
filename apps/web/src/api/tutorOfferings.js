import { isApiMode } from './mode.js';
import { offeringView, tutorPages } from './tutor.js';
import { apiClient } from './client.js';

// API client module for Tutor Offerings (Rule D-07)
// Backend Endpoints: GET /api/tutors/me/offerings, POST /api/tutors/me/offerings,
// GET/PATCH /api/tutors/me/offerings/{offeringId}, POST /api/tutors/me/offerings/{offeringId}/publish|archive

const pendingCreates = new Map();
const offeringInput = payload => ({
  title: payload.title,
  description: payload.description || '',
  disciplineId: payload.disciplineId || payload.subjectId,
  sessionMinutes: Number(payload.sessionMinutes),
  formats: payload.formats || payload.teachingFormats,
  educationLevelIds: payload.educationLevelIds || [],
  skillLevelIds: payload.skillLevelIds || [],
  ...(payload.schedule ? { schedule: payload.schedule } : {}),
});

export async function fetchTutorOffering(id) {
  const detail = await apiClient(`/api/tutors/me/offerings/${encodeURIComponent(id)}`, { cache: 'no-store' });
  return detail.ok ? { ...detail, data: offeringView(detail.data) } : detail;
}

const detailAfter = async (id, result) => {
  if (!result.ok) return result;
  return fetchTutorOffering(id);
};

const DEMO_OFFERINGS_KEY = 'tnm.tutorOfferings.v1';

function getLocalOfferings() {
  try {
    const raw = localStorage.getItem(DEMO_OFFERINGS_KEY);
    if (raw) return JSON.parse(raw);
  } catch {
    // ignore
  }
  return [
    {
      id: 'offering-math-1',
      subjectId: 'sub-toan',
      subjectName: 'Toán học',
      title: 'Toán THCS & Luyện thi vào 10',
      description: 'Củng cố kiến thức đại số và hình học, rèn luyện kỹ năng giải đề thi vào trường chuyên/công lập.',
      sessionMinutes: 90,
      feePerSessionMinor: 220000,
      teachingFormats: ['ONLINE', 'STUDENT_HOME'],
      educationLevelIds: ['level-thcs'],
      published: true,
      createdAt: '2026-09-15T08:00:00Z',
    },
    {
      id: 'offering-phys-1',
      subjectId: 'sub-ly',
      subjectName: 'Vật lý',
      title: 'Vật lý 10 - Chương trình mới',
      description: 'Bám sát SGK Chân trời sáng tạo/Kết nối tri thức, tập trung cơ học và điện học cơ bản.',
      sessionMinutes: 90,
      feePerSessionMinor: 200000,
      teachingFormats: ['ONLINE', 'TUTOR_HOME'],
      educationLevelIds: ['level-thpt'],
      published: true,
      createdAt: '2026-09-20T10:00:00Z',
    },
    {
      id: 'offering-eng-1',
      subjectId: 'sub-anh',
      subjectName: 'Tiếng Anh',
      title: 'Luyện thi chứng chỉ IELTS 6.5+',
      description: 'Chiến thuật Reading & Writing chuyên sâu, sửa bài chi tiết theo rubric chấm điểm thực tế.',
      sessionMinutes: 45,
      feePerSessionMinor: 220000,
      teachingFormats: ['ONLINE'],
      educationLevelIds: ['level-thpt', 'level-daihoc'],
      published: true,
      createdAt: '2026-10-01T14:00:00Z',
    },
  ];
}

function saveLocalOfferings(offerings) {
  try {
    localStorage.setItem(DEMO_OFFERINGS_KEY, JSON.stringify(offerings));
  } catch {
    // ignore
  }
}

export async function fetchTutorOfferings(params = {}) {
  if (isApiMode()) {
    const result = await tutorPages('/api/tutors/me/offerings', params);
    return result.ok ? { ...result, data: result.data.map(offeringView) } : result;
  }
  const result = await apiClient('/api/tutors/me/offerings');
  if (result.ok && Array.isArray(result.data)) {
    return { ok: true, data: result.data, source: 'API' };
  }
  return { ok: true, data: getLocalOfferings(), source: 'DEMO' };
}

export async function createTutorOffering(payload) {
  if (isApiMode()) {
    const body = {
      ...offeringInput(payload),
      feePerSessionMinor: String(payload.feePerSessionMinor),
      status: payload.published ? 'active' : 'draft',
    };
    const key = JSON.stringify(body);
    if (!pendingCreates.has(key)) pendingCreates.set(key, payload.operationId || crypto.randomUUID());
    const result = await apiClient('/api/tutors/me/offerings', {
      method: 'POST',
      body: { ...body, operationId: pendingCreates.get(key) },
    });
    if (result.ok) pendingCreates.delete(key);
    return result.ok ? detailAfter(result.data.id, result) : result;
  }
  const result = await apiClient('/api/tutors/me/offerings', {
    method: 'POST',
    body: payload,
  });
  if (result.ok && result.data) {
    return { ok: true, data: result.data, source: 'API' };
  }
  const offerings = getLocalOfferings();
  const newOffering = {
    id: `offering-${Date.now()}`,
    ...payload,
    published: payload.published ?? true,
    createdAt: new Date().toISOString(),
  };
  offerings.unshift(newOffering);
  saveLocalOfferings(offerings);
  return { ok: true, data: newOffering, source: 'DEMO' };
}

export async function updateTutorOffering(offeringId, payload) {
  if (isApiMode()) {
    const encoded = encodeURIComponent(offeringId);
    if ('published' in payload) {
      return detailAfter(offeringId, await apiClient(`/api/tutors/me/offerings/${encoded}/${payload.published ? 'publish' : 'archive'}`, { method: 'POST', body: {} }));
    }
    return detailAfter(offeringId, await apiClient(`/api/tutors/me/offerings/${encoded}`, { method: 'PATCH', body: offeringInput(payload) }));
  }
  const result = await apiClient(`/api/tutors/me/offerings/${encodeURIComponent(offeringId)}`, {
    method: 'PATCH',
    body: payload,
  });
  if (result.ok && result.data) {
    return { ok: true, data: result.data, source: 'API' };
  }
  const offerings = getLocalOfferings();
  const index = offerings.findIndex(o => o.id === offeringId);
  if (index !== -1) {
    offerings[index] = { ...offerings[index], ...payload, updatedAt: new Date().toISOString() };
    saveLocalOfferings(offerings);
    return { ok: true, data: offerings[index], source: 'DEMO' };
  }
  return { ok: false, error: 'Không tìm thấy gói môn dạy để cập nhật' };
}

export async function deleteTutorOffering(offeringId) {
  if (isApiMode()) {
    return apiClient(`/api/tutors/me/offerings/${encodeURIComponent(offeringId)}/archive`, { method: 'POST', body: {} });
  }
  const result = await apiClient(`/api/tutors/me/offerings/${encodeURIComponent(offeringId)}/archive`, {
    method: 'POST',
    body: {},
  });
  if (result.ok) {
    return { ok: true, source: 'API' };
  }
  const offerings = getLocalOfferings().filter(o => o.id !== offeringId);
  saveLocalOfferings(offerings);
  return { ok: true, source: 'DEMO' };
}
