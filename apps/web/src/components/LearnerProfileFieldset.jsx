import { findSchoolById } from '../data/schoolCatalog.js';
import SchoolTreeSelect from './SchoolTreeSelect.jsx';
import ComplianceBlockBanner from './ComplianceBlockBanner.jsx';
import './legal-compliance.css';

export const LEARNER_RELATIONSHIP_OPTIONS = Object.freeze([
  'Cha',
  'Mẹ',
  'Ông / Bà',
  'Anh / Chị ruột',
  'Người giám hộ hợp pháp',
  'Khác',
]);

export const LEARNER_GRADE_OPTIONS = Object.freeze([
  'Lớp 1',
  'Lớp 2',
  'Lớp 3',
  'Lớp 4',
  'Lớp 5',
  'Lớp 6',
  'Lớp 7',
  'Lớp 8',
  'Lớp 9',
  'Lớp 10',
  'Lớp 11',
  'Lớp 12',
  'Sinh viên Đại học / Cao đẳng',
  'Người đi làm / Tự học',
]);

export function resolveLearnerAllowedSchoolGroups(grade = '') {
  const g = String(grade || '').trim();
  if (/^Lớp\s+[1-5]$/.test(g)) return ['primary', 'multi_level'];
  if (/^Lớp\s+[6-9]$/.test(g)) return ['secondary', 'multi_level'];
  if (/^Lớp\s+(10|11|12)$/.test(g)) return ['high_school', 'multi_level'];
  if (g === 'Sinh viên Đại học / Cao đẳng') return ['university', 'college'];
  if (g === 'Người đi làm / Tự học') return [];
  return null;
}

export function resolveLearnerCommitmentFields(profile = {}, variant = 'self') {
  const isGuardian = variant === 'guardian' || variant === 'parent';
  const rawRel = String(profile.relationship || '').trim();
  const customRel = String(profile.customRelationship || '').trim();
  const resolvedRel = rawRel === 'Khác' ? customRel : rawRel;
  const studentFullName = String(profile.studentFullName || '').trim();
  const grade = String(profile.grade || '').trim();
  const allowedGroups = resolveLearnerAllowedSchoolGroups(grade);
  const needsSchool = Boolean(grade && Array.isArray(allowedGroups) && allowedGroups.length > 0);
  const schoolNode = profile.schoolId ? findSchoolById(profile.schoolId) : null;

  if (isGuardian) {
    if (!resolvedRel) {
      return {
        ok: false,
        error: 'Vui lòng chọn quan hệ giữa người đại diện và người học.',
        relationshipDisplay: '',
        studentFullName,
        gradeDisplay: grade || '',
        schoolDisplay: schoolNode?.schoolName || '',
        schoolId: schoolNode?.schoolId || '',
      };
    }
    if (!studentFullName) {
      return {
        ok: false,
        error: 'Vui lòng nhập họ và tên người học.',
        relationshipDisplay: resolvedRel,
        studentFullName: '',
        gradeDisplay: grade || '',
        schoolDisplay: schoolNode?.schoolName || '',
        schoolId: schoolNode?.schoolId || '',
      };
    }
    if (!grade) {
      return {
        ok: false,
        error: 'Vui lòng chọn lớp / bậc học của người học.',
        relationshipDisplay: resolvedRel,
        studentFullName,
        gradeDisplay: '',
        schoolDisplay: schoolNode?.schoolName || '',
        schoolId: schoolNode?.schoolId || '',
      };
    }
    if (needsSchool && !schoolNode) {
      return {
        ok: false,
        error: 'Vui lòng chọn trường đang theo học trong cây danh mục trường học.',
        relationshipDisplay: resolvedRel,
        studentFullName,
        gradeDisplay: grade,
        schoolDisplay: '',
        schoolId: '',
      };
    }
  }

  const gradeDisplay = grade || 'Không áp dụng / Tự học';
  const schoolDisplay =
    grade === 'Người đi làm / Tự học'
      ? 'Không áp dụng (Tự học)'
      : schoolNode?.schoolName || 'Không áp dụng';

  return {
    ok: true,
    error: '',
    relationshipDisplay: isGuardian ? resolvedRel : '',
    studentFullName: isGuardian ? studentFullName : '',
    gradeDisplay,
    schoolDisplay,
    schoolId: schoolNode?.schoolId || '',
  };
}

