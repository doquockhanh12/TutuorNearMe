import { apiClient } from './client.js';

const SCHOOLS_BASE = '/api/admin/catalog/schools';
const EDUCATION_CONTENT_BASE = '/api/admin/catalog/education-content';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const UUID_V4_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export const SCHOOL_LEVEL_OPTIONS = Object.freeze([
  { id: 'PRIMARY', label: 'Tiểu học', category: 'general' },
  { id: 'LOWER_SECONDARY', label: 'Trung học cơ sở', category: 'general' },
  { id: 'UPPER_SECONDARY', label: 'Trung học phổ thông', category: 'general' },
  { id: 'UNIVERSITY', label: 'Đại học', category: 'higher_ed' },
  { id: 'COLLEGE', label: 'Cao đẳng', category: 'higher_ed' },
]);

export const SCHOOL_LEVEL_IDS = Object.freeze(SCHOOL_LEVEL_OPTIONS.map((item) => item.id));
export const GENERAL_SCHOOL_LEVEL_IDS = Object.freeze(['PRIMARY', 'LOWER_SECONDARY', 'UPPER_SECONDARY']);
export const HIGHER_ED_SCHOOL_LEVEL_IDS = Object.freeze(['UNIVERSITY', 'COLLEGE']);

export const SCHOOL_TYPE_OPTIONS = Object.freeze([
  { id: 'PUBLIC', label: 'Công lập' },
  { id: 'PRIVATE', label: 'Tư thục / Ngoài công lập' },
]);

export const SCHOOL_TYPE_IDS = Object.freeze(SCHOOL_TYPE_OPTIONS.map((item) => item.id));

export const SCHOOL_STATUS_OPTIONS = Object.freeze([
  { id: '', label: 'Tất cả cơ sở' },
  { id: 'active', label: 'Đang hoạt động' },
  { id: 'archived', label: 'Đã lưu trữ / Sáp nhập' },
]);

export const EDUCATION_CONTENT_CLASSIFICATIONS = Object.freeze([
  { id: 'general_curriculum', label: 'Chương trình phổ thông', tone: 'neutral' },
  { id: 'arts', label: 'Nghệ thuật', tone: 'info' },
  { id: 'sports', label: 'Thể dục thể thao', tone: 'info' },
  { id: 'life_skills', label: 'Kỹ năng sống', tone: 'info' },
  { id: 'other_permitted', label: 'Nội dung được phép khác', tone: 'success' },
]);

export const EDUCATION_CONTENT_CLASSIFICATION_IDS = Object.freeze(
  EDUCATION_CONTENT_CLASSIFICATIONS.map((item) => item.id),
);

const schoolLevelLabelById = new Map(SCHOOL_LEVEL_OPTIONS.map((item) => [item.id, item.label]));
const schoolTypeLabelById = new Map(SCHOOL_TYPE_OPTIONS.map((item) => [item.id, item.label]));
const classificationById = new Map(EDUCATION_CONTENT_CLASSIFICATIONS.map((item) => [item.id, item]));

export function schoolLevelLabel(level, serverGroups = null) {
  if (Array.isArray(serverGroups)) {
    const matched = serverGroups.find((group) => group?.id === level && typeof group?.name === 'string');
    if (matched) return matched.name;
  }
  return schoolLevelLabelById.get(level) || 'Chưa xác định';
}

export function schoolTypeLabel(schoolType) {
  return schoolTypeLabelById.get(schoolType) || 'Chưa xác định';
}

export function schoolStatusLabel(status) {
  if (status === 'active') return 'Đang hoạt động';
  if (status === 'archived') return 'Đã lưu trữ';
  return 'Chưa xác định';
}

export function educationClassificationMeta(classification) {
  if (!classification) {
    return { id: null, label: 'Chưa phân loại', tone: 'warning' };
  }
  return classificationById.get(classification) || { id: null, label: 'Chưa xác định', tone: 'neutral' };
}

export function isUuid(value) {
  return typeof value === 'string' && UUID_PATTERN.test(value.trim());
}

export function isUuidV4(value) {
  return typeof value === 'string' && UUID_V4_PATTERN.test(value.trim());
}

