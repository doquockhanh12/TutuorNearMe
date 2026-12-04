/**
 * Cây danh mục trường / cơ sở giáo dục toàn quốc dùng chung (API 4.19.1, cập nhật 27/11/2026)
 * & bộ hàm kiểm tra thuần khiết cho:
 *  - 4 lựa chọn chức vụ/nghề nghiệp Tutor (3 nhánh cố định bắt buộc schoolId trong cây; nhánh Khác tự nhập nghề + đơn vị, KHÔNG cần schoolId)
 *  - Chặn dạy thêm nội dung chương trình phổ thông Tiểu học (Lớp 1–5) (PRIMARY_CURRICULUM_NOT_ALLOWED)
 *  - Chặn xung đột cùng trường giáo viên – học viên (SCHOOL_CONFLICT, hỗ trợ multi-school & alias/successor)
 *  - Chặn cùng Auth UID / cùng chủ thể eKYC (SAME_AUTH_UID)
 */

export const TUTOR_OCCUPATION_TYPES = Object.freeze([
  {
    id: 'student',
    label: 'Sinh viên',
    shortDesc: 'Đang theo học tại trường Đại học / Cao đẳng',
    requiresCatalogSchool: true,
    allowedGroups: ['university', 'college'],
    multiSchool: false,
    specialtyLabel: 'Chuyên ngành đang học',
    specialtyPlaceholder: 'VD: Sư phạm Toán học, Công nghệ thông tin, Ngôn ngữ Anh',
  },
  {
    id: 'university_lecturer',
    label: 'Giảng viên đại học',
    shortDesc: 'Đang giảng dạy tại cơ sở giáo dục đại học / học viện',
    requiresCatalogSchool: true,
    allowedGroups: ['university'],
    multiSchool: false,
    specialtyLabel: 'Chuyên môn giảng dạy',
    specialtyPlaceholder: 'VD: Giải tích & Đại số tuyến tính, Vật lý đại cương, Tiếng Anh học thuật',
  },
  {
    id: 'active_school_teacher',
    label: 'Giáo viên còn đang công tác',
    shortDesc: 'Đang công tác tại trường phổ thông Tiểu học – THPT hoặc liên cấp',
    requiresCatalogSchool: true,
    allowedGroups: ['primary', 'secondary', 'high_school', 'multi_level'],
    multiSchool: true,
    specialtyLabel: 'Môn được phân công giảng dạy',
    specialtyPlaceholder: 'VD: Toán THCS, Ngữ văn THPT, Tiếng Anh',
  },
  {
    id: 'other',
    label: 'Khác',
    shortDesc: 'Tự nhập nghề nghiệp & đơn vị đang công tác (đại học, doanh nghiệp, hộ kinh doanh tại nhà...)',
    requiresCatalogSchool: false,
    allowedGroups: [],
    multiSchool: false,
    specialtyLabel: 'Lĩnh vực / Chuyên môn giảng dạy',
    specialtyPlaceholder: 'VD: Luyện thi IELTS, Lập trình Python, Gia sư tự do môn Toán',
  },
]);

export const GENERAL_SCHOOL_GROUPS = Object.freeze([
  'primary',
  'secondary',
  'high_school',
  'multi_level',
]);

export const HIGHER_ED_GROUPS = Object.freeze(['university', 'college']);

export const SCHOOL_TREE_GROUPS = Object.freeze([
  { id: 'primary', label: 'Trường Tiểu học (Lớp 1–5)', isGeneralSchool: true },
  { id: 'secondary', label: 'Trường THCS (Lớp 6–9)', isGeneralSchool: true },
  { id: 'high_school', label: 'Trường THPT (Lớp 10–12)', isGeneralSchool: true },
  { id: 'multi_level', label: 'Trường Liên cấp (Tiểu học – THCS – THPT)', isGeneralSchool: true },
  { id: 'university', label: 'Trường Đại học / Học viện', isGeneralSchool: false },
  { id: 'college', label: 'Trường Cao đẳng', isGeneralSchool: false },
]);

