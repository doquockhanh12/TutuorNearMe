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
import './help.css';

const FAQ_SECTIONS = [
  {
    id: 'escrow',
    icon: 'secure_payment',
    title: 'Chính sách Bảo hiểm Hoàn tiền 100% & Ký quỹ Escrow',
    description: 'Bảo vệ toàn diện học phí của phụ huynh và học viên khỏi rủi ro.',
    items: [
      {
        q: 'Cơ chế Két Ký quỹ Escrow bảo vệ tiền của tôi như thế nào?',
        a: 'Khi bạn thanh toán học phí cho buổi học, số tiền sẽ được chuyển vào Két Ký quỹ Escrow độc lập của TutorNearMe thay vì chuyển trực tiếp cho gia sư. Tiền được tạm giữ an toàn trong suốt thời gian buổi học diễn ra. Chỉ khi buổi học kết thúc tốt đẹp và không có khiếu nại, hệ thống mới giải ngân thù lao cho gia sư.'
      },
      {
        q: 'Tôi có được hoàn tiền 100% nếu gia sư vắng mặt hoặc đi trễ không?',
        a: 'CÓ! TutorNearMe cam kết bảo vệ quyền lợi người học 100%. Nếu gia sư vắng mặt (No-show), trễ hẹn từ 15 phút trở lên không báo trước, hoặc buổi đầu dạy không đúng năng lực cam kết, bạn chỉ cần bấm nút "Yêu cầu Hoàn tiền 100%" trong lịch học. Tiền cọc từ két Escrow sẽ lập tức được hoàn trả về số dư khả dụng trong ví của bạn.'
      },
      {
        q: 'Nếu tôi (học viên) muốn hủy hoặc dời lịch học thì quy định như thế nào?',
        a: '• Hủy trước giờ học trên 24 tiếng: Hoàn 100% tiền cọc, gia sư mở lại lịch rảnh miễn phí.\n• Hủy từ 2 đến 24 tiếng: Hoàn 50% tiền cọc cho bạn, 50% còn lại được bồi thường vào ví gia sư vì đã giữ lịch cho bạn.\n• Hủy dưới 2 tiếng hoặc vắng mặt: Tiền cọc được giải ngân toàn bộ cho gia sư để bù đắp chi phí thời gian và di chuyển.'
      }
    ]
  },
  {
    id: 'anti-scam',
    icon: 'report_issue',
    title: 'Cảnh báo An toàn & Phòng chống Bẫy Lừa đảo Đa cấp',
    description: 'Tuyệt đối không giao dịch ngoài sàn để được bảo hiểm quyền lợi tối đa.',
    items: [
      {
        q: 'Gia sư có phải đóng phí nhận lớp hay cọc tiền cho trung tâm không?',
        a: 'TUYỆT ĐỐI KHÔNG! TutorNearMe nghiêm cấm mọi hình thức thu phí nhận lớp từ gia sư. Các trung tâm gia sư truyền thống thường bắt sinh viên đóng 30-50% tiền cọc nhận lớp rồi lừa đảo bùng tiền. Tại TutorNearMe, gia sư sinh viên nộp đơn ứng tuyển hoàn toàn MIỄN PHÍ.'
      },
      {
        q: 'Tại sao không nên chuyển khoản hay giao dịch trực tiếp ngoài hệ thống?',
        a: 'Giữ thỏa thuận và bằng chứng trong ứng dụng demo để đối chiếu khi có sự cố. Tiền ví, ký quỹ và quyết định hoàn tiền ở đây là mô phỏng; không có bảo hiểm hoặc bảo đảm pháp lý thật.'
      },
      {
        q: 'Tôi nên làm gì nếu phát hiện địa chỉ nhà hoặc yêu cầu có dấu hiệu lừa đảo/đa cấp?',
        a: 'Bấm Báo cáo dấu hiệu bất thường và mô tả nội dung kèm bằng chứng để Admin xem xét trong bản demo. Không có cam kết thời gian xử lý tự động hoặc khóa tài khoản thật.'
      }
    ]
  },
  {
    id: 'safety',
    icon: 'trusted_support',
    title: 'Lá chắn An toàn Gia sư Sinh viên khi Dạy tại Nhà',
    description: 'Bảo vệ an toàn thân thể và phòng tránh rủi ro bắt cóc, quấy rối, tống tiền.',
    items: [
      {
        q: 'Tính năng Check-in an toàn và Chia sẻ buổi dạy hoạt động ra sao?',
        a: 'Bắt đầu di chuyển, Check-in và Check-out ghi nhật ký vào dữ liệu demo. Liên kết chia sẻ mở trang buổi dạy trong cùng trình duyệt; không có GPS trực tiếp, bảo mật token hoặc đồng bộ sang thiết bị khác.'
      },
      {
        q: 'Nút Báo động Khẩn cấp SOS đỏ hoạt động như thế nào?',
        a: 'Giữ nút SOS 3 giây để ghi cảnh báo demo vào Admin. Không gửi SMS/GPS hoặc gọi tự động. Nếu gặp nguy hiểm thật, chủ động gọi 113 bằng nút gọi điện; không dựa vào prototype để được ứng cứu.'
      }
    ]
  },
  {
    id: 'wallet',
    icon: 'earnings_wallet',
    title: 'Ví điện tử, Quét VietQR Napas & Rút tiền Thù lao',
    description: 'Người dùng chủ động nạp/rút số dư ví khả dụng; Admin chỉ xử lý tranh chấp tiền.',
    items: [
      {
        q: 'Làm thế nào để nạp tiền vào ví qua VietQR?',
        a: 'Vào Ví của tôi, chọn Nạp tiền DEMO và số tiền. Số dư mô phỏng được cộng trực tiếp, không cần Admin duyệt. Chưa kết nối VietQR hay ngân hàng thật.'
      },
      {
        q: 'Tôi có phải chờ Admin duyệt rút tiền không?',
        a: 'Không. Cả học viên và gia sư đều có thể tự rút từ số dư khả dụng trong ví DEMO mà không chờ Admin duyệt. Tiền đang ký quỹ không thể rút; Admin chỉ xử lý tranh chấp. Bản DEMO không chuyển khoản ngân hàng thật.'
      }
    ]
  }
];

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

  const filteredSections = FAQ_SECTIONS.map((sec) => {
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
          <Link to="/" className="help-nav-link">
            Trang chủ
          </Link>
          <Link to="/login" className="help-nav-link help-nav-link--primary">
            Đăng nhập
          </Link>
        </div>
      </header>

      {/* Hero Banner */}
      <section className="help-hero">
        <div className="help-hero__wrap">
          <div className="help-hero__badge">
            <Shield size={16} /> HỆ SINH THÁI NIỀM TIN & AN TOÀN HAI CHIỀU
          </div>
          <h1>Trung tâm Trợ giúp & Cam kết Bảo vệ Khách hàng</h1>
          <p>
            Hướng dẫn luồng ký quỹ, hoàn tiền và an toàn trong prototype. Mọi giao dịch, SOS và hỗ trợ đều là mô phỏng trong trình duyệt.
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
        </div>
      </section>

      {/* Quick Policy Feature Cards */}
      <section className="help-quick-cards">
        <div className="help-quick-grid">
          <div className="help-feature-card">
            <div className="help-feature-card__icon">
              <TNMIcon name="secure_payment" size={44} animated />
            </div>
            <div>
              <h3>Hoàn tiền 100% vì Sự cố</h3>
              <p>Két Escrow tạm giữ tiền cho đến khi buổi học hoàn tất tốt đẹp.</p>
            </div>
          </div>

          <div className="help-feature-card">
            <div className="help-feature-card__icon">
              <TNMIcon name="report_issue" size={44} animated />
            </div>
            <div>
              <h3>Miễn phí Nhận lớp cho Gia sư</h3>
              <p>Không đóng tiền cọc, bài trừ triệt để bẫy lừa đảo đa cấp.</p>
            </div>
          </div>

          <div className="help-feature-card help-feature-card--alert">
            <div className="help-feature-card__icon">
              <TNMIcon name="trusted_support" size={44} animated />
            </div>
            <div>
              <h3>Khi có nguy hiểm thật</h3>
              <p>Chủ động gọi Cảnh sát 113. Prototype không tự gọi.</p>
            </div>
          </div>
        </div>
      </section>

      {/* FAQ Sections */}
      <main className="help-faq-main">
        {filteredSections.map((sec) => (
          <div key={sec.id} className="help-faq-group">
            <div className="help-faq-group__head">
              <div className="help-faq-group__title">
                <TNMIcon name={sec.icon} size={32} animated />
                <h2>{sec.title}</h2>
              </div>
              <p>{sec.description}</p>
            </div>

            <div className="help-accordion-list">
              {sec.items.map((item, idx) => {
                const key = `${sec.id}-${idx}`;
                const isOpen = Boolean(openItems[key]);
                return (
                  <div key={key} className={`help-accordion-item ${isOpen ? 'is-open' : ''}`}>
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
                );
              })}
            </div>
          </div>
        ))}

        {/* Contact Support Card with Coral Bloom Icons */}
        <div className="help-contact-card">
          <div className="help-contact-card__icon">
            <TNMIcon name="trusted_support" size={56} animated />
          </div>
          <h3>Vẫn chưa tìm thấy câu trả lời?</h3>
          <p>
            Mở hội thoại hỗ trợ demo với tài khoản Admin. Không phải tổng đài hoặc dịch vụ hỗ trợ trực tiếp 24/7.
          </p>
          <div className="help-contact-card__actions">
            <Button variant="primary" onClick={support}>
              Chat hỗ trợ demo
            </Button>
            <Link to="/appeals" className="button button--secondary">
              Gửi Đơn Khiếu nại / Kháng cáo
            </Link>
          </div>
          {feedback && <p role="alert" className="help-feedback-alert">{feedback}</p>}
        </div>
      </main>
    </div>
  );
}