export function isValidHttpsUrl(value, { disallowAuth = false } = {}) {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 2048) return false;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' || !parsed.hostname) return false;
    if (!parsed.hostname.includes('.')) return false;
    if (disallowAuth && (parsed.username || parsed.password)) return false;
    return true;
  } catch {
    return false;
  }
}

export function safeHttpsHostname(value) {
  if (!isValidHttpsUrl(value)) return '';
  try {
    return new URL(value.trim()).hostname;
  } catch {
    return '';
  }
}

export function isValidAdminReason(value) {
  if (typeof value !== 'string') return false;
  const len = value.trim().length;
  return len >= 10 && len <= 500;
}

export function normalizeSchoolLevels(levels) {
  if (!Array.isArray(levels)) return [];
  const seen = new Set();
  const normalized = [];
  for (const level of levels) {
    if (SCHOOL_LEVEL_IDS.includes(level) && !seen.has(level)) {
      seen.add(level);
      normalized.push(level);
    }
  }
  return normalized;
}

export function hasMixedSchoolLevelCategories(levels) {
  const normalized = normalizeSchoolLevels(levels);
  const hasGeneral = normalized.some((id) => GENERAL_SCHOOL_LEVEL_IDS.includes(id));
  const hasHigherEd = normalized.some((id) => HIGHER_ED_SCHOOL_LEVEL_IDS.includes(id));
  return hasGeneral && hasHigherEd;
}

export function isValidSchoolRevision(revision) {
  return Number.isInteger(revision) && revision >= 1 && revision <= 2147483647;
}

export function isValidEducationRevision(revision) {
  return Number.isInteger(revision) && revision >= 0 && revision <= 2147483646;
}

function clientValidationError(code, error) {
  return Promise.resolve({ ok: false, status: 400, code, error });
}

export function listAdminSchools(query = {}, options = {}) {
  const params = new URLSearchParams();
  const page = Number.isInteger(query.page) && query.page >= 1 && query.page <= 10000 ? query.page : 1;
  const limit = Number.isInteger(query.limit) && query.limit >= 1 && query.limit <= 50 ? query.limit : 20;
  params.set('page', String(page));
  params.set('limit', String(limit));

  if (query.group && SCHOOL_LEVEL_IDS.includes(query.group)) {
    params.set('group', query.group);
  }
  if (query.status === 'active' || query.status === 'archived') {
    params.set('status', query.status);
  }
  if (typeof query.administrativeArea === 'string') {
    const area = query.administrativeArea.trim();
    if (area.length >= 1 && area.length <= 160) params.set('administrativeArea', area);
  }
  if (typeof query.q === 'string') {
    const search = query.q.trim();
    if (search.length >= 1 && search.length <= 120) params.set('q', search);
  }
  if (isUuid(query.schoolId)) {
    params.set('schoolId', query.schoolId.trim());
  }

  return apiClient(`${SCHOOLS_BASE}?${params.toString()}`, {
    cache: 'no-store',
    ...(options.signal ? { signal: options.signal } : {}),
  });
}

