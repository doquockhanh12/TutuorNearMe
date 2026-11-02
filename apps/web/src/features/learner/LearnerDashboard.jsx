import { useLayoutEffect } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  BookOpen,
  CalendarDays,
  Heart,
  Search,
  MapPin,
  Wallet,
  ShieldCheck,
  Lock,
  FileText,
} from 'lucide-react';
import { isApiMode } from '../../api/mode.js';
import useDemoAuth from '../auth/DemoAuthContext.jsx';
import useDemoDomain, { useSavedTutors } from '../domain/DemoDomainContext.jsx';
import Avatar from '../../components/Avatar.jsx';
import Badge from '../../components/Badge.jsx';
import TNMIcon from '../../design-system/TNMIcon.jsx';
import { useScheduledTutors } from '../tutor/TutorWorkspaceState.jsx';
import { useLearnerRequests } from '../domain/DemoDomainContext.jsx';
import { requestLabel, requestTone } from '../domain/statusMetadata.js';
import LearnerHeader from './LearnerHeader.jsx';
import LearnerAccountPanel from './LearnerAccountPanel.jsx';
import './search.css';
import './dashboard.css';
import './learner-stitch-workspace.css';

export default function LearnerDashboard() {
  const { user } = useDemoAuth();
  const { lessons, wallets } = useDemoDomain();
  const ownedLessons = lessons.filter((lesson) => lesson.learnerId === user.id);
  const wallet = wallets?.[user.id];
  const balance = isApiMode()
    ? wallet?.availableBalance == null
      ? 'Chưa tải được số dư'
      : BigInt(wallet.availableBalance).toLocaleString('vi-VN')
    : (wallet?.availableBalance || 0).toLocaleString('vi-VN');

  const tutors = useScheduledTutors();
  const [saved, setSaved] = useSavedTutors();
  const [requests] = useLearnerRequests();
  const savedTutors = tutors.filter((tutor) => saved.includes(tutor.id));
  const confirmed = requests.filter((request) => request.status === 'accepted' && !request.completed);
  const initials = (user.fullName || user.username)
    .split(' ')
    .slice(-2)
    .map((part) => part[0])
    .join('');

  useLayoutEffect(() => {
    window.scrollTo({ top: 0, behavior: 'instant' });
  }, []);

  return (
    <div className="public-page public-page--learner learner-search-page learner-dashboard-page learner-stitch density-comfortable">
      <LearnerHeader stitch />
      <main id="main-content" className="learner-container learner-dashboard-main">
        <header className="stitch-workspace-heading">
          <div>
            <span className="learner-dashboard-kicker">TÀI KHOẢN CỦA BẠN</span>
            <h1>Hồ sơ học viên & Quản lý tài khoản</h1>
            <p>Thông tin cá nhân, lịch học và ví học viên — cùng một nơi để bạn dễ theo dõi.</p>
          </div>
          <span className="stitch-status">
            <TNMIcon name="certificate_verified" size={18} decorative />
            {isApiMode() ? 'Hồ sơ API local' : 'Thông tin demo'}
          </span>
        </header>

        {/* Highlight KPI Stats with Coral Bloom Icons */}
        <div className="learner-dashboard-stats">
          <Stat
            icon={BookOpen}
            tnmIcon="my_classes"
            value={ownedLessons.filter((lesson) => lesson.status === 'completed').length}
            label="Buổi học đã hoàn tất"
            to="/learner/schedule"
          />
          <Stat
            icon={CalendarDays}
            tnmIcon="schedule"
            value={confirmed.length}
            label="Yêu cầu đã xác nhận"
            to="/requests"
          />
          <Stat
            icon={Heart}
            tnmIcon="favorite"
            value={savedTutors.length}
            label="Gia sư đã lưu"
            to="#saved-tutors"
            anchor
          />
          <Stat
            icon={Wallet}
            tnmIcon="wallet_balance"
            value={`${balance}đ`}
            label={isApiMode() ? 'Số dư ví khả dụng' : 'Số dư ví demo khả dụng'}
            to="/learner/wallet"
          />
        </div>

        <div className="learner-dashboard-grid">
          <div className="learner-dashboard-column">
            {/* Identity Profile Banner */}
            <section className="stitch-profile-identity">
              <Avatar initials={initials} name={user.fullName || user.username} size="lg" />
              <div>
                <h2>{user.fullName || user.username}</h2>
                <p>
                  @{user.username} · {user.accountType === 'parent' ? 'Phụ huynh' : 'Người học'}
                </p>
                <span>
                  {isApiMode() ? 'Hồ sơ cá nhân từ API local' : 'Hồ sơ cá nhân trong bản demo'}
                </span>
              </div>
              <Link to="/learner/search" className="stitch-text-link">
                <Search size={18} /> Tìm gia sư
              </Link>
            </section>

            {/* Profile & Address Information Panels */}
            <LearnerAccountPanel />
            <LearnerAccountPanel addressOnly />

            {/* Saved Tutors Section */}
            <section className="learner-dashboard-panel" id="saved-tutors">
              <div className="learner-dashboard-section-head">
                <div>
                  <span className="learner-dashboard-kicker">DANH SÁCH QUAN TÂM</span>
                  <h2>
                    <Heart size={21} />
                    Gia sư đã lưu <span className="learner-dashboard-count">{savedTutors.length}</span>
                  </h2>
                </div>
              </div>
              {savedTutors.length ? (
                <div className="learner-dashboard-saved-list">
                  {savedTutors.map((tutor) => (
                    <article key={tutor.id}>
                      <Avatar initials={tutor.initials} name={tutor.name} tone={tutor.avatarTone} />
                      <div>
                        <Link to={`/tutors/${tutor.id}`}>
                          <strong>{tutor.name}</strong>
                        </Link>
                        <p>{tutor.subjects.join(' · ')}</p>
                        <small>
                          <MapPin size={14} />
                          {tutor.location} · {tutor.price?.toLocaleString('vi-VN') || 'Chưa có giá'}đ/buổi
                        </small>
                      </div>
                      <button
                        className="learner-dashboard-unsave"
                        aria-label={`Bỏ lưu ${tutor.name}`}
                        onClick={() => setSaved(saved.filter((id) => id !== tutor.id))}
                      >
                        <Heart size={19} fill="currentColor" />
                      </button>
                    </article>
                  ))}
                </div>
              ) : (
                <Empty
                  icon={Heart}
                  tnmIcon="favorite"
                  title="Lưu lại gia sư bạn yêu thích"
                  text="Nhấn biểu tượng trái tim trên hồ sơ gia sư để dễ tìm lại và so sánh."
                />
              )}
              <Link className="learner-dashboard-text-link" to="/learner/search">
                Khám phá thêm gia sư <ArrowRight size={16} />
              </Link>
            </section>
          </div>

          <aside className="learner-dashboard-column">
            {/* Wallet Summary */}
            <section className="stitch-panel stitch-wallet-summary">
              <h2>
                <Wallet size={21} /> Tài khoản học phí & Phương thức liên kết
              </h2>
              <div className="stitch-mini-balance">
                <span>{isApiMode() ? 'Số dư khả dụng · Ledger local' : 'Số dư khả dụng · demo'}</span>
                <strong>{balance}đ</strong>
                <Link to="/learner/wallet">
                  Quản lý ví <ArrowRight size={16} />
                </Link>
              </div>
              <p>Chưa liên kết ngân hàng hoặc ví điện tử. Không có giao dịch tiền thật.</p>
              <button type="button" disabled className="stitch-disabled-action">
                <Lock size={16} /> Liên kết ngân hàng — chờ API bảo mật
              </button>
            </section>

            {/* KYC Identity */}
            <section className="stitch-panel">
              <h2>
                <ShieldCheck size={21} /> Định danh pháp lý (KYC)
              </h2>
              <span className="stitch-status">
                {isApiMode()
                  ? `KYC: ${user.identityStatus || user.kycStatus || 'Chưa có trạng thái'}`
                  : 'Chưa kết nối trạng thái xác minh'}
              </span>
              <p>
                {isApiMode()
                  ? 'Trạng thái do API xác thực trả về. KYC local là test fixture; không chứng minh quy trình provider CCCD thực tế.'
                  : 'Hồ sơ demo không xác nhận danh tính pháp lý. Trạng thái KYC sẽ lấy từ API bảo mật khi được kết nối.'}
              </p>
              <dl className="stitch-legal-fields">
                <div>
                  <dt>{isApiMode() ? 'Tên hiển thị trong hồ sơ' : 'Họ tên trong hồ sơ demo'}</dt>
                  <dd>{user.fullName || 'Chưa cập nhật'}</dd>
                </div>
                <div>
                  <dt>Ngày sinh pháp lý</dt>
                  <dd>Chưa có dữ liệu</dd>
                </div>
                <div>
                  <dt>Số căn cước</dt>
                  <dd>Chưa có dữ liệu</dd>
                </div>
              </dl>
              <button type="button" disabled className="stitch-disabled-action">
                <FileText size={16} /> Tải giấy tờ — chưa khả dụng
              </button>
              <small>Không lưu giấy tờ định danh vào demo storage.</small>
            </section>

            {/* Learning Requests */}
            <section className="learner-dashboard-panel" id="learning-requests">
              <div className="learner-dashboard-section-head">
                <div>
                  <span className="learner-dashboard-kicker">THEO DÕI KẾT NỐI</span>
                  <h2>
                    <BookOpen size={21} />
                    Yêu cầu học gần đây
                  </h2>
                </div>
              </div>
              {requests.length ? (
                <div className="learner-dashboard-request-list">
                  {requests
                    .slice(-3)
                    .reverse()
                    .map((request) => {
                      const tutor = tutors.find((item) => item.id === request.tutorId);
                      return (
                        <Link to={`/requests/${request.id}`} key={request.id}>
                          <div>
                            <strong>{request.subject}</strong>
                            <ArrowRight size={17} />
                          </div>
                          <p>
                            {tutor?.name || 'Gia sư'} · {request.goal}
                          </p>
                          <Badge tone={requestTone(request)}>{requestLabel(request)}</Badge>
                        </Link>
                      );
                    })}
                </div>
              ) : (
                <Empty
                  icon={BookOpen}
                  tnmIcon="empty_classes"
                  title="Chưa có yêu cầu học"
                  text="Chọn gia sư phù hợp và gửi yêu cầu ngay từ hồ sơ của họ."
                />
              )}
              <Link className="learner-dashboard-text-link" to="/requests">
                Xem tất cả yêu cầu <ArrowRight size={16} />
              </Link>
            </section>

            {/* Confirmed Schedule */}
            <section className="learner-dashboard-schedule">
              <span className="learner-dashboard-kicker">SẮP XẾP VIỆC HỌC</span>
              <h2>
                <CalendarDays size={21} />
                Lịch đã xác nhận
              </h2>
              {confirmed.length ? (
                confirmed.map((request) => (
                  <Link key={request.id} to={`/requests/${request.id}`}>
                    <strong>{request.subject}</strong>
                    <span>{request.schedule}</span>
                    <small>{tutors.find((tutor) => tutor.id === request.tutorId)?.name}</small>
                  </Link>
                ))
              ) : (
                <p>Lịch học sẽ xuất hiện khi yêu cầu của bạn được xác nhận.</p>
              )}
              <p className="learner-dashboard-note">
                {isApiMode()
                  ? 'Lịch xác nhận từ máy chủ; xem chi tiết để kiểm tra lịch và học phí snapshot.'
                  : 'Lịch từ yêu cầu demo; xem chi tiết để kiểm tra các khung giờ đã chọn.'}
              </p>
            </section>
          </aside>
        </div>

        {/* Support & Appeals */}
        <section className="stitch-panel stitch-support-panel">
          <div>
            <h2>
              <ShieldCheck size={24} /> Trung tâm Khiếu nại & Báo cáo Sự cố Học viên
            </h2>
            <p>
              Theo dõi sự cố liên quan đến buổi học và gửi kháng cáo với thông tin đã có trong bản demo.
            </p>
            <Link className="learner-dashboard-primary-link" to="/appeals">
              Kháng cáo <ArrowRight size={18} aria-hidden="true" />
            </Link>
          </div>
          <div>
            <h3>Hỗ trợ hồ sơ và việc học</h3>
            <p>
              Chuẩn bị mã buổi học, thời gian và mô tả sự việc. Dữ liệu demo chưa được đối soát qua hệ thống
              thực tế.
            </p>
            <Link className="stitch-text-link" to="/help">
              Mở trung tâm trợ giúp <ArrowRight size={16} />
            </Link>
          </div>
        </section>

        <p className="learner-dashboard-demo-note">
          {isApiMode()
            ? 'Dữ liệu được đọc từ API local theo tài khoản đăng nhập. TEST MONEY — NO REAL VALUE.'
            : 'Dữ liệu prototype được lưu trên trình duyệt này, chưa đồng bộ với thiết bị khác.'}
        </p>
      </main>
    </div>
  );
}

function Stat({ icon: Icon, tnmIcon, value, label, to, anchor }) {
  const content = (
    <>
      {tnmIcon ? (
        <TNMIcon name={tnmIcon} size={42} className="learner-dashboard-stat-icon" decorative />
      ) : (
        <Icon size={22} />
      )}
      <div>
        <strong>{value}</strong>
        <span>{label}</span>
      </div>
      <ArrowRight size={17} />
    </>
  );
  return anchor ? <a href={to}>{content}</a> : <Link to={to}>{content}</Link>;
}

function Empty({ icon: Icon, tnmIcon, title, text }) {
  return (
    <div className="learner-dashboard-empty">
      {tnmIcon ? (
        <TNMIcon name={tnmIcon} size={54} animated decorative />
      ) : (
        <Icon size={27} />
      )}
      <strong>{title}</strong>
      <p>{text}</p>
    </div>
  );
}
