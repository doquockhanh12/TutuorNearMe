import { Link, useSearchParams } from 'react-router-dom';
import { ShieldCheck, MapPin, Clock, ArrowLeft, Shield } from 'lucide-react';
import { isApiMode } from '../../api/mode.js';
import useDemoDomain from '../domain/DemoDomainContext.jsx';
import { shortDate, timeLabel } from '../../data/tutorSchedule.js';
import Brand from '../../components/Brand.jsx';
import { isSpecificAddress } from './TutorClasses.jsx';
import TNMIcon from '../../design-system/TNMIcon.jsx';

export default function TutorTripPage() {
  const [query] = useSearchParams();
  const { lessons, profiles, safetyLogs } = useDemoDomain();
  const lesson = lessons.find((l) => l.id === query.get('lesson'));
  const tutor = profiles.find((p) => p.id === lesson?.tutorId);
  const labels = {
    moving: 'Bắt đầu di chuyển',
    checkin: 'Đã đến nơi an toàn',
    checkout: 'Đã ra về an toàn',
    sos: 'Cảnh báo SOS demo',
  };

  const actionIcon = (action) => {
    switch (action) {
      case 'checkin':
        return <TNMIcon name="attendance_checkin" confirmed={true} size={24} motion="lift" />;
      case 'checkout':
        return <TNMIcon name="attendance_checkout" confirmed={true} size={24} motion="lift" />;
      case 'sos':
        return <TNMIcon name="emergency_sos" size={24} motion="pulse" />;
      default:
        return <TNMIcon name="safety_trip" size={24} motion="float" />;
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
            <TNMIcon name="trusted_support" size={64} motion="lift" />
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
        <div style={{ display: 'flex', alignItems: 'center', gap: '16px', marginBottom: '16px' }}>
          <TNMIcon name="safety_trip" size={56} motion="pulse" />
          <div>
            <h1 style={{ margin: '0 0 6px', fontSize: '1.6rem', fontWeight: 800 }}>Hành trình buổi dạy demo</h1>
            <p style={{ margin: 0, color: 'var(--text-muted, #64748b)', fontSize: '0.88rem' }}>
              Chỉ hiển thị dữ liệu được lưu trong trình duyệt này; không theo dõi GPS hoặc gửi thông báo tới người thân thật.
            </p>
          </div>
        </div>

        {!lesson ? (
          <div style={{ padding: '32px', textAlign: 'center', background: '#ffffff', borderRadius: '16px', border: '1px solid #e2e8f0', marginTop: '20px' }}>
            <p role="status" style={{ margin: 0, color: '#64748b' }}>Không tìm thấy buổi dạy trong dữ liệu demo của trình duyệt này.</p>
          </div>
        ) : (
          <div style={{ display: 'grid', gap: '20px', marginTop: '20px' }}>
            {/* Lesson overview card */}
            <section style={{ background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: '20px', padding: '24px', boxShadow: '0 4px 16px rgba(19, 27, 46, 0.04)' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '12px', marginBottom: '16px' }}>
                <div>
                  <span className="tutor-stitch-badge tutor-stitch-badge--primary" style={{ marginBottom: '8px', display: 'inline-block' }}>
                    Buổi dạy demo
                  </span>
                  <h2 style={{ margin: '4px 0 8px', fontSize: '1.35rem', fontWeight: 800, color: '#0f172a' }}>
                    {lesson.subject} · {tutor?.name || 'Gia sư chưa có thông tin'}
                  </h2>
                </div>
              </div>

              <div style={{ display: 'grid', gap: '10px', fontSize: '0.92rem', color: '#334155' }}>
                <p style={{ margin: 0, display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <Clock size={18} color="var(--primary, #3525cd)" />
                  <strong>Thời gian:</strong> {shortDate(lesson.date)} · {timeLabel(lesson.start)}–{timeLabel(lesson.end)}
                </p>
                {isSpecificAddress(lesson.place || lesson.address) && (
                  <p style={{ margin: 0, display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <MapPin size={18} color="var(--primary, #3525cd)" />
                    <strong>Địa điểm:</strong> {lesson.place || lesson.address}
                  </p>
                )}
              </div>
            </section>

            {/* Safety logs timeline */}
            <section style={{ background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: '20px', padding: '24px', boxShadow: '0 4px 16px rgba(19, 27, 46, 0.04)' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '16px' }}>
                <ShieldCheck size={24} color="#005338" />
                <h2 style={{ margin: 0, fontSize: '1.25rem', fontWeight: 800 }}>Nhật ký an toàn</h2>
              </div>

              {lessonSafetyLogs.length ? (
                <ol style={{ listStyle: 'none', padding: 0, margin: 0, display: 'grid', gap: '12px' }}>
                  {lessonSafetyLogs.map((log) => (
                    <li
                      key={log.id}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '12px',
                        padding: '12px 16px',
                        borderRadius: '12px',
                        background: log.action === 'sos' ? '#fef2f2' : '#f8fafc',
                        border: log.action === 'sos' ? '1px solid #fecaca' : '1px solid #f1f5f9',
                        fontSize: '0.88rem',
                      }}
                    >
                      <div style={{ flexShrink: 0 }}>
                        {actionIcon(log.action)}
                      </div>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <strong style={{ color: log.action === 'sos' ? '#dc2626' : '#0f172a' }}>
                          {labels[log.action] || log.action}
                        </strong>
                        <span style={{ margin: '0 6px', color: '#94a3b8' }}>·</span>
                        <span style={{ color: '#64748b' }}>
                          {new Date(log.timestamp || log.createdAt).toLocaleString('vi-VN')}
                        </span>
                      </div>
                    </li>
                  ))}
                </ol>
              ) : (
                <p style={{ margin: 0, color: '#64748b', fontSize: '0.9rem' }}>
                  Chưa có hoạt động an toàn được ghi nhận.
                </p>
              )}
            </section>
          </div>
        )}
      </main>
    </div>
  );
}