export const SCHOOL_CATALOG_NODES = Object.freeze([
  // --- Trường Tiểu học ---
  {
    schoolId: 'sch-pri-hcm-nguyen-binh-khiem',
    schoolCode: 'HCM-TH-001',
    schoolName: 'Trường Tiểu học Nguyễn Bỉnh Khiêm',
    schoolLevels: ['Tiểu học'],
    schoolType: 'Công lập',
    institutionGroup: 'primary',
    administrativeArea: 'Quận 1, TP. Hồ Chí Minh',
    status: 'active',
    aliases: ['TH Nguyễn Bỉnh Khiêm Q1'],
    successorId: null,
  },
  {
    schoolId: 'sch-pri-hcm-le-ngoc-han',
    schoolCode: 'HCM-TH-002',
    schoolName: 'Trường Tiểu học Lê Ngọc Hân',
    schoolLevels: ['Tiểu học'],
    schoolType: 'Công lập',
    institutionGroup: 'primary',
    administrativeArea: 'Quận 1, TP. Hồ Chí Minh',
    status: 'active',
    aliases: [],
    successorId: null,
  },
  {
    schoolId: 'sch-pri-hn-doan-thi-diem',
    schoolCode: 'HN-TH-001',
    schoolName: 'Trường Tiểu học Đoàn Thị Điểm',
    schoolLevels: ['Tiểu học'],
    schoolType: 'Tư thục',
    institutionGroup: 'primary',
    administrativeArea: 'Nam Từ Liêm, Hà Nội',
    status: 'active',
    aliases: [],
    successorId: null,
  },
  {
    schoolId: 'sch-pri-dn-phu-dong',
    schoolCode: 'DN-TH-001',
    schoolName: 'Trường Tiểu học Phù Đổng',
    schoolLevels: ['Tiểu học'],
    schoolType: 'Công lập',
    institutionGroup: 'primary',
    administrativeArea: 'Hải Châu, Đà Nẵng',
    status: 'active',
    aliases: [],
    successorId: null,
  },

  // --- Trường THCS ---
  {
    schoolId: 'sch-sec-hcm-le-quy-don',
    schoolCode: 'HCM-THCS-001',
    schoolName: 'Trường THCS Lê Quý Đôn',
    schoolLevels: ['THCS'],
    schoolType: 'Công lập',
    institutionGroup: 'secondary',
    administrativeArea: 'Quận 3, TP. Hồ Chí Minh',
    status: 'active',
    aliases: ['THCS Lê Quý Đôn Q3'],
    successorId: null,
  },
  {
    schoolId: 'sch-sec-hcm-nguyen-du',
    schoolCode: 'HCM-THCS-002',
    schoolName: 'Trường THCS Nguyễn Du',
    schoolLevels: ['THCS'],
    schoolType: 'Công lập',
    institutionGroup: 'secondary',
    administrativeArea: 'Quận 1, TP. Hồ Chí Minh',
    status: 'active',
    aliases: [],
    successorId: null,
  },
  {
    schoolId: 'sch-sec-hcm-hoa-lu',
    schoolCode: 'HCM-THCS-003',
    schoolName: 'Trường THCS Hoa Lư',
    schoolLevels: ['THCS'],
    schoolType: 'Công lập',
    institutionGroup: 'secondary',
    administrativeArea: 'TP. Thủ Đức, TP. Hồ Chí Minh',
    status: 'active',
    aliases: [],
    successorId: null,
  },
  {
    schoolId: 'sch-sec-hn-cau-giay',
    schoolCode: 'HN-THCS-001',
    schoolName: 'Trường THCS Cầu Giấy',
    schoolLevels: ['THCS'],
    schoolType: 'Công lập',
    institutionGroup: 'secondary',
    administrativeArea: 'Cầu Giấy, Hà Nội',
    status: 'active',
    aliases: [],
    successorId: null,
  },
  {
    schoolId: 'sch-sec-hcm-le-quy-don-legacy',
    schoolCode: 'HCM-THCS-001-OLD',
    schoolName: 'Trường Phổ thông Cơ sở Lê Quý Đôn (Cũ — đã đổi tên)',
    schoolLevels: ['THCS'],
    schoolType: 'Công lập',
    institutionGroup: 'secondary',
    administrativeArea: 'Quận 3, TP. Hồ Chí Minh',
    status: 'archived',
    aliases: ['PTCS Lê Quý Đôn'],
    successorId: 'sch-sec-hcm-le-quy-don',
  },

  // --- Trường THPT ---
  {
    schoolId: 'sch-hs-hcm-le-hong-phong',
    schoolCode: 'HCM-THPT-001',
    schoolName: 'Trường THPT Chuyên Lê Hồng Phong',
    schoolLevels: ['THPT'],
    schoolType: 'Công lập',
    institutionGroup: 'high_school',
    administrativeArea: 'Quận 5, TP. Hồ Chí Minh',
    status: 'active',
    aliases: ['Chuyên Lê Hồng Phong TP.HCM'],
    successorId: null,
  },
  {
    schoolId: 'sch-hs-hcm-nguyen-thuong-hien',
    schoolCode: 'HCM-THPT-002',
    schoolName: 'Trường THPT Nguyễn Thượng Hiền',
    schoolLevels: ['THPT'],
    schoolType: 'Công lập',
    institutionGroup: 'high_school',
    administrativeArea: 'Tân Bình, TP. Hồ Chí Minh',
    status: 'active',
    aliases: [],
    successorId: null,
  },
  {
    schoolId: 'sch-hs-hcm-gia-dinh',
    schoolCode: 'HCM-THPT-003',
    schoolName: 'Trường THPT Gia Định',
    schoolLevels: ['THPT'],
    schoolType: 'Công lập',
    institutionGroup: 'high_school',
    administrativeArea: 'Bình Thạnh, TP. Hồ Chí Minh',
    status: 'active',
    aliases: [],
    successorId: null,
  },
  {
    schoolId: 'sch-hs-hn-chu-van-an',
    schoolCode: 'HN-THPT-001',
    schoolName: 'Trường THPT Chuyên Chu Văn An',
    schoolLevels: ['THPT'],
    schoolType: 'Công lập',
    institutionGroup: 'high_school',
    administrativeArea: 'Tây Hồ, Hà Nội',
    status: 'active',
    aliases: ['THPT Chu Văn An Hà Nội'],
    successorId: null,
  },
  {
    schoolId: 'sch-hs-dn-le-quy-don',
    schoolCode: 'DN-THPT-001',
    schoolName: 'Trường THPT Chuyên Lê Quý Đôn Đà Nẵng',
    schoolLevels: ['THPT'],
    schoolType: 'Công lập',
    institutionGroup: 'high_school',
    administrativeArea: 'Sơn Trà, Đà Nẵng',
    status: 'active',
    aliases: [],
    successorId: null,
  },

  // --- Trường Liên cấp ---
  {
    schoolId: 'sch-ml-hcm-tran-dai-nghia',
    schoolCode: 'HCM-LC-001',
    schoolName: 'Trường THCS & THPT Trần Đại Nghĩa',
    schoolLevels: ['THCS', 'THPT'],
    schoolType: 'Công lập',
    institutionGroup: 'multi_level',
    administrativeArea: 'Quận 1, TP. Hồ Chí Minh',
    status: 'active',
    aliases: ['Chuyên Trần Đại Nghĩa'],
    successorId: null,
  },
  {
    schoolId: 'sch-ml-hcm-vinschool-central',
    schoolCode: 'HCM-LC-002',
    schoolName: 'Trường Liên cấp Vinschool Central Park',
    schoolLevels: ['Tiểu học', 'THCS', 'THPT'],
    schoolType: 'Tư thục',
    institutionGroup: 'multi_level',
    administrativeArea: 'Bình Thạnh, TP. Hồ Chí Minh',
    status: 'active',
    aliases: [],
    successorId: null,
  },
  {
    schoolId: 'sch-ml-hn-marie-curie',
    schoolCode: 'HN-LC-001',
    schoolName: 'Trường Liên cấp Marie Curie Hà Nội',
    schoolLevels: ['Tiểu học', 'THCS', 'THPT'],
    schoolType: 'Tư thục',
    institutionGroup: 'multi_level',
    administrativeArea: 'Nam Từ Liêm, Hà Nội',
    status: 'active',
    aliases: [],
    successorId: null,
  },

  // --- Trường Đại học / Học viện ---
  {
    schoolId: 'sch-uni-hcm-uit',
    schoolCode: 'UNI-UIT',
    schoolName: 'Trường Đại học Công nghệ Thông tin – ĐHQG TP.HCM',
    schoolLevels: ['Đại học'],
    schoolType: 'Công lập',
    institutionGroup: 'university',
    administrativeArea: 'TP. Thủ Đức, TP. Hồ Chí Minh',
    status: 'active',
    aliases: ['UIT', 'ĐH CNTT TP.HCM'],
    successorId: null,
  },
  {
    schoolId: 'sch-uni-hcm-hcmus',
    schoolCode: 'UNI-HCMUS',
    schoolName: 'Trường Đại học Khoa học Tự nhiên – ĐHQG TP.HCM',
    schoolLevels: ['Đại học'],
    schoolType: 'Công lập',
    institutionGroup: 'university',
    administrativeArea: 'Quận 5, TP. Hồ Chí Minh',
    status: 'active',
    aliases: ['HCMUS', 'ĐH KHTN TP.HCM'],
    successorId: null,
  },
  {
    schoolId: 'sch-uni-hcm-hcmue',
    schoolCode: 'UNI-HCMUE',
    schoolName: 'Trường Đại học Sư phạm TP. Hồ Chí Minh',
    schoolLevels: ['Đại học'],
    schoolType: 'Công lập',
    institutionGroup: 'university',
    administrativeArea: 'Quận 5, TP. Hồ Chí Minh',
    status: 'active',
    aliases: ['HCMUE', 'ĐH Sư phạm TP.HCM'],
    successorId: null,
  },
  {
    schoolId: 'sch-uni-hcm-hcmut',
    schoolCode: 'UNI-HCMUT',
    schoolName: 'Trường Đại học Bách khoa – ĐHQG TP.HCM',
    schoolLevels: ['Đại học'],
    schoolType: 'Công lập',
    institutionGroup: 'university',
    administrativeArea: 'Quận 10, TP. Hồ Chí Minh',
    status: 'active',
    aliases: ['HCMUT', 'ĐH Bách khoa TP.HCM'],
    successorId: null,
  },
  {
    schoolId: 'sch-uni-hn-hnue',
    schoolCode: 'UNI-HNUE',
    schoolName: 'Trường Đại học Sư phạm Hà Nội',
    schoolLevels: ['Đại học'],
    schoolType: 'Công lập',
    institutionGroup: 'university',
    administrativeArea: 'Cầu Giấy, Hà Nội',
    status: 'active',
    aliases: ['HNUE'],
    successorId: null,
  },
  {
    schoolId: 'sch-uni-hn-hust',
    schoolCode: 'UNI-HUST',
    schoolName: 'Đại học Bách khoa Hà Nội',
    schoolLevels: ['Đại học'],
    schoolType: 'Công lập',
    institutionGroup: 'university',
    administrativeArea: 'Hai Bà Trưng, Hà Nội',
    status: 'active',
    aliases: ['HUST'],
    successorId: null,
  },
  {
    schoolId: 'sch-uni-hn-ftu',
    schoolCode: 'UNI-FTU',
    schoolName: 'Trường Đại học Ngoại thương',
    schoolLevels: ['Đại học'],
    schoolType: 'Công lập',
    institutionGroup: 'university',
    administrativeArea: 'Đống Đa, Hà Nội',
    status: 'active',
    aliases: ['FTU'],
    successorId: null,
  },

  // --- Trường Cao đẳng ---
  {
    schoolId: 'sch-col-hcm-sp-tw',
    schoolCode: 'COL-CDSP-HCM',
    schoolName: 'Trường Cao đẳng Sư phạm Trung ương TP. Hồ Chí Minh',
    schoolLevels: ['Cao đẳng'],
    schoolType: 'Công lập',
    institutionGroup: 'college',
    administrativeArea: 'TP. Thủ Đức, TP. Hồ Chí Minh',
    status: 'active',
    aliases: ['CĐSP Trung ương TP.HCM'],
    successorId: null,
  },
  {
    schoolId: 'sch-col-hn-sp-hn',
    schoolCode: 'COL-CDSP-HN',
    schoolName: 'Trường Cao đẳng Sư phạm Hà Nội',
    schoolLevels: ['Cao đẳng'],
    schoolType: 'Công lập',
    institutionGroup: 'college',
    administrativeArea: 'Cầu Giấy, Hà Nội',
    status: 'active',
    aliases: [],
    successorId: null,
  },
]);

