import { BarChart3, ShieldCheck } from 'lucide-react';
import useDemoDomain from '../domain/DemoDomainContext.jsx';
import { isApiMode } from '../../api/mode.js';
import { selectTutorTier } from '../domain/commerce.js';

// No tier-based pricing. Every tutor uses the same standard platform fee.
export default function TutorTierSummary() {
  const state = useDemoDomain();
  const profile = state.profiles.find(item => item.id === state.tutorId);
  if (isApiMode()) {
    return <section className="flow-summary tutor-tier" aria-label="Thông tin gia sư">
      <h2><BarChart3 size={21} />Hoạt động gia sư</h2>
      <p>Trạng thái danh tính: {profile?.identityVerificationStatus || 'Chưa tải'}</p>
      <p>Phí nền tảng áp dụng theo một mức tiêu chuẩn chung. Chưa có API quản lý biểu phí.</p>
    </section>;
  }
  return <section className="flow-summary tutor-tier" aria-label="Thống kê giảng dạy">
    <h2><BarChart3 size={21} />Thống kê giảng dạy</h2>
    <p>Phí nền tảng tiêu chuẩn: <strong>{stats.feePercent}%</strong> (áp dụng chung, không phân hạng ưu đãi).</p>
    <dl>
      <div><dt>Buổi đã hoàn tất</dt><dd>{stats.completedCount}</dd></div>
      <div><dt>Điểm đánh giá</dt><dd>{Number.isFinite(stats.rating) ? `${stats.rating}/${isApiMode() ? 10 : 5}` : 'Chưa có dữ liệu'}</dd></div>
      <div><dt>Tỷ lệ đúng giờ</dt><dd>{Number.isFinite(stats.punctuality) ? `${stats.punctuality}%` : 'Chưa có dữ liệu'}</dd></div>
    </dl>
    <p><ShieldCheck size={17} />{profile?.verified
      ? 'Trạng thái giấy tờ đã xác minh trong bản DEMO; không đại diện kết quả KYC thật.'
      : 'Tài khoản được sử dụng sau đăng ký. Xác minh CCCD/giấy tờ là quy trình riêng.'}</p>
  </section>;
}
