import { Link } from 'react-router-dom';
import { CheckCircle2, Circle } from 'lucide-react';
import { isApiMode } from '../../api/mode.js';
import useDemoDomain from '../domain/DemoDomainContext.jsx';
import TNMIcon from '../../design-system/TNMIcon.jsx';

export function onboardingSteps(profile, availability = []) {
  const documents = profile?.verificationDocuments || [];
  return [
    { label: 'Thông tin cá nhân', done: Boolean(profile?.name && profile?.location), to: '/tutor/profile' },
    { label: 'Môn có thể dạy', done: Boolean(profile?.subjects?.length), to: '/tutor/profile' },
    { label: 'Cấp độ giảng dạy', done: Boolean(profile?.levels?.length), to: '/tutor/profile' },
    { label: 'Học phí mỗi buổi', done: Number.isFinite(profile?.price) && profile.price > 0, to: '/tutor/profile' },
    { label: 'Đăng ký lịch rảnh', done: availability.some((r) => r.tutorId === profile?.id), to: '/tutor/timetable' },
    { label: 'Hai mặt thẻ sinh viên', done: ['front', 'back'].every((side) => documents.some((d) => d.side === side)), to: '/tutor/profile' },
  ];
}

export default function TutorOnboarding() {
  const { profiles, tutorId, availability, tutorOfferings = [] } = useDemoDomain();
  const profile = profiles.find((p) => p.id === tutorId);
  const steps = onboardingSteps(profile, availability);
  if (isApiMode()) {
    steps[3] = { label: 'Học phí riêng từng gói môn', done: tutorOfferings.some((item) => BigInt(item.feePerSessionMinor || '0') > 0n), to: '/tutor/profile' };
    steps[5] = { label: 'Danh tính và phê duyệt chuyên môn', done: profile?.verified && profile?.moderationStatus === 'approved', to: '/tutor/profile' };
  }
  const done = steps.filter((s) => s.done).length;
  const percent = Math.round((done / 6) * 100);

  return (
    <section className="tutor-stitch-card tutor-onboarding" aria-label="Checklist hồ sơ gia sư">
      <div className="tutor-stitch-card__head" style={{ marginBottom: '1rem' }}>
        <div className="tutor-stitch-card__title-group">
          <TNMIcon name="goal_target" size={32} motion="lift" />
          <div>
            <h2 className="tutor-stitch-card__title" style={{ fontSize: '1.05rem', margin: 0 }}>
              Hoàn thiện hồ sơ giảng dạy
            </h2>
            <p className="tutor-stitch-card__desc" style={{ margin: '0.2rem 0 0', fontSize: '0.8rem' }}>
              Hồ sơ càng chi tiết, cơ hội phụ huynh gửi yêu cầu nhận lớp càng cao
            </p>
          </div>
        </div>
        <span className="tutor-stitch-badge tutor-stitch-badge--primary" style={{ fontWeight: 800 }}>
          {done}/6 bước · {percent}%
        </span>
      </div>

      <progress value={done} max={6} aria-label="Tiến độ hoàn thiện hồ sơ" style={{ display: 'none' }} />

      <div className="tutor-stitch-progress-bar" style={{ height: '8px', borderRadius: '99px', background: 'var(--surface-container-high)', overflow: 'hidden', marginBottom: '1.25rem' }}>
        <div
          className="tutor-stitch-progress-fill"
          style={{
            width: `${percent}%`,
            height: '100%',
            background: 'linear-gradient(90deg, var(--primary) 0%, var(--tertiary) 100%)',
            borderRadius: '99px',
            transition: 'width 0.4s cubic-bezier(0.2, 0.8, 0.2, 1)',
          }}
        />
      </div>

      <ul className="tutor-onboarding__steps" style={{ listStyle: 'none', padding: 0, margin: 0, display: 'grid', gap: '0.5rem' }}>
        {steps.map((step) => (
          <li key={step.label}>
            <Link
              to={step.to}
              className="tutor-onboarding__step-link"
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: '0.75rem',
                padding: '0.65rem 0.85rem',
                borderRadius: 'var(--radius-sm)',
                background: step.done ? 'var(--surface-container-low)' : 'transparent',
                textDecoration: 'none',
                color: 'var(--on-surface)',
                transition: 'background 0.15s ease',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem' }}>
                {step.done ? (
                  <CheckCircle2 size={18} color="var(--tertiary)" />
                ) : (
                  <Circle size={18} color="var(--secondary)" />
                )}
                <span className="tutor-onboarding__step-label" style={{ fontSize: '0.86rem', fontWeight: step.done ? 600 : 500 }}>
                  {step.label}
                </span>
              </div>
              <span
                className={`tutor-stitch-badge ${step.done ? 'tutor-stitch-badge--success' : 'tutor-stitch-badge--secondary'}`}
                style={{ fontSize: '0.72rem', padding: '0.2rem 0.55rem' }}
              >
                {step.done ? 'Đã có' : 'Cần bổ sung'}
              </span>
            </Link>
          </li>
        ))}
      </ul>

      <p style={{ margin: '1rem 0 0', fontSize: '0.78rem', color: 'var(--outline)', lineHeight: 1.4 }}>
        Bạn có thể bổ sung từng mục. Tải thẻ không tự cấp tích xanh; Admin cần xét duyệt hồ sơ demo.
      </p>
    </section>
  );
}