export function findSchoolById(schoolId, catalog = SCHOOL_CATALOG_NODES) {
  if (!schoolId || typeof schoolId !== 'string') return null;
  return catalog.find((item) => item.schoolId === schoolId) || null;
}

export function resolveCanonicalSchoolId(schoolId, catalog = SCHOOL_CATALOG_NODES) {
  let current = findSchoolById(schoolId, catalog);
  const visited = new Set();
  while (current && current.successorId && !visited.has(current.schoolId)) {
    visited.add(current.schoolId);
    const next = findSchoolById(current.successorId, catalog);
    if (!next) break;
    current = next;
  }
  return current ? current.schoolId : schoolId || null;
}

export function getSchoolTreeByGroups(allowedGroups = null, query = '', catalog = SCHOOL_CATALOG_NODES) {
  const allowedSet = Array.isArray(allowedGroups) && allowedGroups.length ? new Set(allowedGroups) : null;
  const q = String(query || '').trim().toLowerCase();

  return SCHOOL_TREE_GROUPS
    .filter((group) => !allowedSet || allowedSet.has(group.id))
    .map((group) => {
      const items = catalog.filter((node) => {
        if (node.institutionGroup !== group.id) return false;
        if (node.status !== 'active') return false;
        if (!q) return true;
        const haystack = [
          node.schoolName,
          node.schoolCode,
          node.administrativeArea,
          ...(node.aliases || []),
        ]
          .join(' ')
          .toLowerCase();
        return haystack.includes(q);
      });
      return { ...group, items };
    })
    .filter((group) => group.items.length > 0);
}

