import { BarChart3, ShieldCheck } from 'lucide-react';
import useDemoDomain from '../domain/DemoDomainContext.jsx';
import { isApiMode } from '../../api/mode.js';
import { selectTutorTier } from '../domain/commerce.js';
import TNMIcon from '../../design-system/TNMIcon.jsx';

// No tier-based pricing. Every tutor uses the same standard platform fee.
export default function TutorTierSummary() {
  const state = useDemoDomain();
  const profile = state.profiles?.find((item) => item.id === state.tutorId);
  const stats = selectTutorTier(state, state.tutorId) || {
    feePercent: 10,
    completedCount: 0,
    rating: null,
    punctuality: null,
  };

  if (isApiMode()) {
    return (
      <section className="flow-summary tutor-tier" aria-label="Thông tin gia sư">
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', marginBottom: '0.75rem' }}>
          <TNMIcon name="trophy_reward" size={32} />
          <h2 style={{ margin: 0, display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <BarChart3 size={21} /> Hoạt động gia sư
          </h2>
        </div>
        <p>Trạng thái danh tính: {profile?.identityVerificationStatus || 'Chưa tải'}</p>
        <p>Phí nền tảng áp dụng theo một mức tiêu chuẩn chung. Chưa có API quản lý biểu phí.</p>
      </section>
    );
  }

  return (
    <section className="flow-summary tutor-tier" aria-label="Danh hiệu gia sư">
      <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', marginBottom: '0.75rem' }}>
        <TNMIcon name="progress_growth" size={32} />
        <h2 style={{ margin: 0, display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
          <BarChart3 size={21} /> Thống kê giảng dạy
        </h2>
      </div>
      <p>
        Phí nền tảng tiêu chuẩn: <strong>{stats.feePercent}%</strong> (áp dụng chung, không phân hạng ưu đãi).
      </p>
      <dl>
        <div>
          <dt>Buổi đã hoàn tất</dt>
          <dd>{stats.completedCount}</dd>
        </div>
        <div>
          <dt>Điểm đánh giá</dt>
          <dd>{Number.isFinite(stats.rating) ? `${stats.rating}/${isApiMode() ? 10 : 5}` : 'Chưa đủ dữ liệu xác nhận'}</dd>
        </div>
        <div>
          <dt>Tỷ lệ đúng giờ</dt>
          <dd>{Number.isFinite(stats.punctuality) ? `${stats.punctuality}%` : 'Chưa đủ dữ liệu xác nhận'}</dd>
        </div>
      </dl>
      <p>
        <ShieldCheck size={17} />
        {profile?.verified
          ? 'Trạng thái giấy tờ đã xác minh trong bản DEMO; không đại diện kết quả KYC thật.'
          : 'Tài khoản được sử dụng sau đăng ký. Xác minh CCCD/giấy tờ là quy trình riêng.'}
      </p>
    </section>
  );
}
