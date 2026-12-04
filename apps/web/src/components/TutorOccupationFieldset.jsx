import { CheckCircle2 } from 'lucide-react';
import {
  TUTOR_OCCUPATION_TYPES,
  validateTutorOccupationProfile,
} from '../data/schoolCatalog.js';
import SchoolTreeSelect from './SchoolTreeSelect.jsx';
import ComplianceBlockBanner from './ComplianceBlockBanner.jsx';
import './legal-compliance.css';

/**
 * Hồ sơ 4 nhánh chức vụ/nghề nghiệp Tutor (API 4.19.1, Baseline 27/11/2026):
 * 1. Sinh viên -> chọn ĐH/CĐ trong cây + chuyên ngành
 * 2. Giảng viên đại học -> chọn ĐH trong cây + chuyên môn
 * 3. Giáo viên còn đang công tác -> chọn 1 hoặc nhiều trường phổ thông trong cây + loại trường + môn phân công + nhắc Mẫu 03
 * 4. Khác -> hiện ngay 2 ô tự nhập bắt buộc (Nghề nghiệp + Đơn vị đang công tác), KHÔNG yêu cầu schoolId
 *
 * Khi đổi nhánh hai chiều (vd: Giáo viên -> Khác), bảo toàn declaredGeneralSchoolIds để không lách SCHOOL_CONFLICT.
 */