/**
 * Kiểm tra tuổi >= 18 theo ngày lịch Việt Nam (UTC+7) từ DOB đã xác minh eKYC.
 */
export function isAdultAtVietnamDate(dobIso, now = new Date()) {
  if (!dobIso || typeof dobIso !== 'string') return false;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dobIso.trim().slice(0, 10));
  if (!m) return false;
  const birthYear = Number(m[1]);
  const birthMonth = Number(m[2]);
  const birthDay = Number(m[3]);
  if (birthMonth < 1 || birthMonth > 12 || birthDay < 1 || birthDay > 31) return false;

  const vnNow = new Date(now.getTime() + 7 * 60 * 60 * 1000);
  const curY = vnNow.getUTCFullYear();
  const curM = vnNow.getUTCMonth() + 1;
  const curD = vnNow.getUTCDate();

  let age = curY - birthYear;
  if (curM < birthMonth || (curM === birthMonth && curD < birthDay)) {
    age -= 1;
  }
  return age >= 18;
}

/**
 * Kiểm tra & chuẩn hóa hồ sơ 4 nhánh nghề nghiệp Tutor theo đúng API 4.19.1 (cập nhật 27/11/2026):
 * - 3 nhánh cố định (student / university_lecturer / active_school_teacher):
 *     bắt buộc schoolId hợp lệ, active, đúng nhóm cơ sở trong cây; Backend lấy tên chuẩn từ danh mục.
 *     Từ chối thiếu ID, chỉ tên tự nhập, ID giả, sai nhóm, archived hoặc chọn nút nhóm phân loại.
 * - Nhánh Khác (other):
 *     bắt buộc tự nhập customOccupation + customWorkplace (trim, không null/sai kiểu/rỗng/toàn khoảng trắng);
 *     KHÔNG yêu cầu schoolId kể cả khi nhập tên trường đại học hoặc kinh doanh tại nhà;
 *     KHÔNG tự suy ra schoolId hay đổi nhánh.
 * - Hỗ trợ PATCH từng phần & đổi nhánh hai chiều: hợp nhất rồi kiểm tra trên nhánh mới,
 *   KHÔNG lấy dữ liệu nhánh cũ bù cho trường thiếu của nhánh mới, và KHÔNG tự xóa declaredGeneralSchoolIds đã khai.
 */
