import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Briefcase, CheckCircle2, FileCheck2 } from 'lucide-react';
import useDemoAuth from '../auth/DemoAuthContext.jsx';
import TutorOccupationFieldset from '../../components/TutorOccupationFieldset.jsx';
import ApiSchoolSelect, { TUTOR_GROUPS } from '../../components/ApiSchoolSelect.jsx';
import { validateTutorOccupationProfile } from '../../data/schoolCatalog.js';
import '../../components/legal-compliance.css';

const branches = {
  student: { label: 'Sinh viên', specialty: 'Chuyên ngành' },
  university_lecturer: { label: 'Giảng viên đại học', specialty: 'Chuyên môn' },
  school_teacher: { label: 'Giáo viên đang công tác', specialty: 'Môn được phân công (cách nhau bằng dấu phẩy)' },
  other: { label: 'Khác' },
};

function ApiOccupationForm({ occupation, workplaces: initialWorkplaces, onSave }) {
  const [kind, setKind] = useState(occupation?.kind || 'student');
  const [schoolId, setSchoolId] = useState(occupation?.schoolId || '');
  const [schoolName, setSchoolName] = useState(occupation?.schoolName || '');
  const [schoolType, setSchoolType] = useState(occupation?.schoolType || '');
  const [workplaces, setWorkplaces] = useState(initialWorkplaces);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const other = kind === 'other';
  const teacher = kind === 'school_teacher';

  async function submit(event) {
    event.preventDefault();
    if (busy) return;
    setSaved(false);
    const fields = new FormData(event.currentTarget);
    const field = name => String(fields.get(name) || '').trim();
    const specialty = field('specialty');
    const assignedSubjects = [...new Set(specialty.split(',').map(value => value.trim()).filter(Boolean))];
    const occupationName = field('occupation');
    const workplaceName = field('workplace');
    if (!other && !schoolId) { setError('Vui lòng chọn trường trong danh mục.'); return; }
    if (other ? !occupationName || !workplaceName : !specialty || teacher && !assignedSubjects.length) {
      setError('Vui lòng điền đủ thông tin nghề nghiệp và đơn vị công tác.');
      return;
    }
    const payload = { occupation: { kind, ...(other ? { occupationName, workplaceName } : {
      schoolId, ...(kind === 'student' ? { major: specialty }
        : kind === 'university_lecturer' ? { expertise: specialty } : { assignedSubjects }),
    }) } };
    if (teacher && workplaces !== initialWorkplaces) payload.currentSchoolWorkplaceIds = workplaces.map(school => school.schoolId);
    setError('');
    setBusy(true);
    try {
      const result = await onSave(payload);
      if (result.ok) setSaved(true);
      else setError(result.error);
    } finally { setBusy(false); }
  }

  return <form noValidate onSubmit={submit} onChange={() => { setError(''); setSaved(false); }}>
    <fieldset disabled={busy} className="lgc-occ">
      <div className="lgc-occ__grid" role="radiogroup" aria-label="Nghề nghiệp gia sư">
        {Object.entries(branches).map(([key, branch]) => <button key={key} type="button" role="radio"
          className={`lgc-occ__card${kind === key ? ' is-active' : ''}`} aria-checked={kind === key}
          onClick={() => {
            if (kind === key) return;
            setKind(key); setSchoolId(''); setSchoolName(''); setSchoolType(''); setError(''); setSaved(false);
          }}>{branch.label}</button>)}
      </div>
      <div key={kind} className="lgc-occ__panel">
        {other ? <div className="lgc-occ__row-2">
          <label className="lgc-occ__field">Nghề nghiệp<input name="occupation" className="lgc-occ__input" required maxLength={200} defaultValue={occupation?.occupationName} /></label>
          <label className="lgc-occ__field">Đơn vị đang công tác<input name="workplace" className="lgc-occ__input" required maxLength={250} defaultValue={occupation?.workplaceName} /></label>
        </div> : <>
          <ApiSchoolSelect groups={TUTOR_GROUPS[kind]} value={schoolId} selectedName={schoolName} onChange={value => {
            setSchoolId(value);
            if (!value) { setSchoolName(''); setSchoolType(''); }
          }} onSelect={school => { setSchoolName(school?.schoolName || ''); setSchoolType(school?.schoolType || ''); }} />
          <label className="lgc-occ__field">{branches[kind].specialty}<input name="specialty" className="lgc-occ__input" required
            maxLength={teacher ? undefined : 200} defaultValue={occupation?.kind === kind ? occupation.major || occupation.expertise || occupation.assignedSubjects?.join(', ') : ''} /></label>
          {teacher && <>
            {schoolType && <p className="tutor-occ-school-type">Loại hình trường công tác · {schoolType === 'PUBLIC' ? 'Công lập' : 'Tư thục'}</p>}
            <details className="tutor-occ-details">
              <summary>Trường phổ thông khác đang công tác</summary>
              <ApiSchoolSelect groups={TUTOR_GROUPS.school_teacher} value="" required={false} selectionLabel="Thêm trường đang công tác"
                onChange={() => {}} onSelect={school => {
                  if (school && school.schoolId !== schoolId && !workplaces.some(row => row.schoolId === school.schoolId)) setWorkplaces([...workplaces, school]);
                }} />
              {workplaces.length > 0 && <ul className="tutor-occ-workplaces">{workplaces.map(school => <li key={school.schoolId} className="tutor-occ-workplace-item">
                <span>{school.schoolName}</span>
                <button type="button" className="tutor-occ-workplace-remove" onClick={() => {
                  setWorkplaces(workplaces.filter(row => row.schoolId !== school.schoolId)); setSaved(false);
                }} aria-label={`Bỏ ${school.schoolName}`}>Bỏ trường</button>
              </li>)}</ul>}
            </details>
            <p className="tutor-occ-notice">Giáo viên đang công tác cần báo cáo Hiệu trưởng trước khi dạy thêm ngoài nhà trường. <a
              href="/documents/mau-so-03-bao-cao-day-them.docx" download>Tải Mẫu số 03</a></p>
          </>}
        </>}
      </div>
      {error && <p role="alert" className="tutor-occ-feedback tutor-occ-feedback--error">{error}</p>}
      {saved && <p role="status" className="tutor-occ-feedback tutor-occ-feedback--success">Đã lưu hồ sơ nghề nghiệp.</p>}
      <div>
        <button type="submit" className="tutor-stitch-btn tutor-stitch-btn--primary">{busy ? 'Đang lưu…' : 'Lưu chức vụ & đơn vị'}</button>
      </div>
    </fieldset>
  </form>;
}