export default function TutorOccupationFieldset({
  value = {},
  onChange,
  legalFullName = '',
  showValidation = false,
}) {
  const occupationType = value.occupationType || 'student';
  const currentMeta =
    TUTOR_OCCUPATION_TYPES.find((item) => item.id === occupationType) || TUTOR_OCCUPATION_TYPES[0];

  const preservedGeneralSchoolIds = Array.isArray(value.declaredGeneralSchoolIds)
    ? value.declaredGeneralSchoolIds.filter(Boolean)
    : [];

  const validation = validateTutorOccupationProfile(value, value);

  const handleSelectBranch = (nextType) => {
    if (nextType === occupationType) return;
    const prevGeneral = new Set(preservedGeneralSchoolIds);
    if (occupationType === 'active_school_teacher' && Array.isArray(value.schoolIds)) {
      value.schoolIds.forEach((id) => id && prevGeneral.add(id));
    }
    onChange?.({
      ...value,
      occupationType: nextType,
      schoolId: '',
      schoolIds: [],
      customOccupation: nextType === 'other' ? value.customOccupation || '' : '',
      customWorkplace: nextType === 'other' ? value.customWorkplace || '' : '',
      specialty: '',
      declaredGeneralSchoolIds: [...prevGeneral],
    });
  };

  const handlePatch = (patch) => {
    const next = { ...value, occupationType, ...patch };
    if (occupationType === 'active_school_teacher' && Array.isArray(patch.schoolIds)) {
      const mergedGeneral = new Set([...preservedGeneralSchoolIds, ...patch.schoolIds.filter(Boolean)]);
      next.declaredGeneralSchoolIds = [...mergedGeneral];
    }
    onChange?.(next);
  };

  return (
    <div className="lgc-occ" data-testid="tutor-occupation-fieldset">
      <div className="lgc-occ__grid" role="radiogroup" aria-label="Chọn 1 trong 4 nhóm chức vụ hoặc nghề nghiệp gia sư">
        {TUTOR_OCCUPATION_TYPES.map((branch) => {
          const active = occupationType === branch.id;
          return (
            <button
              key={branch.id}
              type="button"
              role="radio"
              aria-checked={active}
              className={`lgc-occ__card ${active ? 'is-active' : ''}`}
              onClick={() => handleSelectBranch(branch.id)}
              data-occupation-branch={branch.id}
            >
              <span className="lgc-occ__card-head">
                <span className="lgc-occ__card-title">{branch.label}</span>
                {active && <CheckCircle2 size={16} aria-hidden="true" />}
              </span>
              <span className="lgc-occ__card-desc">{branch.shortDesc}</span>
            </button>
          );
        })}
      </div>

      <div className="lgc-occ__panel">
        {occupationType === 'other' ? (
          <>
            <p className="lgc-occ__hint">
              Nhập nghề nghiệp và nơi công tác hiện tại của bạn để hiển thị rõ ràng trên hồ sơ gia sư.
            </p>
            <div className="lgc-occ__row-2">
              <div className="lgc-occ__field">
                <label htmlFor="lgc-custom-occupation">
                  Nghề nghiệp<span className="lgc-occ__req">*</span>
                </label>
                <input
                  id="lgc-custom-occupation"
                  type="text"
                  className="lgc-occ__input"
                  value={value.customOccupation || ''}
                  onChange={(e) => handlePatch({ customOccupation: e.target.value })}
                  placeholder="VD: Kỹ sư phần mềm, Gia sư tự do, Nghiên cứu sinh"
                  required
                />
              </div>
              <div className="lgc-occ__field">
                <label htmlFor="lgc-custom-workplace">
                  Đơn vị đang công tác<span className="lgc-occ__req">*</span>
                </label>
                <input
                  id="lgc-custom-workplace"
                  type="text"
                  className="lgc-occ__input"
                  value={value.customWorkplace || ''}
                  onChange={(e) => handlePatch({ customWorkplace: e.target.value })}
                  placeholder="VD: Công ty ABC, ĐH XYZ, Kinh doanh tại nhà..."
                  required
                />
              </div>
            </div>
            <div className="lgc-occ__field">
              <label htmlFor="lgc-other-specialty">{currentMeta.specialtyLabel} (tuỳ chọn)</label>
              <input
                id="lgc-other-specialty"
                type="text"
                className="lgc-occ__input"
                value={value.specialty || ''}
                onChange={(e) => handlePatch({ specialty: e.target.value })}
                placeholder={currentMeta.specialtyPlaceholder}
              />
            </div>
          </>
        ) : (
          <>
            <div className="lgc-occ__field">
              <label>
                {occupationType === 'student'
                  ? 'Chọn trường Đại học / Cao đẳng từ cây danh mục'
                  : occupationType === 'university_lecturer'
                    ? 'Chọn cơ sở Giáo dục Đại học / Học viện từ cây danh mục'
                    : 'Chọn trường phổ thông đang công tác (có thể chọn nhiều trường)'}
                <span className="lgc-occ__req">*</span>
              </label>
              <SchoolTreeSelect
                allowedGroups={currentMeta.allowedGroups}
                multiple={currentMeta.multiSchool}
                value={value.schoolId || ''}
                values={Array.isArray(value.schoolIds) ? value.schoolIds : []}
                onChange={(selected) => {
                  if (currentMeta.multiSchool) {
                    handlePatch({ schoolIds: selected, schoolId: selected[0] || '' });
                  } else {
                    handlePatch({ schoolId: selected, schoolIds: selected ? [selected] : [] });
                  }
                }}
              />
            </div>

            <div className={occupationType === 'active_school_teacher' ? 'lgc-occ__row-2' : ''}>
              <div className="lgc-occ__field">
                <label htmlFor="lgc-specialty-input">
                  {currentMeta.specialtyLabel}
                  <span className="lgc-occ__req">*</span>
                </label>
                <input
                  id="lgc-specialty-input"
                  type="text"
                  className="lgc-occ__input"
                  value={value.specialty || ''}
                  onChange={(e) => handlePatch({ specialty: e.target.value })}
                  placeholder={currentMeta.specialtyPlaceholder}
                  required
                />
              </div>

              {occupationType === 'active_school_teacher' && (
                <div className="lgc-occ__field">
                  <label htmlFor="lgc-school-type">Loại hình trường công tác</label>
                  <select
                    id="lgc-school-type"
                    className="lgc-occ__select"
                    value={value.schoolType || 'Công lập'}
                    onChange={(e) => handlePatch({ schoolType: e.target.value })}
                  >
                    <option value="Công lập">Trường Công lập</option>
                    <option value="Tư thục">Trường Tư thục / Ngoài công lập</option>
                  </select>
                </div>
              )}
            </div>

            {occupationType === 'active_school_teacher' && (
              <div className="lgc-occ__hint" style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '6px 12px' }}>
                <span>
                  Giáo viên đang công tác cần tự báo cáo Hiệu trưởng trước khi dạy thêm ngoài nhà trường và không nhận dạy học sinh cùng trường.
                </span>
                <a
                  href="/documents/mau-so-03-bao-cao-day-them.docx"
                  download="Mẫu số 03 — Báo cáo giáo viên tham gia dạy thêm (VBHN 04-2026, bản Word đối chiếu).docx"
                  className="lgc-law-link"
                >
                  <span>Tải Mẫu số 03 (.docx)</span>
                </a>
              </div>
            )}
          </>
        )}

        {showValidation && !validation.ok && (
          <ComplianceBlockBanner
            tone="danger"
            message={validation.error}
            detail=""
            links={[]}
            showPoliciesLink={false}
          />
        )}
      </div>
    </div>
  );
}
