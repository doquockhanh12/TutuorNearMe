import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Briefcase, CheckCircle2, FileCheck2 } from 'lucide-react';
import useDemoAuth from '../auth/DemoAuthContext.jsx';
import TutorOccupationFieldset from '../../components/TutorOccupationFieldset.jsx';
import { validateTutorOccupationProfile } from '../../data/schoolCatalog.js';
import '../../components/legal-compliance.css';

export default function TutorOccupationProfileCard({ profile }) {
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
      </form>
    </section>
  );
}
