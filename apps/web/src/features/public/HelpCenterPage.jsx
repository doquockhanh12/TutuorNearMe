import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  HelpCircle,
  Shield,
  Search,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import Brand from '../../components/Brand.jsx';
import Button from '../../components/Button.jsx';
import useDemoDomain from '../domain/DemoDomainContext.jsx';
import useDemoAuth from '../auth/DemoAuthContext.jsx';
import TNMIcon from '../../design-system/TNMIcon.jsx';
import { canonicalPublicContent } from '../../data/canonicalDemoData.js';
import { ParallaxHero, ScrollReveal, StaggerGroup, StaggerItem } from '../../design-system/motion/MotionSystem.jsx';
import { ThemeHeaderToggle } from '../theme/ThemeContext.jsx';
import './help.css';

export default function HelpCenterPage() {
  const navigate = useNavigate();
  const { user } = useDemoAuth();
  const { openSupportConversation } = useDemoDomain();
  const [feedback, setFeedback] = useState('');

  function support() {
    if (!user) {
      navigate('/login?redirect=/help');
      return;
    }
    const result = openSupportConversation();
    if (result.error) setFeedback(result.error);
    else navigate(`/messages?thread=${encodeURIComponent(result.threadId)}`);
  }

  const [search, setSearch] = useState('');
  const [openItems, setOpenItems] = useState({ 'escrow-0': true, 'anti-scam-0': true });

  const toggleItem = (key) => {
    setOpenItems((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const filteredSections = canonicalPublicContent.helpArticles.map((sec) => {
    if (!search.trim()) return sec;
    const q = search.toLowerCase();
    const matchingItems = sec.items.filter(
      (item) => item.q.toLowerCase().includes(q) || item.a.toLowerCase().includes(q)
    );
    return { ...sec, items: matchingItems };
  }).filter((sec) => sec.items.length > 0);

  return (
    <div className="help-center">
      {/* Top Navbar */}
      <header className="help-header">
        <Brand />
        <div className="help-header__links">
          <ThemeHeaderToggle compact />
          <Link to="/" className="help-nav-link">
            Trang chủ
          </Link>
          <Link to="/login" className="help-nav-link help-nav-link--primary">
            Đăng nhập
          </Link>
        </div>
      </header>

      {/* Hero Banner with 3D Coral Bloom centerpiece */}
      <section className="help-hero">
        <ScrollReveal variant="fade-up" className="help-hero__wrap">
          <ParallaxHero offset={20} className="help-hero__focal">
            <div className="coral-hero-centerpiece" style={{ margin: '0 auto 16px auto' }}>
              <TNMIcon name="trusted_support" size={148} animated />
            </div>
          </ParallaxHero>
          <div className="help-hero__badge">
            <Shield size={16} /> HỆ SINH THÁI NIỀM TIN & AN TOÀN HAI CHIỀU
          </div>
          <h1>Trung tâm Trợ giúp & Cam kết Bảo vệ Khách hàng</h1>
          <p>
            Hướng dẫn về ký quỹ học phí, hoàn tiền và an toàn lớp học dành cho Học viên, Phụ huynh và Gia sư trên TutorNearMe.
          </p>

          <div className="help-search-box">
            <Search size={20} className="help-search-icon" />
            <input
              aria-label="Tìm kiếm trợ giúp"
              type="text"
              placeholder="Tìm kiếm câu hỏi, chính sách hoàn tiền, an toàn gia sư..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
        </ScrollReveal>
      </section>

      {/* Quick Policy Feature Cards */}
      <section className="help-quick-cards">
        <StaggerGroup as="div" stagger={0.08} className="help-quick-grid">
          <StaggerItem as="div">
            <div className="help-feature-card">
              <div className="help-feature-card__icon">
                <TNMIcon name="secure_payment" size={76} animated />
              </div>
              <div>
                <h3>Hoàn tiền 100% vì Sự cố</h3>
                <p>Két Escrow tạm giữ tiền cho đến khi buổi học hoàn tất tốt đẹp.</p>
              </div>
            </div>
          </StaggerItem>

          <StaggerItem as="div">
            <div className="help-feature-card">
              <div className="help-feature-card__icon">
                <TNMIcon name="report_issue" size={76} animated />
              </div>
              <div>
                <h3>Miễn phí Nhận lớp cho Gia sư</h3>
                <p>Không đóng tiền cọc, bài trừ triệt để bẫy lừa đảo đa cấp.</p>
              </div>
            </div>
          </StaggerItem>

          <StaggerItem as="div">
            <div className="help-feature-card help-feature-card--alert">
              <div className="help-feature-card__icon">
                <TNMIcon name="trusted_support" size={76} animated />
              </div>
              <div>
                <h3>Khi có tình huống khẩn cấp</h3>
                <p>Chủ động gọi Cảnh sát 113 ngay lập tức và báo qua kênh hỗ trợ của nền tảng.</p>
              </div>
            </div>
          </StaggerItem>
        </StaggerGroup>
      </section>

      {/* FAQ Sections */}
      <main className="help-faq-main">
        {filteredSections.map((sec) => (
          <ScrollReveal key={sec.id} variant="fade-up" className="help-faq-group">
            <div className="help-faq-group__head">
              <div className="help-faq-group__title">
                <TNMIcon name={sec.icon} size={42} animated />
                <h2>{sec.title}</h2>
              </div>
              <p>{sec.description}</p>
            </div>

            <StaggerGroup as="div" stagger={0.04} className="help-accordion-list">
              {sec.items.map((item, idx) => {
                const key = `${sec.id}-${idx}`;
                const isOpen = Boolean(openItems[key]);
                return (
                  <StaggerItem key={key} as="div">
                    <div className={`help-accordion-item ${isOpen ? 'is-open' : ''}`}>
                      <button
                        aria-expanded={isOpen}
                        type="button"
                        onClick={() => toggleItem(key)}
                        className="help-accordion-trigger"
                      >
                        <span>{item.q}</span>
                        {isOpen ? <ChevronUp size={18} color="#2563EB" /> : <ChevronDown size={18} color="#94A3B8" />}
                      </button>
                      {isOpen && (
                        <div className="help-accordion-body">
                          {item.a}
                        </div>
                      )}
                    </div>
                  </StaggerItem>
                );
              })}
            </StaggerGroup>
          </ScrollReveal>
        ))}

        {/* Contact Support Card with Coral Bloom Icons */}
        <ScrollReveal variant="scale-up">
          <div className="help-contact-card">
            <div className="help-contact-card__icon">
              <TNMIcon name="trusted_support" size={88} animated />
            </div>
            <h3>Vẫn chưa tìm thấy câu trả lời?</h3>
            <p>
              Mở hội thoại trao đổi trực tiếp với đội ngũ hỗ trợ của TutorNearMe.
            </p>
            <div className="help-contact-card__actions">
              <Button variant="primary" onClick={support}>
                Chat với đội ngũ hỗ trợ
              </Button>
              <Link to="/policies" className="button button--secondary">
                Điều khoản, Chính sách &amp; Bản cam kết
              </Link>
              <Link to="/appeals" className="button button--secondary">
                Gửi Đơn Khiếu nại / Kháng cáo
              </Link>
            </div>
            {feedback && <p role="alert" className="help-feedback-alert">{feedback}</p>}
          </div>
        </ScrollReveal>
      </main>
    </div>
  );
}