export function validateTutorOccupationProfile(input = {}, existingProfile = null, catalog = SCHOOL_CATALOG_NODES) {
  const occupationType = input.occupationType ?? existingProfile?.occupationType ?? '';
  const meta = TUTOR_OCCUPATION_TYPES.find((item) => item.id === occupationType);
  if (!meta) {
    return {
      ok: false,
      error: 'Vui lòng chọn một trong bốn chức vụ/nghề nghiệp: Sinh viên, Giảng viên đại học, Giáo viên còn đang công tác hoặc Khác.',
    };
  }

  const branchChanged = Boolean(existingProfile?.occupationType && existingProfile.occupationType !== occupationType);
  const preservedGeneralSchoolIds = Array.isArray(existingProfile?.declaredGeneralSchoolIds)
    ? [...new Set(existingProfile.declaredGeneralSchoolIds.filter(Boolean))]
    : [];

  const categoryGroupIds = new Set(SCHOOL_TREE_GROUPS.map((g) => g.id));

  if (occupationType === 'other') {
    const rawOccupation = branchChanged
      ? input.customOccupation
      : input.customOccupation !== undefined
        ? input.customOccupation
        : existingProfile?.customOccupation;
    const rawWorkplace = branchChanged
      ? input.customWorkplace
      : input.customWorkplace !== undefined
        ? input.customWorkplace
        : existingProfile?.customWorkplace;

    if (typeof rawOccupation !== 'string' || !rawOccupation.trim()) {
      return {
        ok: false,
        error: 'Khi chọn Khác, vui lòng nhập Nghề nghiệp (không để trống hoặc chỉ khoảng trắng).',
      };
    }
    if (typeof rawWorkplace !== 'string' || !rawWorkplace.trim()) {
      return {
        ok: false,
        error: 'Khi chọn Khác, vui lòng nhập Đơn vị đang công tác (có thể là đại học, doanh nghiệp, hộ kinh doanh tại nhà...).',
      };
    }

    const customOccupation = rawOccupation.trim();
    const customWorkplace = rawWorkplace.trim();
    const specialty = typeof input.specialty === 'string'
      ? input.specialty.trim()
      : !branchChanged && typeof existingProfile?.specialty === 'string'
        ? existingProfile.specialty.trim()
        : '';

    return {
      ok: true,
      normalized: {
        occupationType: 'other',
        occupationLabel: customOccupation,
        workplaceSource: 'free_text',
        schoolId: null,
        schoolIds: [],
        canonicalSchoolNames: [],
        customOccupation,
        customWorkplace,
        workplaceDisplay: customWorkplace,
        specialty,
        schoolType: null,
        declaredGeneralSchoolIds: preservedGeneralSchoolIds,
      },
    };
  }

  // 3 nhánh cố định: bắt buộc chọn schoolId hợp lệ đúng nhóm trong cây danh mục
  const rawIds = meta.multiSchool
    ? (input.schoolIds !== undefined
        ? input.schoolIds
        : !branchChanged
          ? existingProfile?.schoolIds
          : [])
    : (input.schoolId !== undefined
        ? [input.schoolId]
        : !branchChanged && existingProfile?.schoolId
          ? [existingProfile.schoolId]
          : []);

  const idList = Array.isArray(rawIds) ? rawIds.filter((x) => typeof x === 'string' && x.trim()) : [];
  if (!idList.length) {
    return {
      ok: false,
      error: `Nhánh "${meta.label}" bắt buộc chọn trường/cơ sở từ cây danh mục hệ thống (không tự nhập tên trường thay thế).`,
    };
  }

  const resolvedSchools = [];
  for (const id of idList) {
    if (categoryGroupIds.has(id)) {
      return {
        ok: false,
        error: 'Vui lòng chọn một trường/cơ sở cụ thể trong danh mục, không chọn nhóm phân loại.',
      };
    }
    const found = findSchoolById(id, catalog);
    if (!found) {
      return {
        ok: false,
        error: 'Mã trường/cơ sở không tồn tại trong cây danh mục hệ thống.',
      };
    }
    if (found.status !== 'active') {
      return {
        ok: false,
        error: `Trường "${found.schoolName}" đã ngừng hoạt động trong danh mục; vui lòng chọn cơ sở đang hoạt động.`,
      };
    }
    if (!meta.allowedGroups.includes(found.institutionGroup)) {
      return {
        ok: false,
        error: `"${found.schoolName}" không đúng nhóm cơ sở giáo dục dành cho nhánh "${meta.label}".`,
      };
    }
    if (!resolvedSchools.some((item) => item.schoolId === found.schoolId)) {
      resolvedSchools.push(found);
    }
  }

  const rawSpecialty = input.specialty !== undefined
    ? input.specialty
    : !branchChanged
      ? existingProfile?.specialty
      : '';
  if (typeof rawSpecialty !== 'string' || !rawSpecialty.trim()) {
    return {
      ok: false,
      error: `Vui lòng nhập ${meta.specialtyLabel.toLowerCase()}.`,
    };
  }

  const canonicalSchoolNames = resolvedSchools.map((s) => s.schoolName);
  const schoolIds = resolvedSchools.map((s) => s.schoolId);
  const nextGeneralSchoolIds =
    occupationType === 'active_school_teacher'
      ? [...new Set([...preservedGeneralSchoolIds, ...schoolIds])]
      : preservedGeneralSchoolIds;

  return {
    ok: true,
    normalized: {
      occupationType,
      occupationLabel: meta.label,
      workplaceSource: 'catalog_tree',
      schoolId: schoolIds[0] || null,
      schoolIds,
      canonicalSchoolNames,
      customOccupation: null,
      customWorkplace: null,
      workplaceDisplay: canonicalSchoolNames.join('; '),
      specialty: rawSpecialty.trim(),
      schoolType: occupationType === 'active_school_teacher' ? (input.schoolType || resolvedSchools[0]?.schoolType || 'Công lập') : null,
      declaredGeneralSchoolIds: nextGeneralSchoolIds,
    },
  };
}

