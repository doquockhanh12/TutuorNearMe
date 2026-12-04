import { Link, useSearchParams } from 'react-router-dom';
import { ShieldCheck, MapPin, Clock, ArrowLeft, Shield } from 'lucide-react';
import { isApiMode } from '../../api/mode.js';
import useDemoDomain from '../domain/DemoDomainContext.jsx';
import { shortDate, timeLabel } from '../../data/tutorSchedule.js';
import Brand from '../../components/Brand.jsx';
import { isSpecificAddress } from './TutorClasses.jsx';
import TNMIcon from '../../design-system/TNMIcon.jsx';
import { ScrollReveal, StaggerGroup, StaggerItem, Interactive3DCard } from '../../design-system/motion/MotionSystem.jsx';

export default function TutorTripPage() {
  const [query] = useSearchParams();
  const { lessons, profiles, safetyLogs } = useDemoDomain();
  const lesson = lessons.find((l) => l.id === query.get('lesson'));
  const tutor = profiles.find((p) => p.id === lesson?.tutorId);
  const labels = {
    moving: 'Đang di chuyển tới buổi dạy',
    departing: 'Đang di chuyển tới buổi dạy',
    checkin: 'Đã đến nơi an toàn',
    checkout: 'Đã ra về an toàn',
    sos: 'Cảnh báo SOS demo',
  };

  const actionIcon = (action) => {
    switch (action) {
      case 'checkin':
        return (
          <span className="coral-badge-3d coral-badge-3d--verified" style={{ padding: '4px 8px' }}>
            <TNMIcon name="attendance_checkin" confirmed={true} size={34} motion="lift" />
          </span>
        );
      case 'checkout':
        return (
          <span className="coral-badge-3d coral-badge-3d--verified" style={{ padding: '4px 8px' }}>
            <TNMIcon name="attendance_checkout" confirmed={true} size={34} motion="lift" />
          </span>
        );
      case 'sos':
        return (
          <span className="coral-badge-3d" style={{ padding: '4px 8px', borderColor: '#fca5a5', background: '#fee2e2' }}>
            <TNMIcon name="emergency_sos" size={34} motion="pulse" />
          </span>
        );
      default:
        return (
          <span className="coral-badge-3d" style={{ padding: '4px 8px' }}>
            <TNMIcon name="safety_trip" size={34} motion="float" />
          </span>
        );
    }
  };

  if (isApiMode()) {
    return (
      <div className="tutor-trip-page">
        <header>
          <Brand />
          <Link to="/tutor/timetable" className="button button--secondary">Lịch dạy</Link>
        </header>
        <main>
          <div style={{ textAlign: 'center', marginBottom: '24px' }}>
            <div className="coral-illustration-stage" style={{ display: 'inline-flex', padding: '16px', borderRadius: '24px', marginBottom: '16px' }}>
              <TNMIcon name="trusted_support" size={120} animated motion="lift" />
            </div>
            <h1>Hành trình buổi dạy</h1>
            <p>Chia sẻ hành trình và theo dõi GPS chưa có API được duyệt. Không tạo liên kết công khai từ dữ liệu riêng tư của lớp học.</p>
          </div>
        </main>
      </div>
    );
  }

  const lessonSafetyLogs = safetyLogs.filter((log) => log.lessonId === lesson?.id);

  return (
    <div className="tutor-trip-page">
      <header>
        <Brand />
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          <Link to="/help" className="button button--secondary">Trợ giúp</Link>
        </div>
      </header>
      <main>
        <ScrollReveal
          className="tutor-trip-hero"
          variant="fade-up"
          style={{ display: 'flex', alignItems: 'center', gap: '20px', marginBottom: '24px', flexWrap: 'wrap' }}
        >
          <div className="coral-illustration-stage" style={{ padding: '14px', borderRadius: '24px', flexShrink: 0 }}>
            <TNMIcon name="safety_trip" size={120} animated motion="pulse" />
          </div>
          <div style={{ flex: 1, minWidth: '220px' }}>
            <h1 style={{ margin: '0 0 6px', fontSize: '1.7rem', fontWeight: 800, color: 'var(--text-primary, #0f172a)' }}>Hành trình buổi dạy demo</h1>
            <p style={{ margin: 0, color: 'var(--text-muted, #64748b)', fontSize: '0.9rem', lineHeight: 1.6 }}>
              Chỉ hiển thị dữ liệu được lưu trong trình duyệt này; không theo dõi GPS hoặc gửi thông báo tới người thân thật.
            </p>
          </div>
        </ScrollReveal>

        {!lesson ? (
          <ScrollReveal style={{ padding: '32px', textAlign: 'center', background: 'var(--surface-card, #ffffff)', borderRadius: '16px', border: '1px solid var(--border-default-color, #e2e8f0)', marginTop: '20px' }}>
            <p role="status" style={{ margin: 0, color: 'var(--text-muted, #64748b)' }}>Không tìm thấy buổi dạy trong dữ liệu demo của trình duyệt này.</p>
          </ScrollReveal>
        ) : (
          <div style={{ display: 'grid', gap: '20px', marginTop: '20px' }}>
            {/* Lesson overview card */}
            <ScrollReveal variant="fade-up">
              <Interactive3DCard
                as="section"
                maxTilt={3.5}
                liftPx={14}
                style={{ background: 'var(--surface-card, #ffffff)', border: '1px solid var(--border-default-color, #e2e8f0)', borderRadius: '20px', padding: '24px' }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '12px', marginBottom: '16px' }}>
                  <div>
                    <span className="tutor-stitch-badge tutor-stitch-badge--primary" style={{ marginBottom: '8px', display: 'inline-block' }}>
                      Buổi dạy demo
                    </span>
                    <h2 style={{ margin: '4px 0 8px', fontSize: '1.35rem', fontWeight: 800, color: 'var(--text-primary, #0f172a)' }}>
                      {lesson.subject} · {tutor?.name || 'Gia sư chưa có thông tin'}
                    </h2>
                  </div>
                </div>

                <div style={{ display: 'grid', gap: '10px', fontSize: '0.92rem', color: 'var(--text-secondary, #334155)' }}>
                  <p style={{ margin: 0, display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <Clock size={18} color="var(--brand-primary, #d83d2e)" />
                    <strong>Thời gian:</strong> {shortDate(lesson.date)} · {timeLabel(lesson.start)}–{timeLabel(lesson.end)}
                  </p>
                  {isSpecificAddress(lesson.place || lesson.address) && (
                    <p style={{ margin: 0, display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <MapPin size={18} color="var(--brand-primary, #d83d2e)" />
                      <strong>Địa điểm:</strong> {lesson.place || lesson.address}
                    </p>
                  )}
                </div>
              </Interactive3DCard>
            </ScrollReveal>

            {/* Safety logs timeline */}
            <ScrollReveal
              as="section"
              variant="fade-up"
              delay={0.1}
              style={{ background: 'var(--surface-card, #ffffff)', border: '1px solid var(--border-default-color, #e2e8f0)', borderRadius: '20px', padding: '24px', boxShadow: 'var(--shadow-sm, 0 4px 16px rgba(19, 27, 46, 0.04))' }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '16px' }}>
                <ShieldCheck size={24} color="var(--status-success, #005338)" />
                <h2 style={{ margin: 0, fontSize: '1.25rem', fontWeight: 800 }}>Nhật ký an toàn</h2>
              </div>

              {lessonSafetyLogs.length ? (
                <StaggerGroup
                  as="ol"
                  style={{ listStyle: 'none', padding: 0, margin: 0, display: 'grid', gap: '12px' }}
                >
                  {lessonSafetyLogs.map((log) => (
                    <StaggerItem
                      as="li"
                      key={log.id}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '12px',
                        padding: '12px 16px',
                        borderRadius: '14px',
                        background: log.action === 'sos' ? 'var(--status-danger-bg, #fef2f2)' : 'var(--surface-warm, #f8fafc)',
                        border: log.action === 'sos' ? '1px solid var(--status-danger-border, #fecaca)' : '1px solid var(--border-default-color, #e2e8f0)',
                        fontSize: '0.88rem',
                        transition: 'transform 240ms var(--motion-spring-return), box-shadow 240ms ease',
                      }}
                    >
                      <div style={{ flexShrink: 0 }}>
                        {actionIcon(log.action)}
                      </div>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <strong style={{ color: log.action === 'sos' ? 'var(--status-danger, #dc2626)' : 'var(--text-primary, #0f172a)' }}>
                          {labels[log.action] || log.action}
                        </strong>
                        <span style={{ margin: '0 6px', color: 'var(--text-muted, #94a3b8)' }}>·</span>
                        <span style={{ color: 'var(--text-muted, #64748b)' }}>
                          {new Date(log.timestamp || log.createdAt).toLocaleString('vi-VN')}
                        </span>
                      </div>
                    </StaggerItem>
                  ))}
                </StaggerGroup>
              ) : (
                <p style={{ margin: 0, color: 'var(--text-muted, #64748b)', fontSize: '0.9rem' }}>
                  Chưa có hoạt động an toàn được ghi nhận.
                </p>
              )}
            </ScrollReveal>
          </div>
        )}
      </main>
    </div>
  );
}
