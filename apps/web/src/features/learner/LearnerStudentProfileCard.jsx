import { useState } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, FileCheck2, GraduationCap } from 'lucide-react';
import useDemoAuth from '../auth/DemoAuthContext.jsx';
import SchoolTreeSelect from '../../components/SchoolTreeSelect.jsx';
import {
  GENERAL_SCHOOL_GROUPS,
  findSchoolById,
  isK12GeneralStudentGrade,
} from '../../data/schoolCatalog.js';
import { canonicalPostClassCatalog } from '../../data/canonicalDemoData.js';
import '../../components/legal-compliance.css';

export default function LearnerStudentProfileCard() {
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
    updateProfile({
      studentProfile: {
        fullName: fullName.trim(),
        grade,
        schoolId: requiresK12School ? schoolId : '',
        schoolName: requiresK12School ? schoolNode?.schoolName || '' : otherInstitution.trim(),
        otherInstitution: requiresK12School ? '' : otherInstitution.trim(),
      },
    });
    setSavedNotice('Đã lưu hồ sơ học viên thực tế — sẵn sàng tự điền 1 chạm khi đăng tin tìm gia sư.');
  };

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
    </section>
  );
}