/**
 * Phân loại chương trình giáo dục phổ thông theo danh mục Admin (không dựa vào tên tự nhập).
 */
export const ARTS_SPORTS_SKILLS_KEYWORDS = Object.freeze([
  'piano',
  'guitar',
  'vẽ',
  'mỹ thuật',
  'hội họa',
  'âm nhạc',
  'thanh nhạc',
  'nhảy',
  'múa',
  'bơi',
  'cờ vua',
  'thể thao',
  'bóng đá',
  'bóng rổ',
  'võ thuật',
  'kỹ năng sống',
  'năng khiếu',
  'mc',
  'thuyết trình',
  'robotics',
  'lập trình sáng tạo',
]);

export function classifySubjectCurriculum(subjectName = '', subjectsCatalog = []) {
  const found = (subjectsCatalog || []).find((s) => s?.name === subjectName);
  if (found?.curriculumType === 'arts_sports_skills' || found?.level_scheme === 'skill' || found?.category === 'Năng khiếu') {
    return 'arts_sports_skills';
  }
  const lower = String(subjectName || '').trim().toLowerCase();
  if (ARTS_SPORTS_SKILLS_KEYWORDS.some((kw) => lower.includes(kw))) {
    return 'arts_sports_skills';
  }
  return 'general_curriculum';
}

