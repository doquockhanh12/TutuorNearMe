import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, Circle } from 'lucide-react';
import { isApiMode } from '../../api/mode.js';
import { fetchTutorOfferings } from '../../api/tutorOfferings.js';
import { listCredentials } from '../../api/tutor-credentials.js';
import { fetchIdentityVerificationStatus } from '../../api/tutor.js';
import useDemoDomain from '../domain/DemoDomainContext.jsx';
import TNMIcon from '../../design-system/TNMIcon.jsx';
import { ScrollReveal, StaggerGroup, StaggerItem } from '../../design-system/motion/MotionSystem.jsx';

export function onboardingSteps(profile, availability = [], extra = {}) {
  const documents = profile?.verificationDocuments || [];
  const hasScheduleOrCourse =
    availability.some((r) => r.tutorId === profile?.id) ||
    (extra.courses || []).some((c) => c.tutorId === profile?.id) ||
    (extra.offerings || []).some((o) => o.tutorId === profile?.id && o.weeklySlots?.length > 0);
  return [
    { label: 'Thông tin cá nhân', done: Boolean(profile?.name && profile?.location), to: '/tutor/profile' },
    { label: 'Môn có thể dạy', done: Boolean(profile?.subjects?.length), to: '/tutor/profile' },
    { label: 'Cấp độ giảng dạy', done: Boolean(profile?.levels?.length), to: '/tutor/profile' },
    { label: 'Học phí mỗi buổi', done: Number.isFinite(profile?.price) && profile.price > 0, to: '/tutor/profile' },
    { label: 'Lịch khóa 4 tuần theo lớp', done: hasScheduleOrCourse, to: '/tutor/post-class' },
    { label: 'Hai mặt thẻ sinh viên', done: ['front', 'back'].every((side) => documents.some((d) => d.side === side)), to: '/tutor/profile' },
  ];
}

