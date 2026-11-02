import SchedulingStatus from '../scheduling/SchedulingStatus.jsx';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  MapPin,
  UserRound,
  GraduationCap,
  CalendarDays,
  CalendarCheck2,
  Clock,
  DollarSign,
  TrendingUp,
  Award,
  Star,
  CheckCircle2,
  AlertCircle,
  HelpCircle,
  ExternalLink,
  ChevronRight,
  Video,
  ListTodo,
  ShieldCheck,
  PhoneCall,
  Home,
  Check,
  Send,
  MoreVertical,
} from 'lucide-react';
import { useTutorProfile, useTutorIncome } from '../domain/DemoDomainContext.jsx';
import useDemoAuth from '../auth/DemoAuthContext.jsx';
import Button from '../../components/Button.jsx';
import Avatar from '../../components/Avatar.jsx';
import { formatFee } from '../../data/tutorClassSearch.js';
import useTutorWorkspace from './TutorWorkspaceState.jsx';
import { timeLabel } from '../../data/tutorSchedule.js';
import { isApiMode } from '../../api/mode.js';
import { incomeChartRatio } from '../../api/income.js';
import { tutorMoney } from '../../api/tutor.js';
import TNMIcon from '../../design-system/TNMIcon.jsx';

import TutorSidebar from './TutorSidebar.jsx';
import TutorHeader from './TutorHeader.jsx';
import TutorOnboarding from './TutorOnboarding.jsx';
import TutorFooter from './TutorFooter.jsx';
import './tutor-stitch.css';
import './tutor-profile-stitch.css';

function preferredDaysLabel(schedule = '') {
  return schedule.replace(/\s*\([^)]*\)\s*$/, '').trim() || 'Chưa có';
}

function DashboardRequests({ requests, onDecision, pending, scheduling }) {
  return (
    <section className="tutor-stitch-card" aria-labelledby="requests-title" style={{ marginTop: '1.5rem' }}>
      <div className="tutor-stitch-card__head">
        <div className="tutor-stitch-card__title-group">
          <div className="tutor-stitch-card__icon-wrap">
            <TNMIcon name="applications" size={24} />
          </div>
          <div>
            <h2 id="requests-title" className="tutor-stitch-card__title">
              Yêu cầu học mới ({pending})
            </h2>
            <p className="tutor-stitch-card__desc">Phụ huynh đang chờ bạn phản hồi lịch học</p>
          </div>
        </div>
        <Link to="/tutor/requests" className="tutor-stitch-btn tutor-stitch-btn--secondary" style={{ padding: '0.4rem 0.9rem', fontSize: '0.8rem' }}>
          Xem tất cả <ArrowRight size={14} />
        </Link>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
        {requests.map((request) => (
          <article
            key={request.id}
            className="reference-request"
            style={{
              padding: '1.15rem',
              borderRadius: 'var(--radius-md)',
              background: 'var(--surface-container-low)',
              border: '1px solid var(--surface-container)',
              display: 'flex',
              flexDirection: 'column',
              gap: '0.75rem',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '0.5rem' }}>
              <div>
                <span className="tutor-stitch-badge tutor-stitch-badge--primary" style={{ marginBottom: '0.35rem' }}>
                  {request.subject}
                </span>
                <h3 style={{ margin: '0 0 0.25rem', fontSize: '1.05rem', fontWeight: 700, color: 'var(--on-surface)' }}>
                  {request.learner}
                </h3>
              </div>
              <strong style={{ fontSize: '1.1rem', color: 'var(--primary)', fontWeight: 800 }}>
                {isApiMode() ? `${tutorMoney(request.feePerSessionMinor)} / buổi` : Number.isFinite(request.sessionFee) ? `${request.sessionFee.toLocaleString('vi-VN')}đ / buổi` : 'Chưa có mức phí'}
              </strong>
            </div>

            <div style={{ fontSize: '0.85rem', color: 'var(--on-surface-variant)', background: '#ffffff', padding: '0.65rem 0.85rem', borderRadius: 'var(--radius-sm)' }}>
              <p style={{ margin: '0 0 0.25rem' }}><strong>Mong muốn:</strong> {request.note}</p>
              <p style={{ margin: 0 }}><strong>Lịch học:</strong> {preferredDaysLabel(request.schedule)}</p>
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem', paddingTop: '0.35rem' }}>
              <span style={{ fontSize: '0.75rem', color: 'var(--outline)' }}>
                {request.parent ? `${request.parent} • ` : ''}{request.received}
              </span>

              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <Link className="tutor-stitch-btn tutor-stitch-btn--white" style={{ padding: '0.4rem 0.85rem', fontSize: '0.8rem' }} to={`/tutor/requests/${request.id}`}>
                  Xem chi tiết
                </Link>

                {request.status === 'pending' ? (
                  <>
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => onDecision(request.id, 'rejected')}
                      style={{ borderRadius: 'var(--radius-full)' }}
                    >
                      Từ chối
                    </Button>
                    <Button
                      size="sm"
                      disabled={scheduling?.requestId === request.id || (isApiMode() && !['reserved', 'bound'].includes(request.funding?.fundingStatus))}
                      title={isApiMode() && request.funding?.fundingStatus !== 'reserved' ? 'Người học cần giữ toàn bộ học phí trước khi gia sư nhận.' : undefined}
                      onClick={() => onDecision(request.id, 'accepted')}
                      style={{ borderRadius: 'var(--radius-full)' }}
                    >
                      Chấp nhận
                    </Button>
                  </>
                ) : (
                  <span
                    className={`tutor-stitch-badge ${request.status === 'accepted' ? 'tutor-stitch-badge--success flow-success' : 'tutor-stitch-badge--danger flow-error'}`}
                    role="status"
                  >
                    {request.status === 'accepted' ? 'Đã nhận' : 'Đã từ chối'}
                  </span>
                )}
              </div>
            </div>
          </article>
        ))}
        {!requests.length && (
          <div style={{ textAlign: 'center', padding: '2rem 1rem', background: 'var(--surface-container-low)', borderRadius: 'var(--radius-md)' }}>
            <TNMIcon name="no_applications" size={48} style={{ margin: '0 auto 0.5rem' }} />
            <p style={{ margin: 0, fontSize: '0.9rem', color: 'var(--on-surface-variant)' }}>Bạn đã phản hồi tất cả yêu cầu học mới.</p>
          </div>
        )}
      </div>
    </section>
  );
}