export function isPrimaryGradeLabel(gradeLabel = '') {
  const lower = String(gradeLabel || '').trim().toLowerCase();
  return /^lớp\s*[1-5](\b|$)/.test(lower) || /tiểu học|cấp\s*1/.test(lower);
}

/**
 * Chặn dạy thêm nội dung chương trình phổ thông cho học sinh Tiểu học (Lớp 1–5) — cả Online & Tại nhà (API 4.1 / 4.19.2).
 */
export function evaluatePrimaryCurriculumGuard({ subjectName, grades = [], subjectsCatalog = [] }) {
  const curriculumType = classifySubjectCurriculum(subjectName, subjectsCatalog);
  const gradeList = Array.isArray(grades) ? grades : [grades].filter(Boolean);
  const primaryGrades = gradeList.filter((g) => isPrimaryGradeLabel(g));

  if (curriculumType === 'general_curriculum' && primaryGrades.length > 0) {
    return {
      blocked: true,
      code: 'PRIMARY_CURRICULUM_NOT_ALLOWED',
      curriculumType,
      blockedGrades: primaryGrades,
    };
  }
  return {
    blocked: false,
    code: null,
    curriculumType,
    blockedGrades: [],
  };
}

export function isK12GeneralStudentGrade(gradeLabel = '') {
  const lower = String(gradeLabel || '').trim().toLowerCase();
  return /^lớp\s*(1[0-2]|[1-9])(\b|$)/.test(lower) || /tiểu học|thcs|thpt/.test(lower);
}