export function createAdminSchool(input = {}) {
  if (!isUuidV4(input.operationId)) {
    return clientValidationError('INVALID_OPERATION_ID', 'Thiếu mã thao tác hợp lệ để gửi yêu cầu.');
  }
  const reason = typeof input.reason === 'string' ? input.reason.trim() : '';
  if (!isValidAdminReason(reason)) {
    return clientValidationError('INVALID_REASON', 'Lý do thực hiện cần có độ dài từ 10 đến 500 ký tự.');
  }
  const schoolName = typeof input.schoolName === 'string' ? input.schoolName.trim() : '';
  if (schoolName.length < 1 || schoolName.length > 250) {
    return clientValidationError('INVALID_SCHOOL_NAME', 'Tên cơ sở giáo dục cần có từ 1 đến 250 ký tự.');
  }
  const schoolLevels = normalizeSchoolLevels(input.schoolLevels);
  if (schoolLevels.length < 1 || schoolLevels.length > 3) {
    return clientValidationError('INVALID_SCHOOL_LEVELS', 'Vui lòng chọn từ 1 đến 3 cấp học hoặc loại cơ sở hợp lệ.');
  }
  if (!SCHOOL_TYPE_IDS.includes(input.schoolType)) {
    return clientValidationError('INVALID_SCHOOL_TYPE', 'Vui lòng chọn loại hình cơ sở hợp lệ.');
  }
  const administrativeArea = typeof input.administrativeArea === 'string' ? input.administrativeArea.trim() : '';
  if (administrativeArea.length < 1 || administrativeArea.length > 160) {
    return clientValidationError('INVALID_ADMINISTRATIVE_AREA', 'Địa bàn hành chính cần có từ 1 đến 160 ký tự.');
  }
  const sourceRef = typeof input.sourceRef === 'string' ? input.sourceRef.trim() : '';
  if (!isValidHttpsUrl(sourceRef, { disallowAuth: true })) {
    return clientValidationError('INVALID_SOURCE_REF', 'Liên kết nguồn chính thức phải bắt đầu bằng https:// và không chứa thông tin đăng nhập.');
  }

  const body = {
    operationId: input.operationId.trim(),
    reason,
    schoolName,
    schoolLevels,
    schoolType: input.schoolType,
    administrativeArea,
    sourceRef,
  };

  if (input.schoolCode !== undefined && input.schoolCode !== null) {
    const schoolCode = typeof input.schoolCode === 'string' ? input.schoolCode.trim() : '';
    if (schoolCode.length > 80) {
      return clientValidationError('INVALID_SCHOOL_CODE', 'Mã trường tối đa 80 ký tự.');
    }
    if (schoolCode.length > 0) {
      body.schoolCode = schoolCode;
    }
  }

  return apiClient(SCHOOLS_BASE, {
    method: 'POST',
    cache: 'no-store',
    body,
  });
}

export function updateAdminSchool(schoolId, input = {}) {
  if (!isUuid(schoolId)) {
    return clientValidationError('INVALID_SCHOOL_ID', 'Cơ sở giáo dục được chọn không hợp lệ.');
  }
  if (!isUuidV4(input.operationId)) {
    return clientValidationError('INVALID_OPERATION_ID', 'Thiếu mã thao tác hợp lệ để gửi yêu cầu.');
  }
  const reason = typeof input.reason === 'string' ? input.reason.trim() : '';
  if (!isValidAdminReason(reason)) {
    return clientValidationError('INVALID_REASON', 'Lý do cập nhật cần có độ dài từ 10 đến 500 ký tự.');
  }
  if (!isValidSchoolRevision(input.expectedRevision)) {
    return clientValidationError('INVALID_REVISION', 'Thiếu thông tin phiên bản hợp lệ. Hãy tải lại danh sách.');
  }

  const body = {
    operationId: input.operationId.trim(),
    reason,
    expectedRevision: input.expectedRevision,
  };

  if ('schoolCode' in input) {
    if (input.schoolCode === null || input.schoolCode === '') {
      body.schoolCode = null;
    } else if (typeof input.schoolCode === 'string') {
      const code = input.schoolCode.trim();
      if (code.length > 80) {
        return clientValidationError('INVALID_SCHOOL_CODE', 'Mã trường tối đa 80 ký tự.');
      }
      body.schoolCode = code || null;
    } else {
      return clientValidationError('INVALID_SCHOOL_CODE', 'Mã trường không hợp lệ.');
    }
  }

  if (input.schoolName !== undefined) {
    const schoolName = typeof input.schoolName === 'string' ? input.schoolName.trim() : '';
    if (schoolName.length < 1 || schoolName.length > 250) {
      return clientValidationError('INVALID_SCHOOL_NAME', 'Tên cơ sở giáo dục cần có từ 1 đến 250 ký tự.');
    }
    body.schoolName = schoolName;
  }

  if (input.schoolLevels !== undefined) {
    const schoolLevels = normalizeSchoolLevels(input.schoolLevels);
    if (schoolLevels.length < 1 || schoolLevels.length > 3) {
      return clientValidationError('INVALID_SCHOOL_LEVELS', 'Vui lòng chọn từ 1 đến 3 cấp học hoặc loại cơ sở hợp lệ.');
    }
    body.schoolLevels = schoolLevels;
  }

  if (input.schoolType !== undefined) {
    if (!SCHOOL_TYPE_IDS.includes(input.schoolType)) {
      return clientValidationError('INVALID_SCHOOL_TYPE', 'Vui lòng chọn loại hình cơ sở hợp lệ.');
    }
    body.schoolType = input.schoolType;
  }

  if (input.administrativeArea !== undefined) {
    const administrativeArea = typeof input.administrativeArea === 'string' ? input.administrativeArea.trim() : '';
    if (administrativeArea.length < 1 || administrativeArea.length > 160) {
      return clientValidationError('INVALID_ADMINISTRATIVE_AREA', 'Địa bàn hành chính cần có từ 1 đến 160 ký tự.');
    }
    body.administrativeArea = administrativeArea;
  }

  if (input.sourceRef !== undefined) {
    const sourceRef = typeof input.sourceRef === 'string' ? input.sourceRef.trim() : '';
    if (!isValidHttpsUrl(sourceRef, { disallowAuth: true })) {
      return clientValidationError('INVALID_SOURCE_REF', 'Liên kết nguồn chính thức phải bắt đầu bằng https:// và không chứa thông tin đăng nhập.');
    }
    body.sourceRef = sourceRef;
  }

  return apiClient(`${SCHOOLS_BASE}/${encodeURIComponent(schoolId.trim())}`, {
    method: 'PATCH',
    cache: 'no-store',
    body,
  });
}