export default function TutorDashboard() {
  const [profile] = useTutorProfile();
  const income = useTutorIncome();
  const { user } = useDemoAuth();
  const [sidebarOpen, setSidebarOpen] = useState(false);

  const {
    requests: allRequests,
    lessons,
    decide,
    wallets,
    incomeSummary,
  } = useTutorWorkspace();

  const requests = allRequests.filter((item) => item.status === 'pending').slice(0, 3);
  const [error, setError] = useState('');
  const [scheduling, setScheduling] = useState(null);
  const [activeScheduleTab, setActiveScheduleTab] = useState('today');
  const nextLesson = lessons.filter(item => item.status === 'confirmed' && new Date(item.endsAt || `${item.date}T23:59:59`) > new Date()).sort((a,b) => `${a.date}:${a.start}`.localeCompare(`${b.date}:${b.start}`))[0];
  const scheduleDate = new Date();
  scheduleDate.setDate(scheduleDate.getDate() + (activeScheduleTab === 'tomorrow' ? 1 : 0));
  const scheduleKey = `${scheduleDate.getFullYear()}-${String(scheduleDate.getMonth()+1).padStart(2,'0')}-${String(scheduleDate.getDate()).padStart(2,'0')}`;

  // Interactive to-do micro-state
  const [tasks, setTasks] = useState(isApiMode() ? [] : [
    {
      id: 1,
      title: 'Ghi nhận xét buổi học hôm qua cho Em Bảo Ngọc',
      due: 'Hạn trước 17:00',
      desc: 'Phụ huynh đang chờ phiếu đánh giá tuần để theo dõi mức độ hiểu bài tập chương Hình không gian.',
      done: false,
      urgent: true,
    },
    {
      id: 2,
      title: 'Gửi đề thi thử Toán 9 - Kỳ thi tuyển sinh lần 2',
      due: 'Đề thi PDF',
      desc: 'Gửi file đính kèm qua hộp thoại tin nhắn học viên Nguyễn Hoàng Nam để học sinh chuẩn bị trước ca tối nay.',
      done: false,
      urgent: false,
    },
    {
      id: 3,
      title: 'Xác nhận lịch học bù ca Thứ 5 (Em Đỗ Minh Quân)',
      due: 'Thời khóa biểu',
      desc: 'Phụ huynh xin dời ca từ 17:30 sang 19:00 do học sinh bận kiểm tra trên trường.',
      done: false,
      urgent: false,
    },
  ]);

  const toggleTask = (taskId) => {
    setTasks((prev) =>
      prev.map((t) => (t.id === taskId ? { ...t, done: !t.done } : t))
    );
  };

  const pending = isApiMode() ? incomeSummary?.stats.pendingCount ?? 0 : allRequests.filter((item) => item.status === 'pending').length;

  const activeWallet = wallets?.[user?.id] || {};
  const availableBal = activeWallet.availableBalance ?? 0;
  const escrowBal = activeWallet.escrowBalance ?? 0;

  // Active lessons count
  const activeLessonsCount = isApiMode() ? incomeSummary?.stats.activeLessons ?? 0 : lessons.filter((l) => !['cancelled', 'completed'].includes(l.status)).length;
  const completedCount = isApiMode() ? incomeSummary?.stats.completedLessons ?? 0 : lessons.filter((l) => l.status === 'completed').length;
  const eligibleCount = isApiMode() ? incomeSummary?.stats.eligibleLessons ?? 0 : lessons.filter((l) => l.status !== 'cancelled').length;
  const ratingValue = Number.isFinite(profile?.rating) ? profile.rating : '—';
  const completionRate = isApiMode() ? incomeSummary?.stats.completionRate ?? null : eligibleCount ? Math.round(completedCount / eligibleCount * 100) : null;
  const monthlyTotal = income?.currentMonth?.total ?? 0;
  const incomeGoalPercent = isApiMode()
    ? Math.round(incomeChartRatio(monthlyTotal, 20000000n) * 100)
    : Math.min(100, Math.round(monthlyTotal / 20000000 * 100));

  return (
    <div className="tutor-stitch">
      {/* Mobile Sidebar Drawer */}
      {sidebarOpen && (
        <TutorSidebar
          open={sidebarOpen}
          onClose={() => setSidebarOpen(false)}
          pendingCount={pending}
        />
      )}

      {sidebarOpen && (
        <button
          className="workspace-scrim"
          type="button"
          onClick={() => setSidebarOpen(false)}
          aria-label="Đóng điều hướng"
        />
      )}

      {/* Modern Stitch Header */}
      <TutorHeader onOpen={() => setSidebarOpen(true)} />

      {/* Main Canvas */}
      <main className="tutor-stitch-container">
        {/* Breadcrumb Navigation */}
        <nav aria-label="Breadcrumb" className="tutor-stitch-breadcrumb">
          <Link to="/"><Home size={14} /> Trang chủ</Link>
          <ChevronRight size={14} />
          <span className="current">Bàn làm việc của bạn</span>
        </nav>

        {/* Top Header Hub */}
        <div className="tutor-stitch-page-head">
          <div className="tutor-stitch-page-head__title-group">
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <TNMIcon name="tutor_dashboard" size={36} />
                <h1>Bàn làm việc của bạn</h1>
              </div>
              <h2 className="sr-only">Xin chào, {profile?.name || user?.fullName || 'Trần Gia Bảo'}</h2>
              <span className="tutor-stitch-badge tutor-stitch-badge--secondary" style={{ padding: '0.35rem 0.75rem' }}>
                <Award size={14} /> Không gian gia sư · {isApiMode() ? 'Local' : 'Demo'}
              </span>
            </div>
            <p>
              Chào mừng trở lại, <strong style={{ color: 'var(--on-surface)' }}>{profile?.name || user?.fullName || 'Trần Gia Bảo'}</strong>. {isApiMode() ? 'Dữ liệu được tải từ tài khoản local backend hiện tại.' : 'Dữ liệu và thao tác được lưu trên thiết bị để trải nghiệm giao diện.'}
            </p>
            <div className="reference-stat sr-only" style={{ display: 'none' }}>
              <span>Yêu cầu học mới</span>
              <strong>{pending}</strong>
            </div>
          </div>

          <div className="tutor-stitch-page-head__actions">
            <Link to="/tutor/timetable" className="tutor-stitch-btn tutor-stitch-btn--secondary">
              <CalendarDays size={16} /> Cập nhật lịch rảnh
            </Link>
            <Link to="/tutor/profile" className="tutor-stitch-btn tutor-stitch-btn--primary">
              <ExternalLink size={16} /> Quản lý hồ sơ
            </Link>
          </div>
        </div>

        {/* Top 4 KPI Quad Cards */}
        <div className="tutor-stitch-kpis">
          {/* KPI 1: Income */}
          <div className="tutor-stitch-kpi-card" id="tutor-income">
            <div>
              <div className="tutor-stitch-kpi-card__top">
                <span className="tutor-stitch-kpi-card__label">{isApiMode() ? 'Học phí buổi đã hoàn tất' : 'Tổng thu nhập tháng này'}</span>
                <span style={{ fontSize: '0.75rem', color: 'var(--on-surface-variant)' }}>
                  Tháng {income?.currentMonth?.key ? `${income.currentMonth.key.slice(5)}/${income.currentMonth.key.slice(0, 4)}` : '10/2026'}
                </span>
                <div className="tutor-stitch-kpi-card__icon" style={{ background: 'var(--surface-container)', color: 'var(--primary)' }}>
                  <TNMIcon name="earnings_wallet" size={24} />
                </div>
              </div>
              <div className="tutor-stitch-kpi-card__value">
                {formatFee(monthlyTotal)}
              </div>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.35rem', fontSize: '0.78rem', color: 'var(--tertiary)', fontWeight: 700 }}>
                <span><TrendingUp size={14} /> {income?.currentMonth?.lessonCount ?? 0} {isApiMode() ? 'buổi hoàn tất · chưa quyết toán' : 'buổi hoàn tất trong dữ liệu demo'}</span>
                <Link to="/tutor/income" style={{ color: 'var(--primary)', textDecoration: 'none', fontSize: '0.78rem' }}>Xem thêm</Link>
              </div>
            </div>
            <div className="tutor-stitch-kpi-card__progress-wrap">
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.75rem', color: 'var(--on-surface-variant)' }}>
                <span>Mục tiêu minh họa 20.000.000 đ</span>
                <span style={{ fontWeight: 700, color: 'var(--primary)' }}>{incomeGoalPercent}%</span>
              </div>
              <div className="tutor-stitch-progress-bar">
                <div className="tutor-stitch-progress-fill" style={{ width: `${incomeGoalPercent}%` }} />
              </div>
            </div>
          </div>

          {/* KPI 2: Active Classes */}
          <div className="tutor-stitch-kpi-card">
            <div>
              <div className="tutor-stitch-kpi-card__top">
                <span className="tutor-stitch-kpi-card__label">Buổi học đang phụ trách</span>
                <div className="tutor-stitch-kpi-card__icon" style={{ background: 'var(--surface-container-high)', color: 'var(--primary)' }}>
                  <TNMIcon name="schedule" size={24} />
                </div>
              </div>
              <div className="tutor-stitch-kpi-card__value">
                {activeLessonsCount} <small style={{ fontSize: '0.9rem', fontWeight: 600, color: 'var(--on-surface-variant)' }}>buổi đã lên lịch</small>
              </div>
              <p className="tutor-stitch-kpi-card__sub">
                {isApiMode() ? 'Theo lịch đã lưu trên hệ thống' : 'Theo lịch đã lưu trong không gian demo'}
              </p>
            </div>
            <div className="tutor-stitch-kpi-card__progress-wrap">
              <span className="tutor-stitch-badge tutor-stitch-badge--success" style={{ width: '100%', justifyContent: 'center' }}>
                <CheckCircle2 size={13} /> Một lịch rảnh chung cho các môn
              </span>
            </div>
          </div>

          {/* KPI 3: Average Rating */}
          <div className="tutor-stitch-kpi-card">
            <div>
              <div className="tutor-stitch-kpi-card__top">
                <span className="tutor-stitch-kpi-card__label">Đánh giá trung bình</span>
                <div className="tutor-stitch-kpi-card__icon" style={{ background: 'var(--secondary-fixed)', color: 'var(--secondary)' }}>
                  <TNMIcon name="trophy_reward" size={24} />
                </div>
              </div>
              <div className="tutor-stitch-kpi-card__value">
                {ratingValue} <small style={{ fontSize: '0.9rem', fontWeight: 600, color: 'var(--on-surface-variant)' }}> / {isApiMode() ? '10' : '5.0'}</small>
              </div>
              <div style={{ display: 'flex', gap: '2px', color: '#fea619' }}>
                {[1, 2, 3, 4, 5].map((i) => (
                  <Star key={i} size={15} fill="currentColor" />
                ))}
              </div>
            </div>
            <div className="tutor-stitch-kpi-card__progress-wrap">
              <p style={{ margin: 0, fontSize: '0.78rem', color: 'var(--on-surface-variant)' }}>
                {isApiMode() ? 'Điểm đánh giá từ hồ sơ; chưa có dữ liệu khi hiển thị —' : 'Điểm đánh giá của hồ sơ minh họa'}
              </p>
            </div>
          </div>

          {/* KPI 4: Completion Rate */}
          <div className="tutor-stitch-kpi-card">
            <div>
              <div className="tutor-stitch-kpi-card__top">
                <span className="tutor-stitch-kpi-card__label">Tỷ lệ hoàn thành buổi</span>
                <div className="tutor-stitch-kpi-card__icon" style={{ background: 'var(--surface-container-highest)', color: 'var(--tertiary)' }}>
                  <TNMIcon name="progress_growth" size={24} />
                </div>
              </div>
              <div className="tutor-stitch-kpi-card__value" style={{ color: 'var(--tertiary)' }}>
                {completionRate === null ? '—' : `${completionRate}%`}
              </div>
              <p className="tutor-stitch-kpi-card__sub">
                {completedCount} / {eligibleCount} {isApiMode() ? 'buổi từ lịch đã lưu' : 'buổi trong dữ liệu demo'}
              </p>
            </div>
            <div className="tutor-stitch-kpi-card__progress-wrap">
              <span className="tutor-stitch-badge tutor-stitch-badge--success" style={{ width: '100%', justifyContent: 'center' }}>
                <ShieldCheck size={14} /> Theo trạng thái buổi học đã lưu
              </span>
            </div>
          </div>
        </div>

        {/* 12-Column Main Section */}
        <div className="tutor-stitch-grid">
          {/* ================= LEFT COLUMN: MAIN WORKFLOW (8 COLS) ================= */}
          <div className="tutor-stitch-col-main">
            {/* Urgent Imminent Session Banner */}
            <div className="tutor-stitch-urgent-banner">
              <div className="tutor-stitch-urgent-banner__inner">
                <div className="tutor-stitch-urgent-banner__body">
                  <div className="tutor-stitch-urgent-banner__icon">
                    <TNMIcon name="classroom_lesson" size={28} />
                  </div>
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.25rem' }}>
                      <span className="tutor-stitch-badge tutor-stitch-badge--secondary" style={{ textTransform: 'uppercase' }}>
                        {isApiMode() ? 'Buổi dạy tiếp theo' : 'Ca dạy minh họa'}
                      </span>
                      <span style={{ fontSize: '0.78rem', color: 'var(--on-primary-container)', display: 'flex', alignItems: 'center', gap: '0.25rem' }}>
                        <Clock size={12} /> Mẫu theo thiết kế Stitch
                      </span>
                    </div>
                    <h3 className="tutor-stitch-urgent-banner__title">
                      {isApiMode() ? nextLesson?.subject || 'Chưa có buổi dạy sắp tới' : 'Lớp Toán 9 Ôn Thi Tuyển Sinh Vào 10'}
                    </h3>
                    <div className="tutor-stitch-urgent-banner__meta">
                      <span>{isApiMode() ? nextLesson ? `${nextLesson.date} · ${timeLabel(nextLesson.start)}–${timeLabel(nextLesson.end)}` : 'Chưa có lịch' : 'Tối nay: 18:30 - 20:30'}</span>
                      <span>• {isApiMode() ? nextLesson?.learner || 'Chưa có người học' : 'Em Hoàng Nam'}</span>
                      <span style={{ color: 'var(--tertiary-fixed)', fontWeight: 700 }}>• {isApiMode() ? nextLesson?.format || 'Chưa xác định hình thức' : 'Học trực tiếp tại nhà'}</span>
                    </div>
                  </div>
                </div>

                <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                  <Link to="/tutor/timetable" className="tutor-stitch-btn tutor-stitch-btn--white" style={{ padding: '0.45rem 1rem', fontSize: '0.82rem' }}>
                    Điểm danh & Giáo án
                  </Link>
                  <button type="button" disabled title="Ca minh họa chưa có hành trình hoặc tọa độ để chỉ đường" className="tutor-stitch-btn" style={{ background: 'rgba(255,255,255,0.18)', color: '#ffffff', padding: '0.45rem 1rem', fontSize: '0.82rem' }}>
                    Chỉ đường
                  </button>
                </div>
              </div>
            </div>

            {/* Section: 4 Active Classes */}
            <section className="tutor-stitch-card">
              <div className="tutor-stitch-card__head">
                <div className="tutor-stitch-card__title-group">
                  <div className="tutor-stitch-card__icon-wrap">
                    <TNMIcon name="offerings" size={24} />
                  </div>
                  <div>
                    <h2 className="tutor-stitch-card__title">Tiến Độ Các Lớp Giảng Dạy</h2>
                    <p className="tutor-stitch-card__desc">Lộ trình bám sát học kỳ và các kỳ thi trọng điểm</p>
                  </div>
                </div>
                <Link to="/tutor/classes" className="tutor-stitch-btn tutor-stitch-btn--secondary" style={{ padding: '0.4rem 0.9rem', fontSize: '0.8rem' }}>
                  Xem tất cả lớp <ArrowRight size={14} />
                </Link>
              </div>
              <p className="tutor-stitch-card__desc" style={{ marginBottom: '1rem' }}>{isApiMode() ? 'Các buổi học từ lịch đã lưu; tiến độ chương trình chi tiết chưa có dữ liệu.' : 'Lộ trình minh họa theo thiết kế Stitch; tiến độ mẫu không phải nhật ký lớp đang hoạt động.'}</p>
              <div className="tutor-stitch-classes-grid">
                {isApiMode() ? lessons.slice(0, 4).map(lesson => <div key={lesson.id} className="tutor-stitch-class-item"><div><span className="tutor-stitch-badge tutor-stitch-badge--primary">{lesson.subject}</span><h4 className="tutor-stitch-class-item__title">{lesson.learner}</h4><p className="tutor-stitch-class-item__sub">{lesson.date} · {timeLabel(lesson.start)}–{timeLabel(lesson.end)}</p></div><Link to={`/tutor/classes/${lesson.requestId || lesson.id}`}>Chi tiết</Link></div>) : <>
                {/* Class 1 */}
                <div className="tutor-stitch-class-item">
                  <div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.5rem' }}>
                      <span className="tutor-stitch-badge tutor-stitch-badge--primary">Toán 9 Tuyển Sinh 10</span>
                      <span style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--secondary)' }}>Trực tiếp</span>
                    </div>
                    <h4 className="tutor-stitch-class-item__title">Em Nguyễn Hoàng Nam</h4>
                    <p className="tutor-stitch-class-item__sub">Lộ trình: Rèn bất đẳng thức & Hình học chuyên</p>
                  </div>
                  <div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.75rem', color: 'var(--on-surface-variant)', marginBottom: '0.25rem' }}>
                      <span>Tiến độ kỳ 2</span>
                      <strong style={{ color: 'var(--on-surface)' }}>18/24 buổi</strong>
                    </div>
                    <div className="tutor-stitch-progress-bar">
                      <div className="tutor-stitch-progress-fill" style={{ width: '75%' }} />
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '0.75rem', fontSize: '0.78rem' }}>
                      <span style={{ color: 'var(--on-surface-variant)' }}>Buổi tới: Tối nay 18:30</span>
                      <Link to="/tutor/requests/req-1" style={{ color: 'var(--primary)', fontWeight: 700, textDecoration: 'none' }}>Chi tiết</Link>
                    </div>
                  </div>
                </div>

                {/* Class 2 */}
                <div className="tutor-stitch-class-item">
                  <div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.5rem' }}>
                      <span className="tutor-stitch-badge tutor-stitch-badge--primary">Toán 10 Hình & Vectơ</span>
                      <span style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--tertiary)' }}>Online Meet</span>
                    </div>
                    <h4 className="tutor-stitch-class-item__title">Em Trần Bảo Ngọc</h4>
                    <p className="tutor-stitch-class-item__sub">Chương trình chuẩn GDPT mới 2018</p>
                  </div>
                  <div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.75rem', color: 'var(--on-surface-variant)', marginBottom: '0.25rem' }}>
                      <span>Tiến độ kỳ 2</span>
                      <strong style={{ color: 'var(--on-surface)' }}>14/20 buổi</strong>
                    </div>
                    <div className="tutor-stitch-progress-bar">
                      <div className="tutor-stitch-progress-fill" style={{ width: '70%' }} />
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '0.75rem', fontSize: '0.78rem' }}>
                      <span style={{ color: 'var(--on-surface-variant)' }}>Buổi tới: Thứ 5 (19:30)</span>
                      <Link to="/tutor/requests/req-2" style={{ color: 'var(--primary)', fontWeight: 700, textDecoration: 'none' }}>Chi tiết</Link>
                    </div>
                  </div>
                </div>

                {/* Class 3 */}
                <div className="tutor-stitch-class-item">
                  <div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.5rem' }}>
                      <span className="tutor-stitch-badge tutor-stitch-badge--primary">Toán 8 Nâng Cao</span>
                      <span style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--secondary)' }}>Trực tiếp</span>
                    </div>
                    <h4 className="tutor-stitch-class-item__title">Em Đỗ Minh Quân</h4>
                    <p className="tutor-stitch-class-item__sub">Đại số phân thức & định lý Talet</p>
                  </div>
                  <div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.75rem', color: 'var(--on-surface-variant)', marginBottom: '0.25rem' }}>
                      <span>Tiến độ kỳ 2</span>
                      <strong style={{ color: 'var(--on-surface)' }}>22/24 buổi</strong>
                    </div>
                    <div className="tutor-stitch-progress-bar">
                      <div className="tutor-stitch-progress-fill" style={{ width: '91%' }} />
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '0.75rem', fontSize: '0.78rem' }}>
                      <span style={{ color: 'var(--on-surface-variant)' }}>Buổi tới: Thứ 4 (17:30)</span>
                      <Link to="/tutor/requests/req-3" style={{ color: 'var(--primary)', fontWeight: 700, textDecoration: 'none' }}>Chi tiết</Link>
                    </div>
                  </div>
                </div>

                {/* Class 4 */}
                <div className="tutor-stitch-class-item">
                  <div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.5rem' }}>
                      <span className="tutor-stitch-badge tutor-stitch-badge--primary">Luyện Thi ĐGNL Toán ĐHQG</span>
                      <span style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--tertiary)' }}>Online Meet</span>
                    </div>
                    <h4 className="tutor-stitch-class-item__title">Nhóm 2 học sinh (12A1)</h4>
                    <p className="tutor-stitch-class-item__sub">Tư duy định lượng & Phân tích số liệu</p>
                  </div>
                  <div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.75rem', color: 'var(--on-surface-variant)', marginBottom: '0.25rem' }}>
                      <span>Tiến độ chuyên đề</span>
                      <strong style={{ color: 'var(--on-surface)' }}>8/16 buổi</strong>
                    </div>
                    <div className="tutor-stitch-progress-bar">
                      <div className="tutor-stitch-progress-fill" style={{ width: '50%' }} />
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '0.75rem', fontSize: '0.78rem' }}>
                      <span style={{ color: 'var(--on-surface-variant)' }}>Buổi tới: Thứ 7 (08:30)</span>
                      <Link to="/tutor/requests" style={{ color: 'var(--primary)', fontWeight: 700, textDecoration: 'none' }}>Chi tiết</Link>
                    </div>
                  </div>
                </div>
                </>}
              </div>
            </section>

            {/* Section: Schedule Today & Tomorrow */}
            <section className="tutor-stitch-card">
              <div className="tutor-stitch-card__head">
                <div className="tutor-stitch-card__title-group">
                  <div className="tutor-stitch-card__icon-wrap">
                    <TNMIcon name="schedule" size={24} />
                  </div>
                  <div>
                    <h2 className="tutor-stitch-card__title">Thời Khóa Biểu Hôm Nay & Ngày Mai</h2>
                    <p className="tutor-stitch-card__desc">Lịch ca dạy đã chốt cùng phụ huynh</p>
                  </div>
                </div>

                <div style={{ display: 'flex', gap: '4px', background: 'var(--surface-container-high)', padding: '3px', borderRadius: 'var(--radius-full)' }}>
                  <button
                    type="button"
                    aria-pressed={activeScheduleTab === 'today'}
                    onClick={() => setActiveScheduleTab('today')}
                    style={{
                      padding: '0.35rem 0.85rem',
                      borderRadius: 'var(--radius-full)',
                      border: 'none',
                      background: activeScheduleTab === 'today' ? '#ffffff' : 'transparent',
                      color: activeScheduleTab === 'today' ? 'var(--primary)' : 'var(--on-surface-variant)',
                      fontWeight: 700,
                      fontSize: '0.78rem',
                      cursor: 'pointer',
                      boxShadow: activeScheduleTab === 'today' ? 'var(--shadow-sm)' : 'none',
                    }}
                  >
                    Hôm nay (2 ca mẫu)
                  </button>
                  <button
                    type="button"
                    aria-pressed={activeScheduleTab === 'tomorrow'}
                    onClick={() => setActiveScheduleTab('tomorrow')}
                    style={{
                      padding: '0.35rem 0.85rem',
                      borderRadius: 'var(--radius-full)',
                      border: 'none',
                      background: activeScheduleTab === 'tomorrow' ? '#ffffff' : 'transparent',
                      color: activeScheduleTab === 'tomorrow' ? 'var(--primary)' : 'var(--on-surface-variant)',
                      fontWeight: 700,
                      fontSize: '0.78rem',
                      cursor: 'pointer',
                      boxShadow: activeScheduleTab === 'tomorrow' ? 'var(--shadow-sm)' : 'none',
                    }}
                  >
                    Ngày mai (1 ca mẫu)
                  </button>
                </div>
              </div>

              {isApiMode() ? (
                <div className="tutor-stitch-schedule-list">
                  {lessons.filter(lesson => lesson.date === scheduleKey).map(lesson => (
                    <div className="tutor-stitch-schedule-item" key={lesson.id}>
                      <div className="tutor-stitch-time-tag">
                        <strong>{timeLabel(lesson.start)}</strong>
                      </div>
                      <div>
                        <strong>{lesson.subject}</strong>
                        <p>{lesson.learner} · {lesson.format}</p>
                      </div>
                      <Link to={`/tutor/classes/${lesson.requestId || lesson.id}`}>Chi tiết</Link>
                    </div>
                  ))}
                  {!lessons.some(lesson => lesson.date === scheduleKey) && (
                    <div style={{ textAlign: 'center', padding: '1.5rem', color: 'var(--on-surface-variant)' }}>
                      <TNMIcon name="empty_classes" size={48} style={{ margin: '0 auto 0.5rem' }} />
                      <p>Chưa có buổi dạy trong ngày này.</p>
                    </div>
                  )}
                </div>
              ) : activeScheduleTab === 'today' ? (
                <div>
                  {/* Schedule Item 1 */}
                  <div className="tutor-stitch-schedule-item">
                    <div style={{ display: 'flex', alignItems: 'center', gap: '1rem' }}>
                      <div className="tutor-stitch-time-tag">
                        <span>CA 1</span>
                        <strong>18:30</strong>
                      </div>
                      <div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.2rem' }}>
                          <span style={{ fontSize: '1rem', fontWeight: 700, color: 'var(--on-surface)' }}>Toán 9 Chuyên Sâu</span>
                          <span className="tutor-stitch-badge tutor-stitch-badge--secondary">Tại nhà học sinh</span>
                        </div>
                        <p style={{ margin: 0, fontSize: '0.82rem', color: 'var(--on-surface-variant)' }}>
                          Học sinh: <strong style={{ color: 'var(--on-surface)' }}>Nguyễn Hoàng Nam</strong> • Địa chỉ: 242 Bà Hạt, P.9, Quận 10
                        </p>
                      </div>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                      <span className="tutor-stitch-badge tutor-stitch-badge--primary" style={{ background: '#ffffff' }}>120 phút</span>
                      <Link to="/tutor/timetable" className="tutor-stitch-btn tutor-stitch-btn--secondary" style={{ padding: '0.35rem 0.75rem', fontSize: '0.78rem' }}>
                        Điểm danh
                      </Link>
                    </div>
                  </div>

                  {/* Schedule Item 2 */}
                  <div className="tutor-stitch-schedule-item">
                    <div style={{ display: 'flex', alignItems: 'center', gap: '1rem' }}>
                      <div className="tutor-stitch-time-tag" style={{ background: 'var(--surface-container-highest)', color: 'var(--primary)' }}>
                        <span style={{ color: 'var(--on-surface-variant)' }}>CA 2</span>
                        <strong>20:45</strong>
                      </div>
                      <div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.2rem' }}>
                          <span style={{ fontSize: '1rem', fontWeight: 700, color: 'var(--on-surface)' }}>Toán 10 Chuyên Đề Vectơ</span>
                          <span className="tutor-stitch-badge tutor-stitch-badge--success">Google Meet</span>
                        </div>
                        <p style={{ margin: 0, fontSize: '0.82rem', color: 'var(--on-surface-variant)' }}>
                          Học sinh: <strong style={{ color: 'var(--on-surface)' }}>Trần Bảo Ngọc</strong> • Phòng học minh họa, chưa có liên kết thật
                        </p>
                      </div>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                      <button type="button" disabled title="Chưa có phòng học trực tuyến được liên kết" className="tutor-stitch-btn tutor-stitch-btn--primary" style={{ padding: '0.35rem 0.75rem', fontSize: '0.78rem' }}>
                        <Video size={14} /> Vào phòng
                      </button>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="tutor-stitch-schedule-item">
                  <div style={{ display: 'flex', alignItems: 'center', gap: '1rem' }}>
                    <div className="tutor-stitch-time-tag">
                      <span>CA 1</span>
                      <strong>17:30</strong>
                    </div>
                    <div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.2rem' }}>
                        <span style={{ fontSize: '1rem', fontWeight: 700, color: 'var(--on-surface)' }}>Toán 8 Nâng Cao</span>
                        <span className="tutor-stitch-badge tutor-stitch-badge--secondary">Tại nhà</span>
                      </div>
                      <p style={{ margin: 0, fontSize: '0.82rem', color: 'var(--on-surface-variant)' }}>
                        Học sinh: <strong style={{ color: 'var(--on-surface)' }}>Đỗ Minh Quân</strong> • 45 Lê Hồng Phong, P.2, Quận 5
                      </p>
                    </div>
                  </div>
                  <span className="tutor-stitch-badge tutor-stitch-badge--primary" style={{ background: '#ffffff' }}>90 phút</span>
                </div>
              )}
            </section>

            {/* Section: Today's To-Do List */}
            <section className="tutor-stitch-card">
              <div className="tutor-stitch-card__head">
                <div className="tutor-stitch-card__title-group">
                  <div className="tutor-stitch-card__icon-wrap">
                    <TNMIcon name="checklist" size={24} />
                  </div>
                  <div>
                    <h2 className="tutor-stitch-card__title">Việc Cần Làm Hôm Nay</h2>
                    <p className="tutor-stitch-card__desc">3 nhiệm vụ sư phạm cần hoàn tất</p>
                  </div>
                </div>
                <span className="tutor-stitch-badge tutor-stitch-badge--secondary">1 việc ưu tiên gấp</span>
              </div>

              <div>
                {tasks.map((task) => (
                  <div key={task.id} className={`tutor-stitch-todo-item ${task.done ? 'done' : ''}`}>
                    <input
                      type="checkbox"
                      id={`task-${task.id}`}
                      checked={task.done}
                      onChange={() => toggleTask(task.id)}
                    />
                    <label htmlFor={`task-${task.id}`} style={{ flex: 1, cursor: 'pointer' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.2rem', gap: '0.5rem' }}>
                        <span style={{ fontWeight: 700, fontSize: '0.95rem', color: 'var(--on-surface)' }}>{task.title}</span>
                        <span className={`tutor-stitch-badge ${task.urgent ? 'tutor-stitch-badge--danger' : 'tutor-stitch-badge--neutral'}`} style={{ fontSize: '0.7rem' }}>
                          {task.due}
                        </span>
                      </div>
                      <p style={{ margin: 0, fontSize: '0.82rem', color: 'var(--on-surface-variant)', lineHeight: 1.5 }}>
                        {task.desc}
                      </p>
                    </label>
                  </div>
                ))}
              </div>
            </section>

            {/* Pending Requests Component */}
            <DashboardRequests
              scheduling={scheduling}
              pending={pending}
              requests={requests}
              onDecision={async (id, status) => {
                const result = await decide(id, status);
                if (typeof result === 'string') setError(result);
                else {
                  setError('');
                  setScheduling(result);
                }
              }}
            />

            {scheduling && <SchedulingStatus key={scheduling.batchId} receipt={scheduling} />}
            {error && <p role="alert" style={{ color: 'var(--error)', marginTop: '0.5rem' }}>{error}</p>}
          </div>

          {/* ================= RIGHT COLUMN: SIDEBAR WIDGETS (4 COLS) ================= */}
          <div className="tutor-stitch-col-side">
            {/* Widget 1: Profile Summary Card */}
            <div id="tutor-profile-summary" className="tutor-stitch-widget">
              <div className="tutor-stitch-profile-card">
                <div className="tutor-stitch-profile-card__avatar">
                  <Avatar initials={profile?.name?.charAt(0) || 'G'} name={profile?.name || user?.fullName || 'Gia sư'} size="lg" />
                </div>
                <div style={{ minWidth: 0, flex: 1 }}>
                  <h3 className="tutor-stitch-profile-card__name">
                    {profile?.name || user?.fullName || 'Trần Gia Bảo'}
                  </h3>
                  <p style={{ margin: '0 0 2px', fontSize: '0.82rem', color: 'var(--on-surface-variant)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    {profile?.subjects || 'Chưa cập nhật môn dạy'}
                  </p>
                  <span style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--tertiary)' }}>
                    {Number.isFinite(profile?.rating) ? `★ ${profile.rating} / ${isApiMode() ? 10 : 5}` : 'Chưa có đánh giá'}
                  </span>
                </div>
              </div>

              <div className="tutor-stitch-info-list">
                <div className="tutor-stitch-info-row sr-only">
                  <span style={{ color: 'var(--on-surface-variant)' }}>Khu vực hỗ trợ:</span>
                  <strong style={{ color: 'var(--on-surface)' }}>{profile?.location || profile?.area || (isApiMode() ? 'Chưa có khu vực' : 'Thủ Đức')}</strong>
                </div>
                <div className="tutor-stitch-info-row">
                  <span style={{ color: 'var(--on-surface-variant)' }}>Học phí:</span>
                  <strong style={{ color: 'var(--on-surface)' }}>{isApiMode() ? 'Theo từng offering' : profile?.fee ? `${formatFee(Number(profile.fee))} / buổi (demo)` : 'Chưa cập nhật'}</strong>
                </div>
                <div className="tutor-stitch-info-row">
                  <span style={{ color: 'var(--on-surface-variant)' }}>Kinh nghiệm:</span>
                  <strong style={{ color: 'var(--on-surface)' }}>{isApiMode() ? 'Chưa có dữ liệu' : 'Hồ sơ minh họa'}</strong>
                </div>
                <div className="tutor-stitch-info-row">
                  <span style={{ color: 'var(--on-surface-variant)' }}>Trạng thái nhận lớp:</span>
                  <Link to="/tutor/timetable" style={{ color: 'var(--primary)', fontWeight: 700 }}>Xem lịch rảnh</Link>
                </div>
              </div>

              <Link to="/tutor/profile" className="tutor-stitch-btn tutor-stitch-btn--secondary" style={{ width: '100%' }}>
                Chỉnh sửa hồ sơ chi tiết
              </Link>
            </div>

            <details className="tutor-stitch-widget">
              <summary style={{ cursor: 'pointer', fontWeight: 700 }}>Checklist hồ sơ giảng dạy</summary>
              <TutorOnboarding />
            </details>

            {/* Widget 2: Fast Wallet Card */}
            <div className="tutor-stitch-widget">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.75rem' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                  <div style={{ width: '32px', height: '32px', borderRadius: '50%', background: 'var(--surface-container-high)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                    <TNMIcon name="earnings_wallet" size={20} />
                  </div>
                  <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 700 }}>Ví Thu Nhập Nhanh</h3>
                </div>
                <Link to="/tutor/wallet" style={{ fontSize: '0.8rem', color: 'var(--primary)', fontWeight: 700, textDecoration: 'none' }}>
                  Chi tiết ví
                </Link>
              </div>

              <div style={{ padding: '1rem', borderRadius: 'var(--radius-md)', background: 'var(--surface-container-low)', marginBottom: '0.75rem' }}>
                <span style={{ fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--on-surface-variant)', fontWeight: 700 }}>
                  Số dư khả dụng
                </span>
                <div style={{ fontSize: '1.65rem', fontWeight: 800, color: 'var(--on-surface)', margin: '0.25rem 0 0.5rem' }}>
                  {formatFee(typeof availableBal === 'string' ? BigInt(availableBal) : availableBal)}
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.78rem', color: 'var(--on-surface-variant)', borderTop: '1px solid var(--surface-container-high)', paddingTop: '0.5rem' }}>
                  <span>Tạm giữ ký quỹ:</span>
                  <strong style={{ color: 'var(--on-surface)' }}>{formatFee(typeof escrowBal === 'string' ? BigInt(escrowBal) : escrowBal)}</strong>
                </div>
              </div>

              <Link to="/tutor/wallet" className="tutor-stitch-btn tutor-stitch-btn--primary" style={{ width: '100%' }}>
                {isApiMode() ? 'Xem ví và lịch sử' : 'Nạp / rút tiền DEMO tự phục vụ'}
              </Link>
              <p style={{ margin: '0.5rem 0 0', fontSize: '0.75rem', color: 'var(--outline)', textAlign: 'center' }}>
                {isApiMode() ? 'TEST MONEY — NO REAL VALUE · Chưa hỗ trợ chi trả' : 'Ví demo trên thiết bị · Không chuyển tiền thật'}
              </p>
            </div>

            {/* Widget 3: New Match Requests */}
            <div className="tutor-stitch-widget" style={{ border: '2px solid rgba(79, 70, 229, 0.25)' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '0.75rem' }}>
                <div>
                  <h3 style={{ margin: '0 0 2px', fontSize: '1.05rem', fontWeight: 700, display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                    <TNMIcon name="applications" size={18} /> Yêu Cầu Đặt Lớp Mới
                  </h3>
                  <span style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--secondary)' }}>
                    {pending} yêu cầu đang chờ phản hồi
                  </span>
                </div>
                <span style={{ width: '10px', height: '10px', borderRadius: '50%', background: '#fea619', boxShadow: '0 0 0 3px rgba(254, 166, 25, 0.3)' }} />
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', marginBottom: '0.75rem' }}>
                {requests.slice(0, 2).map((request) => (
                  <Link key={request.id} to={`/tutor/requests/${request.id}`} style={{ padding: '0.75rem', borderRadius: 'var(--radius-sm)', background: 'var(--surface-container-low)', fontSize: '0.82rem', textDecoration: 'none', color: 'inherit' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: '.5rem', flexWrap: 'wrap', fontWeight: 700, marginBottom: '2px' }}>
                      <span>{request.subject}</span>
                      <span style={{ color: 'var(--tertiary)' }}>{isApiMode() ? `${tutorMoney(request.feePerSessionMinor)}/buổi` : Number.isFinite(request.sessionFee) ? `${formatFee(request.sessionFee)}/buổi` : 'Chưa có học phí'}</span>
                    </div>
                    <p style={{ margin: 0, color: 'var(--on-surface-variant)', fontSize: '0.78rem' }}>{request.learner}</p>
                  </Link>
                ))}
                {!requests.length && <p className="tutor-stitch-card__desc">Bạn đã phản hồi tất cả yêu cầu.</p>}
              </div>

              <Link to="/tutor/requests" className="tutor-stitch-btn" style={{ width: '100%', background: 'var(--secondary)', color: '#ffffff' }}>
                Xem chi tiết & Chấp nhận
              </Link>
            </div>

            {/* Widget 4: Emergency Hotline & Support */}
            <div className="tutor-stitch-widget" style={{ background: 'var(--surface-container-high)', border: 'none' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem', marginBottom: '0.5rem' }}>
                <div style={{ width: '36px', height: '36px', borderRadius: '50%', background: '#ffffff', color: 'var(--error)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                  <PhoneCall size={18} />
                </div>
                <div>
                  <h4 style={{ margin: 0, fontSize: '0.95rem', fontWeight: 700, color: 'var(--on-surface)' }}>Hỗ Trợ & Báo Cáo Sự Cố</h4>
                  <p style={{ margin: 0, fontSize: '0.75rem', color: 'var(--on-surface-variant)' }}>Kênh hỗ trợ mô phỏng của TutorNearMe</p>
                </div>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', background: '#ffffff', padding: '0.5rem 1rem', borderRadius: 'var(--radius-full)', marginTop: '0.75rem' }}>
                <Link to="/help" style={{ color: 'var(--primary)', fontWeight: 700 }}>Mở trung tâm hỗ trợ</Link>
                <span className="tutor-stitch-badge tutor-stitch-badge--neutral" style={{ fontSize: '0.7rem' }}>Demo</span>
              </div>
              <p style={{ margin: '0.5rem 0 0', fontSize: '0.72rem', color: 'var(--outline)', textAlign: 'center' }}>
                Không thay thế các dịch vụ cứu hộ hoặc số khẩn cấp tại địa phương.
              </p>
            </div>
          </div>
        </div>
      </main>
      <TutorFooter />
    </div>
  );
}