/**
 * Kiểm tra xung đột cùng trường giữa tập trường công tác của Tutor (hỗ trợ multi-school & alias/successor)
 * và trường của học viên thực tế (API 4.19.2 — SCHOOL_CONFLICT).
 */
export function detectSchoolConflict({
  tutorSchoolIds = [],
  studentSchoolId = null,
  catalog = SCHOOL_CATALOG_NODES,
}) {
  if (!studentSchoolId || !Array.isArray(tutorSchoolIds) || !tutorSchoolIds.length) {
    return { conflict: false, code: null, matchedSchoolId: null };
  }
  const canonicalStudent = resolveCanonicalSchoolId(studentSchoolId, catalog);
  for (const tId of tutorSchoolIds) {
    if (!tId) continue;
    const canonicalTutor = resolveCanonicalSchoolId(tId, catalog);
    if (canonicalTutor && canonicalStudent && canonicalTutor === canonicalStudent) {
      return {
        conflict: true,
        code: 'SCHOOL_CONFLICT',
        matchedSchoolId: canonicalStudent,
      };
    }
  }
  return { conflict: false, code: null, matchedSchoolId: null };
}

/**
 * Chặn tự giao kết cùng Auth UID hoặc cùng chủ thể eKYC VERIFIED (API 4.19.2 / 5.7 — LC-AUD-08).
 */
export function detectSameSubjectOrUidConflict({
  learnerAuthUid,
  tutorAuthUid,
  learnerEkycSubjectHash,
  tutorEkycSubjectHash,
}) {
  if (learnerAuthUid && tutorAuthUid && learnerAuthUid === tutorAuthUid) {
    return { conflict: true, code: 'SAME_AUTH_UID' };
  }
  if (learnerEkycSubjectHash && tutorEkycSubjectHash && learnerEkycSubjectHash === tutorEkycSubjectHash) {
    return { conflict: true, code: 'SAME_AUTH_UID' };
  }
  return { conflict: false, code: null };
}