export function archiveAdminSchool(schoolId, input = {}) {
  if (!isUuid(schoolId)) {
    return clientValidationError('INVALID_SCHOOL_ID', 'Cơ sở giáo dục được chọn không hợp lệ.');
  }
  if (!isUuidV4(input.operationId)) {
    return clientValidationError('INVALID_OPERATION_ID', 'Thiếu mã thao tác hợp lệ để gửi yêu cầu.');
  }
  const reason = typeof input.reason === 'string' ? input.reason.trim() : '';
  if (!isValidAdminReason(reason)) {
    return clientValidationError('INVALID_REASON', 'Lý do ngừng sử dụng hoặc hợp nhất cần có từ 10 đến 500 ký tự.');
  }
  if (!isValidSchoolRevision(input.expectedRevision)) {
    return clientValidationError('INVALID_REVISION', 'Thiếu thông tin phiên bản hợp lệ. Hãy tải lại danh sách.');
  }

  const body = {
    operationId: input.operationId.trim(),
    reason,
    expectedRevision: input.expectedRevision,
  };

  if (input.successorId !== undefined && input.successorId !== null && input.successorId !== '') {
    if (!isUuid(input.successorId)) {
      return clientValidationError('INVALID_SUCCESSOR_ID', 'Cơ sở kế thừa được chọn không hợp lệ.');
    }
    if (input.successorId.trim().toLowerCase() === schoolId.trim().toLowerCase()) {
      return clientValidationError('SELF_MERGE_NOT_ALLOWED', 'Không thể hợp nhất một cơ sở giáo dục vào chính nó.');
    }
    body.successorId = input.successorId.trim();
  }

  if (input.sourceRef !== undefined && input.sourceRef !== null && String(input.sourceRef).trim() !== '') {
    const sourceRef = String(input.sourceRef).trim();
    if (!isValidHttpsUrl(sourceRef, { disallowAuth: true })) {
      return clientValidationError('INVALID_SOURCE_REF', 'Liên kết nguồn chính thức phải bắt đầu bằng https:// và không chứa thông tin đăng nhập.');
    }
    body.sourceRef = sourceRef;
  }

  return apiClient(`${SCHOOLS_BASE}/${encodeURIComponent(schoolId.trim())}`, {
    method: 'DELETE',
    cache: 'no-store',
    body,
  });
}

export function listAdminEducationContent(options = {}) {
  return apiClient(EDUCATION_CONTENT_BASE, {
    cache: 'no-store',
    ...(options.signal ? { signal: options.signal } : {}),
  });
}

