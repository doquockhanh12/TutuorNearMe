import { Link } from 'react-router-dom';
import { isApiMode } from '../../api/mode.js';

export default function TutorFooter({ compact = false }) {
  return <footer className={`tutor-stitch-footer ${compact ? 'tutor-stitch-footer--compact' : ''}`}>
    <div><Link className="tutor-stitch-brand__name" to="/tutor/dashboard">TutorNearMe</Link><p>Nền tảng kết nối học viên và gia sư.</p></div>
    <nav aria-label="Liên kết hỗ trợ gia sư"><Link to="/help">Trợ giúp & an toàn</Link><Link to="/tutor/profile">Hồ sơ gia sư</Link><Link to="/tutor/requests">Yêu cầu học</Link><Link to="/tutor/wallet?tab=income">Thu nhập</Link></nav>
    <small>{isApiMode() ? 'Local Testing · Dữ liệu từ backend · TEST MONEY — NO REAL VALUE' : 'Bản demo giao diện · Dữ liệu lưu trên trình duyệt'}</small>
  </footer>;
}
