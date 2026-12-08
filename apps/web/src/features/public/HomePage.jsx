import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import {
  ArrowRight,
  Award,
  CalendarDays,
  Check,
  CheckCircle2,
  ShieldCheck,
  Sparkles,
  Star,
} from 'lucide-react';
import CinematicScene from '../../review/CinematicScene.jsx';
import { PublicDialog, PublicFooter, PublicHeader, SectionHead } from './PublicChrome.jsx';
import LandingPortalGate from './portal/LandingPortalGate.jsx';
import RoleSelectModal from './RoleSelectModal.jsx';
import useDemoAuth from '../auth/DemoAuthContext.jsx';
import { defaultDestination } from '../auth/authUtils.js';
import { isApiMode } from '../../api/mode.js';

export default function HomePage() {
  const apiMode = isApiMode();
  const { user } = useDemoAuth();
  const { hash } = useLocation();

  const [showRoleModal, setShowRoleModal] = useState(false);
  const [dialog, setDialog] = useState(null);
  const [consultName, setConsultName] = useState('');
  const [consultPhone, setConsultPhone] = useState('');
  const [consultRole, setConsultRole] = useState('learner');
  const [consultTopic, setConsultTopic] = useState('find_tutor');
  const [consultNote, setConsultNote] = useState('');
  const [consulted, setConsulted] = useState(false);

  useEffect(() => {
    if (!hash) return;
    const targetId = hash.replace(/^#/, '');
    const target = document.getElementById(targetId);
    if (target) {
      target.scrollIntoView({ behavior: 'smooth' });
    }
  }, [hash]);

  const workspacePath = user ? defaultDestination(user.role) : null;
  const workspaceBenefitLabel =
    user?.role === 'tutor'
      ? 'Vào không gian dạy ngay'
      : user?.role === 'learner'
        ? 'Vào không gian học ngay'
        : 'Vào không gian của bạn';

  const handleConsultSubmit = (e) => {
    e.preventDefault();
    setConsulted(true);
  };

  const scrollToPortal = () => {
    document.getElementById('portal')?.scrollIntoView({ behavior: 'smooth' });
  };

  return (
    <LandingPortalGate kind="home">
      {({ replayIntro }) => (
        <div className="public-page public-page--home nl-v4">
      <PublicHeader
        kind="home"
        onInfo={(title, text) => setDialog({ title, text })}
        onRegister={() => setShowRoleModal(true)}
      />

      <main>
        {/* SECTION 1: HERO NỀN TẢNG TỔNG QUAN */}
        <section className="public-hero public-hero--home">
          <CinematicScene kind="home" />
          <div className="public-wrap public-hero__grid">
            <div className="public-hero__copy">
              <span className="public-hero__eyebrow">
                HỌC ĐÚNG NGƯỜI · HỌC ĐÚNG CÁCH
              </span>
              <h1>
                Tìm đúng gia sư.
                <br />
                Học đúng cách.
                <br />
                Tiến bộ rõ ràng.
              </h1>
              <p>
                Chọn gia sư theo môn học, khu vực, lịch rảnh và ngân sách. Xem hồ sơ rõ ràng trước khi kết nối.
              </p>
              <div className="public-hero__actions">
                <button
                  type="button"
                  className="public-btn public-btn--yellow"
                  onClick={scrollToPortal}
                >
                  Bắt đầu ngay <ArrowRight size={18} aria-hidden="true" />
                </button>
                {user ? (
                  <Link className="public-btn public-btn--outline" to={workspacePath}>
                    Vào không gian của bạn
                  </Link>
                ) : (
                  <button
                    type="button"
                    className="public-btn public-btn--outline"
                    onClick={() => setShowRoleModal(true)}
                  >
                    Đăng ký thành viên
                  </button>
                )}
              </div>
              {apiMode ? <div className="public-hero__proof">
                <span><ShieldCheck size={16} aria-hidden="true" /> Hồ sơ gia sư được xét duyệt</span>
                <span><CalendarDays size={16} aria-hidden="true" /> Học trực tuyến và tại nhà</span>
              </div> : <div className="public-hero__proof">
                <span>
                  <strong>1.200+</strong> hồ sơ đã xác thực
                </span>
                <span>
                  <strong>15.000+</strong> buổi học kết nối
                </span>
                <span>
                  <strong>100%</strong> bảo vệ quyền lợi
                </span>
                <span>
                  <Star size={16} fill="currentColor" aria-hidden="true" /> <strong>4.9/5</strong> đánh giá chất lượng
                </span>
                <span>
                  <ShieldCheck size={16} aria-hidden="true" /> <strong>Xác thực 100%</strong> kiểm duyệt hồ sơ
                </span>
              </div>}
            </div>
          </div>
        </section>

        {/* SECTION 2: KHỐI CHIA ĐÔI MÀN HÌNH (DUAL CHOICE SPLIT PORTAL) */}
        <section className="public-portal-split" id="portal">
          <div className="public-wrap">
            <SectionHead
              kicker="LỰA CHỌN KHÔNG GIAN CỦA BẠN"
              title="Bạn tham gia TutorNearMe với vai trò nào?"
              text="Chọn đúng cổng trải nghiệm để tiếp cận tính năng và tiện ích được thiết kế chuyên biệt cho nhu cầu của bạn."
            />

            <div className="public-portal-split__grid">
              {/* NỬA TRÁI: DÀNH CHO NGƯỜI HỌC & PHỤ HUYNH */}
              <div className="public-portal-card public-portal-card--learner">
                <span className="public-portal-card__badge">DÀNH CHO NGƯỜI HỌC &amp; PHỤ HUYNH</span>
                <h3>Bạn đang tìm gia sư chất lượng cao?</h3>
                <p className="public-portal-card__desc">
                  Tiếp cận mạng lưới sinh viên và gia sư đã xác minh hồ sơ, học phí cố định minh bạch theo từng buổi, không phí ẩn.
                </p>
                <img
                  className="public-portal-card__image"
                  src="/images/home-learner-hero.svg"
                  alt="Người học tìm kiếm gia sư"
                  width={800}
                  height={500}
                  loading="lazy"
                  onError={(e) => { e.currentTarget.hidden = true; }}
                />
                <ul className="public-portal-card__bullets">
                  <li>
                    <Check size={18} aria-hidden="true" />
                    <span>Duyệt hồ sơ gia sư đã xác minh bằng cấp, chứng chỉ và trường đại học.</span>
                  </li>
                  <li>
                    <Check size={18} aria-hidden="true" />
                    <span>Bộ lọc chuyên sâu theo môn học, khu vực gần bạn và mức học phí mong muốn.</span>
                  </li>
                  <li>
                    <Check size={18} aria-hidden="true" />
                    <span>Trải nghiệm học thử buổi đầu, theo dõi lịch và tiến độ từng buổi học minh bạch.</span>
                  </li>
                </ul>
                <div className="public-portal-card__actions">
                  <Link to="/learner" className="public-btn public-btn--blue">
                    Khám phá Cổng Người học <ArrowRight size={18} aria-hidden="true" />
                  </Link>
                </div>
              </div>

              {/* NỬA PHẢI: DÀNH CHO GIA SƯ & NGƯỜI DẠY KÈM */}
              <div className="public-portal-card public-portal-card--tutor">
                <span className="public-portal-card__badge">DÀNH CHO GIA SƯ &amp; NGƯỜI DẠY KÈM</span>
                <h3>Bạn muốn kết nối lớp dạy phù hợp?</h3>
                <p className="public-portal-card__desc">
                  Biến kiến thức chuyên môn thành thu nhập xứng đáng với sự chủ động tối đa về lịch rảnh,
                  địa điểm dạy và mức thù lao.
                </p>
                <img
                  className="public-portal-card__image"
                  src="/images/home-tutor-hero.svg"
                  alt="Gia sư nhận lớp dạy kèm"
                  width={800}
                  height={500}
                  loading="lazy"
                  onError={(e) => { e.currentTarget.hidden = true; }}
                />
                <ul className="public-portal-card__bullets">
                  <li>
                    <Check size={18} aria-hidden="true" />
                    <span>Chủ động chọn lớp học theo khu vực địa lý thuận tiện và khung thời gian rảnh.</span>
                  </li>
                  <li>
                    <Check size={18} aria-hidden="true" />
                    <span>Tự do đề xuất học phí phù hợp với năng lực chuyên môn và thâm niên giảng dạy.</span>
                  </li>
                  <li>
                    <Check size={18} aria-hidden="true" />
                    <span>Đảm bảo thù lao minh bạch, có hệ thống hỗ trợ giải quyết tranh chấp công bằng.</span>
                  </li>
                </ul>
                <div className="public-portal-card__actions">
                  <Link to="/tutor" className="public-btn public-btn--red">
                    Khám phá Cổng Gia sư <ArrowRight size={18} aria-hidden="true" />
                  </Link>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* SECTION 3: 4 NĂNG LỰC NỀN TẢNG CỐT LÕI */}
        <section className="public-features" id="features">
          <div className="public-wrap">
            <SectionHead
              kicker="GIÁ TRỊ CỐT LÕI CỦA TUTORNEARME"
              title="Nền tảng kết nối dựa trên sự minh bạch & tin cậy."
              text="Chúng tôi xây dựng các giải pháp toàn diện giúp việc dạy và học trở nên thuận tiện, an toàn và đạt hiệu quả tối ưu."
            />

            <div className="public-features__grid">
              <div className="public-feature-card">
                <div className="public-feature-card__icon">
                  <ShieldCheck size={26} aria-hidden="true" />
                </div>
                <h3>Xác thực hồ sơ đa tầng</h3>
                <p>
                  Kiểm duyệt thẻ sinh viên, văn bằng chứng chỉ và thông tin cá nhân kỹ lưỡng trước khi
                  công khai trên hệ thống.
                </p>
              </div>

              <div className="public-feature-card">
                <div className="public-feature-card__icon">
                  <CalendarDays size={26} aria-hidden="true" />
                </div>
                <h3>Quản lý lịch học thông minh</h3>
                <p>
                  Khớp nối khung giờ rảnh tự động, linh hoạt thỏa thuận dời lịch khi bận và nhắc nhở
                  lịch học trước giờ hẹn.
                </p>
              </div>

              <div className="public-feature-card">
                <div className="public-feature-card__icon">
                  <Award size={26} aria-hidden="true" />
                </div>
                <h3>Bảo vệ quyền lợi 2 chiều</h3>
                <p>
                  Chính sách đối soát minh bạch, cơ chế giải quyết sự cố công bằng với quy tắc cảnh cáo
                  và bảo vệ tài khoản nghiêm minh.
                </p>
              </div>

              <div className="public-feature-card">
                <div className="public-feature-card__icon">
                  <CheckCircle2 size={26} aria-hidden="true" />
                </div>
                <h3>Theo dõi tiến độ &amp; Học phí</h3>
                <p>
                  Rõ ràng mức phí từng buổi học, không phát sinh phụ phí ẩn, lưu trữ lịch sử học tập
                  và ghi nhận phản hồi đa chiều.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* SECTION 4: KHỞI ĐẦU DỄ DÀNG & ĐẶC QUYỀN KHI ĐĂNG KÝ */}
        <section className="public-benefits" id="benefits">
          <div className="public-wrap">
            <SectionHead
              kicker="QUYỀN LỢI THÀNH VIÊN"
              title="Khởi đầu dễ dàng. Đặc quyền trọn vẹn khi có tài khoản."
              text="Quy trình 3 bước tinh gọn giúp bạn tiếp cận dịch vụ dạy & học ngay lập tức cùng đầy đủ quyền lợi dành cho thành viên."
            />

            <div className="public-benefits__grid">
              {/* CỘT TRÁI: 3 BƯỚC QUY TRÌNH */}
              <div className="public-benefits__steps">
                <div className="public-benefit-step">
                  <b>01</b>
                  <div>
                    <h4>Đăng ký tài khoản miễn phí</h4>
                    <p>
                      Chỉ mất 1 phút tạo tài khoản bằng email hoặc số điện thoại để mở khóa toàn bộ quyền
                      lợi trên nền tảng.
                    </p>
                  </div>
                </div>

                <div className="public-benefit-step">
                  <b>02</b>
                  <div>
                    <h4>Chọn cổng vai trò &amp; Kết nối</h4>
                    <p>
                      Truy cập Cổng Người học để tìm kiếm gia sư đúng nhu cầu, hoặc Cổng Gia sư để thiết lập
                      hồ sơ nhận lớp.
                    </p>
                  </div>
                </div>

                <div className="public-benefit-step">
                  <b>03</b>
                  <div>
                    <h4>Bắt đầu buổi học an tâm</h4>
                    <p>
                      Thống nhất lịch học và theo dõi trạng thái học phí xuyên suốt
                      toàn bộ quá trình học tập.
                    </p>
                  </div>
                </div>
              </div>

              {/* CỘT PHẢI: CARD ĐẶC QUYỀN */}
              <div className="public-benefits__card">
                <span className="public-kicker" style={{ color: 'var(--nl-gold, #ffde59)' }}>
                  ĐẶC QUYỀN THÀNH VIÊN
                </span>
                <h3>Tạo tài khoản hôm nay, mở khóa đầy đủ tiện ích</h3>
                <p>
                  Trải nghiệm đầy đủ tính năng tương tác chuyên sâu dành cho thành viên:
                </p>

                <ul className="public-benefits__list">
                  <li>
                    <Sparkles size={18} aria-hidden="true" />
                    <span>Học phí cố định minh bạch theo từng buổi, không phí ẩn</span>
                  </li>
                  <li>
                    <Sparkles size={18} aria-hidden="true" />
                    <span>Lưu không giới hạn hồ sơ &amp; cơ hội yêu thích</span>
                  </li>
                  <li>
                    <Sparkles size={18} aria-hidden="true" />
                    <span>Theo dõi yêu cầu học và lịch học đã chốt</span>
                  </li>
                  <li>
                    <Sparkles size={18} aria-hidden="true" />
                    <span>Hỗ trợ khiếu nại &amp; đối soát sự cố 24/7 từ Admin</span>
                  </li>
                </ul>

                {user ? (
                  <Link className="public-btn public-btn--yellow" to={workspacePath}>
                    {workspaceBenefitLabel} <ArrowRight size={18} aria-hidden="true" />
                  </Link>
                ) : (
                  <button
                    type="button"
                    className="public-btn public-btn--yellow"
                    onClick={() => setShowRoleModal(true)}
                  >
                    Đăng ký miễn phí ngay <ArrowRight size={18} aria-hidden="true" />
                  </button>
                )}
              </div>
            </div>
          </div>
        </section>

        {/* SECTION 5: TƯ VẤN ĐỊNH HƯỚNG NỀN TẢNG */}
        <section className="public-section public-consult" id="consult">
          <div className="public-wrap public-consult__grid">
            <div className="public-consult__photo public-consult__photo--fallback">
              <img
                src="/images/home-consult-hero.svg"
                alt="Đội ngũ cố vấn trao đổi định hướng"
                width={800}
                height={500}
                loading="lazy"
                onError={(e) => { e.currentTarget.hidden = true; }}
              />
              <span>
                Cần hỗ trợ định hướng?
                <br />
                Đội ngũ TutorNearMe sẵn sàng đồng hành.
              </span>
            </div>

            {apiMode ? <div className="public-consult__form">
              <h2>Cần hỗ trợ sử dụng TutorNearMe?</h2>
              <p>Tra cứu cách tìm gia sư, đăng ký hồ sơ và các chính sách dành cho bạn.</p>
              <Link to="/help" className="public-btn public-btn--blue">Mở Trung tâm trợ giúp <ArrowRight size={17} aria-hidden="true" /></Link>
            </div> : <form className="public-consult__form" onSubmit={handleConsultSubmit}>
              <span className="public-kicker">TƯ VẤN ĐỊNH HƯỚNG NỀN TẢNG</span>
              <h2>Chia sẻ nhu cầu. Nhận hỗ trợ từ chuyên viên.</h2>
              <p>
                Dành cho cả phụ huynh, học sinh và gia sư cần tư vấn phương pháp, lộ trình hoặc cách sử
                dụng nền tảng.
              </p>

              <div>
                <label>
                  <span>Họ và tên <span style={{ color: 'var(--nl-coral-strong, #e11d48)' }} aria-hidden="true">*</span></span>
                  <input
                    required
                    placeholder="Tên của bạn"
                    value={consultName}
                    onChange={(e) => setConsultName(e.target.value)}
                  />
                </label>
                <label>
                  <span>Số điện thoại <span style={{ color: 'var(--nl-coral-strong, #e11d48)' }} aria-hidden="true">*</span></span>
                  <input
                    required
                    inputMode="tel"
                    placeholder="Số điện thoại liên hệ"
                    value={consultPhone}
                    onChange={(e) => setConsultPhone(e.target.value)}
                  />
                </label>
              </div>

              <div>
                <label>
                  <span>Bạn là</span>
                  <select
                    value={consultRole}
                    onChange={(e) => setConsultRole(e.target.value)}
                  >
                    <option value="learner">Phụ huynh / Học sinh</option>
                    <option value="tutor">Gia sư / Người dạy kèm</option>
                  </select>
                </label>
                <label>
                  <span>Nội dung cần tư vấn</span>
                  <select
                    value={consultTopic}
                    onChange={(e) => setConsultTopic(e.target.value)}
                  >
                    <option value="find_tutor">Hỗ trợ tìm gia sư phù hợp</option>
                    <option value="become_tutor">Quy trình đăng ký hồ sơ gia sư</option>
                    <option value="platform_policy">Chính sách bảo vệ &amp; Học phí</option>
                  </select>
                </label>
              </div>

              <label>
                <span>Nội dung chi tiết (không bắt buộc)</span>
                <textarea
                  rows={3}
                  placeholder="Môn học, khu vực, khung giờ hoặc thắc mắc của bạn..."
                  value={consultNote}
                  onChange={(e) => setConsultNote(e.target.value)}
                />
              </label>

              <button className="public-btn public-btn--blue" type="submit">
                Gửi yêu cầu tư vấn <ArrowRight size={17} aria-hidden="true" />
              </button>

              {consulted && (
                <p role="status" className="public-form-success">
                  Đã ghi nhận yêu cầu tư vấn trong hệ thống demo. Chuyên viên sẽ liên hệ trong thời gian sớm nhất!
                </p>
              )}
            </form>}
          </div>
        </section>

        {/* SECTION 6: CALL TO ACTION CUỐI TRANG */}
        <section className="public-final">
          <div className="public-wrap">
            <span>BẮT ĐẦU NGAY HÔM NAY</span>
            <h2>Sẵn sàng trải nghiệm nền tảng học tập thông minh?</h2>
            <p style={{ maxWidth: '600px', margin: '0 auto 24px', fontSize: '16px' }}>
              Tham gia cùng hàng ngàn học viên và gia sư đang kết nối mỗi ngày. Tạo tài khoản miễn phí để
              nhận trọn vẹn quyền lợi.
            </p>
            <div style={{ display: 'flex', gap: '14px', justifyContent: 'center', flexWrap: 'wrap' }}>
              {user ? (
                <Link className="public-btn public-btn--yellow" to={workspacePath}>
                  Vào không gian của bạn <ArrowRight size={18} aria-hidden="true" />
                </Link>
              ) : (
                <button
                  type="button"
                  className="public-btn public-btn--yellow"
                  onClick={() => setShowRoleModal(true)}
                >
                  Tạo tài khoản ngay
                </button>
              )}
              <button
                type="button"
                className="public-btn public-btn--outline"
                onClick={scrollToPortal}
              >
                Chọn vai trò
              </button>
            </div>
          </div>
        </section>
      </main>

      <PublicFooter onReplayIntro={replayIntro} />
      {showRoleModal && <RoleSelectModal onClose={() => setShowRoleModal(false)} />}
      {dialog && <PublicDialog {...dialog} onClose={() => setDialog(null)} />}
        </div>
      )}
    </LandingPortalGate>
  );
}