export default function TutorOnboarding() {
  const { profiles, tutorId, availability, tutorOfferings = [], fourWeekCourses = [] } = useDemoDomain();
  const profile = profiles.find((p) => p.id === tutorId);
  const apiMode = isApiMode();
  const [liveOfferings, setLiveOfferings] = useState(null);
  const [hasCredentials, setHasCredentials] = useState(false);
  const [verifiedIdentity, setVerifiedIdentity] = useState(false);

  useEffect(() => {
    if (!apiMode) return undefined;
    const controller = new AbortController();
    Promise.all([
      tutorOfferings.length ? Promise.resolve({ ok: true, data: tutorOfferings }) : fetchTutorOfferings({ page: 1, limit: 20 }),
      listCredentials(1, controller.signal),
      fetchIdentityVerificationStatus(controller.signal),
    ]).then(([offRes, credRes, ekycRes]) => {
      if (controller.signal.aborted) return;
      if (offRes?.ok && Array.isArray(offRes.data)) setLiveOfferings(offRes.data);
      if (credRes?.ok && Array.isArray(credRes.data?.data)) {
        setHasCredentials(credRes.data.data.some((doc) => !['removed', 'deletion_requested', 'purging', 'rejected'].includes(doc.status)));
      }
      if (ekycRes?.ok) {
        setVerifiedIdentity(ekycRes.data?.status === 'verified');
      }
    }).catch(() => {});
    return () => controller.abort();
  }, [apiMode, tutorOfferings.length]);

  const steps = onboardingSteps(profile, availability, {
    courses: fourWeekCourses,
    offerings: tutorOfferings,
  });
  if (apiMode) {
    const offerings = liveOfferings ?? tutorOfferings;
    const hasOfferingsFee = offerings.some((item) => {
      try { return BigInt(item.feePerSessionMinor || '0') > 0n; } catch { return false; }
    });
    const hasOfferingSchedule = offerings.some((item) => item.status === 'active' || item.schedule?.weeklySlots?.length > 0);
    const identityDone = Boolean(profile?.verified || verifiedIdentity);

    steps[1] = {
      label: 'Môn & gói giảng dạy',
      done: Boolean(profile?.subjects?.length || offerings.length),
      to: '/tutor/post-class',
    };
    steps[3] = {
      label: 'Học phí riêng từng gói môn',
      done: hasOfferingsFee,
      to: '/tutor/post-class',
    };
    steps[4] = {
      label: 'Lịch tuần theo từng gói môn',
      done: hasOfferingSchedule,
      to: '/tutor/post-class',
    };
    steps[5] = {
      label: hasCredentials && !identityDone ? 'eKYC & phê duyệt hồ sơ (đã có chứng chỉ)' : 'Danh tính eKYC và phê duyệt hồ sơ',
      done: identityDone && profile?.moderationStatus === 'approved',
      to: '/tutor/profile',
    };
  }
  const done = steps.filter((s) => s.done).length;
  const percent = Math.round((done / 6) * 100);

  return (
    <ScrollReveal
      as="section"
      className="tutor-stitch-card tutor-onboarding"
      aria-label="Checklist hồ sơ gia sư"
      variant="fade-up"
    >
      <div className="tutor-stitch-card__head" style={{ marginBottom: '1rem', alignItems: 'center' }}>
        <div className="tutor-stitch-card__title-group" style={{ display: 'flex', alignItems: 'center', gap: '1rem' }}>
          <span className="coral-illustration-stage" style={{ padding: '8px', borderRadius: '18px' }}>
            <TNMIcon name="goal_target" size={68} animated motion="lift" />
          </span>
          <div>
            <h2 className="tutor-stitch-card__title" style={{ fontSize: '1.1rem', margin: 0, fontWeight: 800 }}>
              Hoàn thiện hồ sơ giảng dạy
            </h2>
            <p className="tutor-stitch-card__desc" style={{ margin: '0.25rem 0 0', fontSize: '0.82rem' }}>
              Hồ sơ càng chi tiết, cơ hội phụ huynh gửi yêu cầu nhận lớp càng cao
            </p>
          </div>
        </div>
        <span className="tutor-stitch-badge tutor-stitch-badge--primary" style={{ fontWeight: 800, fontSize: '0.85rem' }}>
          {done}/6 bước · {percent}%
        </span>
      </div>

      <progress value={done} max={6} aria-label="Tiến độ hoàn thiện hồ sơ" style={{ display: 'none' }} />

      <div className="tutor-stitch-progress-bar" style={{ height: '10px', borderRadius: '99px', background: 'var(--surface-container-high)', overflow: 'hidden', marginBottom: '1.25rem' }}>
        <div
          className="tutor-stitch-progress-fill"
          style={{
            width: `${percent}%`,
            height: '100%',
            background: 'var(--brand-primary, #d83d2e)',
            borderRadius: '99px',
            transition: 'width 0.4s cubic-bezier(0.2, 0.8, 0.2, 1)',
          }}
        />
      </div>

      <StaggerGroup
        as="ul"
        className="tutor-onboarding__steps"
        style={{ listStyle: 'none', padding: 0, margin: 0, display: 'grid', gap: '0.5rem' }}
      >
        {steps.map((step) => (
          <StaggerItem as="li" key={step.label}>
            <Link
              to={step.to}
              className="tutor-onboarding__step-link"
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: '0.75rem',
                padding: '0.75rem 1rem',
                borderRadius: 'var(--radius-md, 14px)',
                background: step.done ? 'var(--surface-container-low)' : 'var(--surface-bright, #ffffff)',
                border: step.done ? '1px solid rgba(88, 204, 2, 0.32)' : '1px solid var(--surface-container-high, var(--surface-container))',
                textDecoration: 'none',
                color: 'var(--on-surface)',
                boxShadow: step.done ? '0 2px 8px rgba(16, 185, 129, 0.05)' : 'none',
                transition: 'transform 240ms var(--motion-spring-return), box-shadow 240ms ease, background 180ms ease',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                {step.done ? (
                  <CheckCircle2 size={20} color="var(--tertiary, #005338)" />
                ) : (
                  <Circle size={20} color="var(--primary, #d83d2e)" />
                )}
                <span className="tutor-onboarding__step-label" style={{ fontSize: '0.88rem', fontWeight: step.done ? 700 : 500 }}>
                  {step.label}
                </span>
              </div>
              <span
                className={`tutor-stitch-badge ${step.done ? 'tutor-stitch-badge--success' : 'tutor-stitch-badge--secondary'}`}
                style={{ fontSize: '0.75rem', padding: '0.25rem 0.65rem', fontWeight: 700 }}
              >
                {step.done ? 'Đã có' : 'Cần bổ sung'}
              </span>
            </Link>
          </StaggerItem>
        ))}
      </StaggerGroup>

      <p style={{ margin: '1rem 0 0', fontSize: '0.78rem', color: 'var(--outline)', lineHeight: 1.4 }}>
        {apiMode
          ? 'Bạn có thể bổ sung từng mục. Tải chứng chỉ hay khởi tạo eKYC không tự cấp xác minh; hệ thống eKYC/NFC và Admin sẽ kiểm tra độc lập.'
          : 'Bạn có thể bổ sung từng mục. Tải thẻ không tự cấp tích xanh; Admin cần xét duyệt hồ sơ demo.'}
      </p>
    </ScrollReveal>
  );
}