export default function TutorOccupationProfileCard({ profile, serverProfile, saveTutorOccupation }) {
  const { user, updateProfile } = useDemoAuth();
  const initialOcc = user?.occupationProfile || profile?.occupationProfile || {
    occupationType: 'university_lecturer',
    schoolId: 'sch-uni-hcm-hcmue',
    schoolIds: ['sch-uni-hcm-hcmue'],
    customOccupation: '',
    customWorkplace: '',
    specialty: 'Toán học & IELTS',
    schoolType: 'Công lập',
    declaredGeneralSchoolIds: [],
  };

  const [draft, setDraft] = useState(initialOcc);
  const [showValidation, setShowValidation] = useState(false);
  const [savedNotice, setSavedNotice] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  const handleSave = (event) => {
    event.preventDefault();
    setShowValidation(true);
    setSavedNotice('');
    setErrorMsg('');

    const check = validateTutorOccupationProfile(draft, initialOcc);
    if (!check.ok) {
      setErrorMsg(check.error);
      return;
    }

    updateProfile({
      occupationProfile: check.normalized,
      university: check.normalized.workplaceDisplay,
    });
    setDraft(check.normalized);
    setSavedNotice(
      `Đã lưu hồ sơ nghề nghiệp: ${check.normalized.occupationLabel} — ${check.normalized.workplaceDisplay}.`,
    );
  };

  return (
    <section
      className="tutor-stitch-card"
      aria-labelledby="tutor-occ-profile-heading"
      data-testid="tutor-occupation-profile-card"
    >
      <div className="tutor-stitch-card__head">
        <div className="tutor-stitch-card__title-group">
          <div className="tutor-stitch-card__icon-wrap">
            <Briefcase size={20} aria-hidden="true" />
          </div>
          <div>
            <h2 id="tutor-occ-profile-heading" className="tutor-stitch-card__title">
              Nghề nghiệp &amp; Đơn vị công tác
            </h2>
            <p className="tutor-stitch-card__desc">
              Khai báo chính xác thông tin nghề nghiệp để hiển thị trên hồ sơ gia sư của bạn.
            </p>
          </div>
        </div>
        <Link to="/policies?tab=commitments" className="lgc-btn lgc-btn--secondary">
          <FileCheck2 size={15} aria-hidden="true" />
          <span>Xem Bản cam kết</span>
        </Link>
      </div>

      {serverProfile ? <ApiOccupationForm occupation={serverProfile.occupation}
        workplaces={serverProfile.currentSchoolWorkplaces || []} onSave={saveTutorOccupation} /> :
      <form onSubmit={handleSave} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <TutorOccupationFieldset
          value={draft}
          onChange={(next) => {
            setDraft(next);
            setSavedNotice('');
            setErrorMsg('');
          }}
          legalFullName={user?.fullName || profile?.name || 'Trần Gia Bảo'}
          showValidation={showValidation}
        />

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
              Thông tin nghề nghiệp giúp học viên yên tâm hơn khi lựa chọn gia sư.
            </span>
          )}
          <button type="submit" className="tutor-stitch-btn tutor-stitch-btn--primary">
            Lưu chức vụ &amp; đơn vị
          </button>
        </div>
      </form>}
    </section>
  );
}
