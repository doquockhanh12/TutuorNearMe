import { useState } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, FileCheck2, GraduationCap } from 'lucide-react';
import useDemoAuth from '../auth/DemoAuthContext.jsx';
import { isApiMode } from '../../api/mode.js';
import ApiSchoolSelect, { STUDENT_SCHOOL_GROUPS, schoolGroupFor } from '../../components/ApiSchoolSelect.jsx';
import SchoolTreeSelect from '../../components/SchoolTreeSelect.jsx';
import {
  GENERAL_SCHOOL_GROUPS,
  findSchoolById,
  isK12GeneralStudentGrade,
} from '../../data/schoolCatalog.js';
import { canonicalPostClassCatalog } from '../../data/canonicalDemoData.js';
import '../../components/legal-compliance.css';

function DemoStudentForm() {
  const { user, updateProfile } = useDemoAuth();
  const initial = user?.studentProfile || {
    fullName: 'Bé Minh An',
    grade: 'Lớp 8',
    schoolId: 'sch-sec-hcm-le-quy-don',
    otherInstitution: '',
  };

  const [fullName, setFullName] = useState(initial.fullName || '');
  const [grade, setGrade] = useState(initial.grade || 'Lớp 8');
  const [schoolId, setSchoolId] = useState(initial.schoolId || '');
  const [otherInstitution, setOtherInstitution] = useState(initial.otherInstitution || '');
  const [savedNotice, setSavedNotice] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  const requiresK12School = isK12GeneralStudentGrade(grade);

  const handleSave = (event) => {
    event.preventDefault();
    setSavedNotice('');
    setErrorMsg('');

    if (!fullName.trim()) {
      setErrorMsg('Vui lòng nhập họ tên học viên thực tế.');
      return;
    }
    if (requiresK12School && !schoolId) {
      setErrorMsg('Học sinh Lớp 1–12 bắt buộc chọn trường từ cây danh mục chuẩn để phòng ngừa xung đột cùng trường.');
      return;
    }

    const schoolNode = findSchoolById(schoolId);
    const result = updateProfile({
      studentProfile: {
        fullName: fullName.trim(),
        grade,
        schoolId: requiresK12School ? schoolId : '',
        schoolName: requiresK12School ? schoolNode?.schoolName || '' : otherInstitution.trim(),
        otherInstitution: requiresK12School ? '' : otherInstitution.trim(),
      },
    });
    if (result?.error) {
      setErrorMsg(result.error);
      return;
    }
    setSavedNotice('Đã lưu hồ sơ học viên thực tế — sẵn sàng tự điền 1 chạm khi đăng tin tìm gia sư.');
  };

  return (
      <form onSubmit={handleSave} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div className="lgc-occ__row-2">
          <div className="lgc-occ__field">
            <label htmlFor="lsp-student-name">
              Họ tên học viên thực tế<span className="lgc-occ__req">*</span>
            </label>
            <input
              id="lsp-student-name"
              type="text"
              className="lgc-occ__input"
              value={fullName}
              onChange={(e) => {
                setFullName(e.target.value);
                setSavedNotice('');
              }}
              placeholder="VD: Nguyễn Minh An"
              required
            />
          </div>

          <div className="lgc-occ__field">
            <label htmlFor="lsp-student-grade">
              Khối lớp thực tế<span className="lgc-occ__req">*</span>
            </label>
            <select
              id="lsp-student-grade"
              className="lgc-occ__select"
              value={grade}
              onChange={(e) => {
                setGrade(e.target.value);
                setSavedNotice('');
              }}
            >
              {canonicalPostClassCatalog.academicGrades.map((g) => (
                <option key={g} value={g}>
                  {g}
                </option>
              ))}
            </select>
          </div>
        </div>

        {requiresK12School ? (
          <div className="lgc-occ__field">
            <label>
              Trường đang theo học (bắt buộc cho Lớp 1–12)<span className="lgc-occ__req">*</span>
            </label>
            <SchoolTreeSelect
              allowedGroups={GENERAL_SCHOOL_GROUPS}
              multiple={false}
              value={schoolId}
              onChange={(id) => {
                setSchoolId(id);
                setSavedNotice('');
              }}
              ariaLabel="Chọn trường học viên đang theo học trong hồ sơ"
            />
          </div>
        ) : (
          <div className="lgc-occ__field">
            <label htmlFor="lsp-other-inst">Cơ sở học tập / Công tác (ngoài K–12, tuỳ chọn)</label>
            <input
              id="lsp-other-inst"
              type="text"
              className="lgc-occ__input"
              value={otherInstitution}
              onChange={(e) => setOtherInstitution(e.target.value)}
              placeholder="VD: Sinh viên năm 1, Người đi làm..."
            />
          </div>
        )}

        {errorMsg && (
          <p role="alert" style={{ margin: 0, color: '#dc2626', fontWeight: 700, fontSize: 13 }}>
            {errorMsg}
          </p>
        )}

        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
          {savedNotice ? (
            <span role="status" style={{ color: '#059669', fontWeight: 700, fontSize: 13, display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <CheckCircle2 size={16} aria-hidden="true" />
              <span>{savedNotice}</span>
            </span>
          ) : (
            <span style={{ fontSize: 12.5, opacity: 0.8 }}>
              Dùng nút “Điền từ hồ sơ học viên” trên trang Đăng tin tìm gia sư để điền tự động.
            </span>
          )}
          <button type="submit" className="learner-profile-btn learner-profile-btn--lime">
            <CheckCircle2 size={15} aria-hidden="true" />
            <span>Lưu hồ sơ học viên</span>
          </button>
        </div>
      </form>
  );
}

function ApiStudentForm({ profile, educationLevels }) {
  const { updateProfile } = useDemoAuth();
  const levels = Array.isArray(educationLevels) ? educationLevels : [];
  const [name, setName] = useState(profile?.fullName || '');
  const [levelId, setLevelId] = useState(profile?.educationLevelId || '');
  const [minor, setMinor] = useState(profile?.ageCategory === 'minor');
  const [enrolled, setEnrolled] = useState(profile?.schoolAttendance === 'enrolled');
  const [school, setSchool] = useState(() => profile?.schoolStatus === 'active'
    ? { schoolId: profile.schoolId, schoolName: profile.schoolName } : null);
  const [confirmed, setConfirmed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState('');
  const selected = levels.find(level => level.is_selectable !== false && level.id === levelId);
  const group = schoolGroupFor(selected, levels);
  const groups = STUDENT_SCHOOL_GROUPS[group];
  const needsSchool = !!groups && (group !== 'UNIVERSITY' || enrolled);

  function changeLevel(id) {
    const next = levels.find(level => level.id === id);
    if (schoolGroupFor(next, levels) !== group) {
      setSchool(null);
      setEnrolled(false);
    }
    setLevelId(id);
  }

  async function save(event) {
    event.preventDefault();
    if (saving) return;
    setError('');
    setSaved(false);
    const fullName = name.trim().replace(/\s+/gu, ' ');
    if (fullName.length < 2) return setError('Vui lòng nhập họ tên học viên thực tế.');
    if (levelId && !selected) return setError('Vui lòng chọn lại khối lớp đang áp dụng.');
    if (needsSchool && !school?.schoolId) return setError('Vui lòng chọn trường đang theo học.');
    if (!confirmed) return setError('Vui lòng xác nhận thông tin đăng ký cho học viên.');

    const studentProfile = {
      fullName,
      ageCategory: minor ? 'minor' : 'adult',
      schoolAttendance: needsSchool ? 'enrolled' : 'not_enrolled',
      ...(selected && { educationLevelId: selected.id }),
      ...(needsSchool && { schoolId: school.schoolId }),
      authorizedToEnroll: confirmed,
      voluntaryParticipation: confirmed,
      ...(minor && { guardianConsent: confirmed }),
    };
    setSaving(true);
    try {
      const result = await updateProfile({ studentProfile });
      if (!result.ok) {
        setError(result.code === 'INVALID_LEARNER_STUDENT_PROFILE'
          ? 'Vui lòng kiểm tra khối lớp, trường và thông tin xác nhận của học viên.'
          : 'Chưa lưu được hồ sơ học viên. Vui lòng thử lại.');
        return;
      }
      const stored = result.data?.studentProfile;
      if (!stored || !Object.entries(studentProfile).every(([key, value]) => stored[key] === value)
        || (stored.schoolId ?? null) !== (studentProfile.schoolId ?? null)
        || (stored.educationLevelId ?? null) !== (studentProfile.educationLevelId ?? null)) {
        setError('Chưa xác nhận được dữ liệu đã lưu. Vui lòng tải lại hồ sơ để kiểm tra.');
        return;
      }
      setName(stored.fullName);
      setSaved(true);
    } catch {
      setError('Chưa lưu được hồ sơ học viên. Vui lòng thử lại.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={save} onChange={event => {
      setSaved(false);
      setError('');
      if (event.target.name !== 'studentConsent') setConfirmed(false);
    }}>
      <fieldset className="learner-student-form" disabled={saving}>
        <div className="lgc-occ__row-2">
          <label className="lgc-occ__field">Họ tên học viên thực tế
            <input className="lgc-occ__input" value={name} onChange={event => setName(event.target.value)}
              required minLength={2} maxLength={150} />
          </label>
          <label className="lgc-occ__field">Khối lớp thực tế
            <select className="lgc-occ__select" value={levelId} onChange={event => changeLevel(event.target.value)}>
              <option value="">Không áp dụng</option>
              {levelId && !selected && <option value={levelId} disabled>Chọn lại khối lớp</option>}
              {levels.filter(level => level.is_selectable !== false).map(level =>
                <option key={level.id} value={level.id}>{level.name}</option>)}
            </select>
          </label>
        </div>
        <label className="lgc-modal__checkbox-row">
          <input type="checkbox" checked={minor} onChange={event => setMinor(event.target.checked)} />
          Học viên chưa đủ 18 tuổi
        </label>
        {!levels.length && <p>Chưa tải được danh mục khối lớp. Vui lòng tải lại trang.</p>}
        {group === 'UNIVERSITY' && <label className="lgc-modal__checkbox-row">
          <input type="checkbox" checked={enrolled} onChange={event => {
            setEnrolled(event.target.checked);
            setSchool(null);
          }} />
          Học viên đang theo học tại trường hoặc cơ sở giáo dục
        </label>}
        {needsSchool && <ApiSchoolSelect key={group} groups={groups}
          value={school?.schoolId || ''} selectedName={school?.schoolName}
          selectionLabel="Chọn trường học viên đang theo học"
          onChange={id => { if (!id) setSchool(null); }}
          onSelect={setSchool} />}
        <label className="lgc-modal__checkbox-row">
          <input type="checkbox" name="studentConsent" required checked={confirmed}
            onChange={event => setConfirmed(event.target.checked)} />
          <span>Tôi có quyền đăng ký cho học viên và học viên tự nguyện tham gia.
            {minor && ' Cha mẹ hoặc người giám hộ đã đồng ý cho học viên tham gia.'}</span>
        </label>
        {error && <p className="learner-profile-alert learner-profile-alert--error" role="alert">{error}</p>}
        {saved && <p className="learner-profile-alert learner-profile-alert--success" role="status">
          Đã lưu hồ sơ học viên. Bạn có thể dùng thông tin này khi đăng tin tìm gia sư.
        </p>}
        <button type="submit" className="learner-profile-btn learner-profile-btn--lime" disabled={saving || !levels.length}>
          <CheckCircle2 size={15} aria-hidden="true" />
          {saving ? 'Đang lưu…' : 'Lưu hồ sơ học viên'}
        </button>
      </fieldset>
    </form>
  );
}

export default function LearnerStudentProfileCard({ profile, educationLevels }) {
  return (
    <section
      className="learner-class-panel learner-profile-card"
      aria-labelledby="learner-student-profile-title"
      data-testid="learner-student-profile-card"
    >
      <div className="learner-profile-card__head">
        <div className="learner-profile-card__title-group">
          <span className="learner-profile-icon-box learner-profile-icon-box--lime">
            <GraduationCap size={20} aria-hidden="true" />
          </span>
          <div>
            <span className="learner-dashboard-kicker">Hồ sơ học viên</span>
            <h2 id="learner-student-profile-title">Thông tin người học thực tế</h2>
          </div>
        </div>
        <Link to="/policies?tab=commitments" className="lgc-btn lgc-btn--secondary">
          <FileCheck2 size={15} aria-hidden="true" />
          <span>Xem Bản cam kết</span>
        </Link>
      </div>
      {isApiMode() ? <ApiStudentForm profile={profile} educationLevels={educationLevels} /> : <DemoStudentForm />}
    </section>
  );
}