export default function LearnerProfileFieldset({
  variant = 'self',
  value = {},
  onChange,
  showValidation = false,
}) {
  const isGuardian = variant === 'guardian' || variant === 'parent';
  const grade = String(value.grade || '').trim();
  const allowedGroups = resolveLearnerAllowedSchoolGroups(grade);
  const hideSchoolTree = grade === 'Người đi làm / Tự học';
  const validation = resolveLearnerCommitmentFields(value, variant);

  const handlePatch = (patch) => {
    const next = { ...value, ...patch };
    if (Object.prototype.hasOwnProperty.call(patch, 'grade')) {
      const nextGroups = resolveLearnerAllowedSchoolGroups(patch.grade);
      if (next.schoolId) {
        if (Array.isArray(nextGroups)) {
          const currentNode = findSchoolById(next.schoolId);
          if (!currentNode || !nextGroups.includes(currentNode.institutionGroup)) {
            next.schoolId = '';
          }
        }
      }
    }
    onChange?.(next);
  };

  return (
    <div className="lgc-occ" data-testid="learner-profile-fieldset">
      <div className="lgc-occ__panel">
        <p className="lgc-occ__hint">
          {isGuardian
            ? 'Thông tin người học và trường học bên dưới được điền trực tiếp vào Bản cam kết Phụ huynh / Người đại diện hợp pháp.'
            : 'Điền thông tin lớp, bậc học và trường đang theo học (nếu có) để hiển thị đầy đủ trên Bản cam kết và hỗ trợ ghép lớp đúng trình độ.'}
        </p>

        {isGuardian && (
          <div className="lgc-occ__row-2">
            <div className="lgc-occ__field">
              <label htmlFor="lgc-learner-relationship">
                Quan hệ với người học<span className="lgc-occ__req">*</span>
              </label>
              <select
                id="lgc-learner-relationship"
                className="lgc-occ__select"
                value={value.relationship || ''}
                onChange={(e) => handlePatch({ relationship: e.target.value })}
              >
                <option value="">Chọn quan hệ</option>
                {LEARNER_RELATIONSHIP_OPTIONS.map((rel) => (
                  <option key={rel} value={rel}>
                    {rel}
                  </option>
                ))}
              </select>
            </div>

            <div className="lgc-occ__field">
              <label htmlFor="lgc-student-fullname">
                Họ và tên người học<span className="lgc-occ__req">*</span>
              </label>
              <input
                id="lgc-student-fullname"
                type="text"
                className="lgc-occ__input"
                value={value.studentFullName || ''}
                onChange={(e) => handlePatch({ studentFullName: e.target.value })}
                placeholder="Họ và tên đầy đủ của người học"
              />
            </div>
          </div>
        )}

        {isGuardian && value.relationship === 'Khác' && (
          <div className="lgc-occ__field">
            <label htmlFor="lgc-custom-relationship">
              Nêu rõ quan hệ đại diện<span className="lgc-occ__req">*</span>
            </label>
            <input
              id="lgc-custom-relationship"
              type="text"
              className="lgc-occ__input"
              value={value.customRelationship || ''}
              onChange={(e) => handlePatch({ customRelationship: e.target.value })}
              placeholder="VD: Cô / Chú / Người được ủy quyền"
            />
          </div>
        )}

        <div className="lgc-occ__field">
          <label htmlFor="lgc-learner-grade">
            Lớp / Bậc học
            {isGuardian ? <span className="lgc-occ__req">*</span> : ' (nếu có)'}
          </label>
          <select
            id="lgc-learner-grade"
            className="lgc-occ__select"
            value={grade}
            onChange={(e) => handlePatch({ grade: e.target.value })}
          >
            <option value="">{isGuardian ? 'Chọn lớp / bậc học' : 'Không áp dụng / Chưa chọn'}</option>
            {LEARNER_GRADE_OPTIONS.map((opt) => (
              <option key={opt} value={opt}>
                {opt}
              </option>
            ))}
          </select>
        </div>

        {hideSchoolTree ? (
          <p className="lgc-occ__hint">
            Không yêu cầu chọn trường khi học viên thuộc nhóm Người đi làm / Tự học.
          </p>
        ) : (
          <div className="lgc-occ__field">
            <label>
              Trường đang theo học
              {isGuardian && Array.isArray(allowedGroups) && allowedGroups.length > 0 ? (
                <span className="lgc-occ__req">*</span>
              ) : (
                ' (chọn từ cây danh mục nếu có)'
              )}
            </label>
            <SchoolTreeSelect
              allowedGroups={allowedGroups}
              multiple={false}
              value={value.schoolId || ''}
              onChange={(selectedId) => handlePatch({ schoolId: selectedId || '' })}
              ariaLabel="Chọn trường đang theo học của người học"
            />
          </div>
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