export function updateAdminEducationContent(disciplineId, input = {}) {
  if (!isUuid(disciplineId)) {
    return clientValidationError('INVALID_DISCIPLINE_ID', 'Môn học được chọn không hợp lệ.');
  }
  if (!isUuidV4(input.operationId)) {
    return clientValidationError('INVALID_OPERATION_ID', 'Thiếu mã thao tác hợp lệ để gửi yêu cầu.');
  }
  if (!isValidEducationRevision(input.expectedRevision)) {
    return clientValidationError('INVALID_REVISION', 'Thiếu phiên bản dữ liệu hợp lệ. Hãy tải lại danh sách.');
  }
  if (!EDUCATION_CONTENT_CLASSIFICATION_IDS.includes(input.classification)) {
    return clientValidationError('INVALID_CLASSIFICATION', 'Vui lòng chọn phân loại nội dung giáo dục hợp lệ.');
  }
  const sourceRef = typeof input.sourceRef === 'string' ? input.sourceRef.trim() : '';
  if (!isValidHttpsUrl(sourceRef, { disallowAuth: true })) {
    return clientValidationError('INVALID_SOURCE_REF', 'Liên kết nguồn căn cứ chính thức phải bắt đầu bằng https:// và hợp lệ.');
  }
  const reason = typeof input.reason === 'string' ? input.reason.trim() : '';
  if (!isValidAdminReason(reason)) {
    return clientValidationError('INVALID_REASON', 'Lý do cập nhật cần có độ dài từ 10 đến 500 ký tự.');
  }

  return apiClient(`${EDUCATION_CONTENT_BASE}/${encodeURIComponent(disciplineId.trim())}`, {
    method: 'PATCH',
    cache: 'no-store',
    body: {
      operationId: input.operationId.trim(),
      expectedRevision: input.expectedRevision,
      classification: input.classification,
      sourceRef,
      reason,
    },
  });
}

export function adminCatalogErrorMessage(result, context = 'general') {
  if (!result) {
    return 'Không thể hoàn tất yêu cầu với máy chủ. Vui lòng thử lại sau.';
  }
  if (result.code === 'AUTH_ACCOUNT_CONTEXT_CHANGED') {
    return 'Tài khoản đang mở đã thay đổi. Vui lòng tải lại trang hoặc đăng nhập lại.';
  }
  if (result.status === 401) {
    return 'Phiên đăng nhập đã hết hạn hoặc không còn hiệu lực. Vui lòng đăng nhập lại.';
  }
  if (result.status === 403) {
    return 'Tài khoản không có quyền quản trị danh mục này trên máy chủ.';
  }
  if (result.status === 404) {
    if (context === 'school') {
      return 'Không tìm thấy cơ sở giáo dục này trên máy chủ. Hãy tải lại danh sách.';
    }
    if (context === 'education') {
      return 'Không tìm thấy môn học này trên máy chủ. Hãy tải lại danh sách.';
    }
    return 'Không tìm thấy bản ghi yêu cầu trên máy chủ.';
  }
  if (result.status === 409) {
    if (context === 'school') {
      return 'Thông tin hoặc trạng thái cơ sở giáo dục vừa thay đổi trên máy chủ. Hãy tải lại danh sách trước khi thao tác tiếp.';
    }
    if (context === 'education') {
      return 'Phân loại nội dung của môn học vừa thay đổi trên máy chủ. Hãy tải lại danh sách trước khi cập nhật tiếp.';
    }
    return 'Dữ liệu đã thay đổi trên máy chủ. Hãy tải lại trước khi thử lại.';
  }
  if (result.status === 400 || result.status === 422) {
    if (context === 'school') {
      return 'Thông tin cơ sở giáo dục chưa hợp lệ. Kiểm tra lại tên trường, cấp học, loại hình, địa bàn, nguồn chính thức (https://) và lý do từ 10 đến 500 ký tự.';
    }
    if (context === 'education') {
      return 'Thông tin phân loại nội dung chưa hợp lệ. Kiểm tra lại nhóm phân loại, nguồn căn cứ (https://) và lý do từ 10 đến 500 ký tự.';
    }
    return 'Thông tin gửi lên chưa hợp lệ. Vui lòng kiểm tra lại các trường bắt buộc.';
  }
  if (result.status === 429) {
    return 'Bạn thao tác quá nhanh. Vui lòng đợi một lát rồi thử lại.';
  }
  if (result.status === 0) {
    return 'Không kết nối được tới máy chủ. Kết quả thao tác chưa được xác nhận; bạn có thể thử lại cùng yêu cầu này.';
  }
  if (result.status === 503) {
    return 'Dịch vụ danh mục quản trị hiện chưa sẵn sàng trên máy chủ. Vui lòng thử lại sau.';
  }
  return 'Không thể hoàn tất yêu cầu với máy chủ. Vui lòng thử lại sau.';
}
