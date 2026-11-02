import { useState, useEffect } from 'react';
import { CheckCircle2, DollarSign, Save, ShieldAlert, ShieldCheck, UserRoundCheck, BookOpen } from 'lucide-react';
import Button from '../../components/Button.jsx';
import TNMIcon from '../../design-system/TNMIcon.jsx';
import AdminShell from './AdminShell.jsx';
import AdminApiWorkspace from './AdminApiWorkspace.jsx';
import { isApiMode } from '../../api/mode.js';
import useDemoDomain from '../domain/DemoDomainContext.jsx';

const cardStyle = { background: '#fff', border: '1px solid #E2E8F0', borderRadius: 12, padding: '1.5rem' };
const hintStyle = { color: '#64748B', fontSize: '0.875rem', lineHeight: 1.6 };

export default function AdminSettingsPage() {
  return isApiMode() ? <AdminApiWorkspace kind="settings" /> : <AdminSettingsPageDemo />;
}

export function AdminSettingsContent() {
  let domain = {};
  try {
    domain = useDemoDomain();
  } catch (err) {
    console.warn('AdminSettingsContent: domain context not found', err);
  }
  const { systemSettings = {}, updateSystemSettings = () => ({}), logAudit = () => {} } = domain || {};
  const [fee, setFee] = useState(String(systemSettings.platformFeePercent ?? 10));
  const [threshold, setThreshold] = useState(String(systemSettings.autoSuspendThreshold ?? 3));
  const [feedback, setFeedback] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    if (systemSettings.platformFeePercent != null) {
      setFee(String(systemSettings.platformFeePercent));
    }
    if (systemSettings.autoSuspendThreshold != null) {
      setThreshold(String(systemSettings.autoSuspendThreshold));
    }
  }, [systemSettings.platformFeePercent, systemSettings.autoSuspendThreshold]);

  const handleSubmit = (event) => {
    event.preventDefault();
    setError('');
    setFeedback('');
    const platformFeePercent = Number(fee);
    const autoSuspendThreshold = Number(threshold);
    if (!fee.trim() || !Number.isFinite(platformFeePercent) || platformFeePercent < 0 || platformFeePercent > 50 ||
      !threshold.trim() || !Number.isInteger(autoSuspendThreshold) || autoSuspendThreshold < 1 || autoSuspendThreshold > 10) {
      setError('Phí nền tảng phải nằm trong khoảng 0–50%, số cảnh cáo phải là số nguyên từ 1 đến 10.');
      return;
    }
    const result = updateSystemSettings({ platformFeePercent, autoSuspendThreshold });
    if (result?.error) {
      setError(result.error);
      return;
    }
    logAudit({
      actorId: 'super-admin',
      actorName: 'Super Admin',
      role: 'super_admin',
      action: 'UPDATE_SYSTEM_SETTINGS',
      targetType: 'system_settings',
      details: `Cập nhật phí nền tảng tiêu chuẩn: ${platformFeePercent}%; ngưỡng cảnh cáo: ${autoSuspendThreshold}.`,
    });
    setFeedback('Đã lưu cấu hình và ghi nhận nhật ký thao tác.');
  };

  return (
    <div className="admin-page-container" style={{ maxWidth: 940, margin: '0 auto' }}>
      <div className="admin-page-header">
        <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
          <div className="admin-header-icon-box" style={{ width: 44, height: 44, borderRadius: 12, background: '#EFF6FF', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
            <TNMIcon name="profile_settings" size={32} />
          </div>
          <div>
            <h1 className="admin-page-title">Cài đặt hệ thống</h1>
            <p className="admin-page-subtitle">
              Chỉ quản lý các tham số thực sự áp dụng cho TutorNearMe. Quy trình đăng lớp,
              đăng ký tài khoản và địa chỉ cụ thể tuân theo quy tắc sản phẩm đã chốt.
            </p>
          </div>
        </div>
      </div>

      {feedback && (
        <div className="admin-feedback-banner is-success admin-feedback-banner--success" role="status" style={{ marginBottom: 16, padding: 14, borderRadius: 8, background: '#ECFDF5', color: '#065F46', display: 'flex', gap: 8, alignItems: 'center' }}>
          <CheckCircle2 size={18} />
          {feedback}
        </div>
      )}
      {error && <p className="admin-form-error" role="alert">{error}</p>}

      <form onSubmit={handleSubmit} noValidate style={{ display: 'grid', gap: '1.5rem' }}>
        <section style={cardStyle} aria-labelledby="platform-fee-heading">
          <div style={{ display: 'flex', gap: 12, alignItems: 'center', marginBottom: 18 }}>
            <div style={{ width: 36, height: 36, borderRadius: 8, background: '#EFF6FF', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
              <DollarSign size={20} color="#2563EB" aria-hidden="true" />
            </div>
            <div>
              <h2 id="platform-fee-heading" style={{ margin: 0, fontSize: '1.1rem' }}>Phí nền tảng tiêu chuẩn</h2>
              <p style={{ ...hintStyle, margin: '6px 0 0' }}>Một mức phí nền tảng áp dụng chung; không có ưu đãi hay phân hạng phí cho gia sư.</p>
            </div>
          </div>
          <label htmlFor="admin-platform-fee" style={{ display: 'block', fontWeight: 600, marginBottom: 8 }}>Phí nền tảng (%)</label>
          <input
            id="admin-platform-fee"
            type="number"
            min="0"
            max="50"
            step="0.1"
            required
            value={fee}
            onChange={(event) => setFee(event.target.value)}
            style={{ width: '100%', maxWidth: 280, padding: '0.7rem', borderRadius: 8, border: '1px solid #CBD5E1' }}
          />
          <p style={{ ...hintStyle, marginBottom: 0, marginTop: 8 }}>Mức phí tiêu chuẩn hiện tại: {systemSettings.platformFeePercent ?? 10}%. Thay đổi biểu phí áp dụng trong cấu hình vận hành hệ thống.</p>
        </section>

        <section style={cardStyle} aria-labelledby="account-safety-heading">
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 18 }}>
            <div style={{ width: 36, height: 36, borderRadius: 8, background: '#FEF3C7', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
              <ShieldAlert size={20} color="#B45309" aria-hidden="true" />
            </div>
            <div>
              <h2 id="account-safety-heading" style={{ margin: 0, fontSize: '1.1rem' }}>Cảnh cáo và an toàn tài khoản</h2>
              <p style={{ ...hintStyle, margin: '6px 0 0' }}>Theo dõi vi phạm và xử lý sau đăng ký, không phải bước xét duyệt tài khoản mới.</p>
            </div>
          </div>
          <label htmlFor="admin-warning-threshold" style={{ display: 'block', fontWeight: 600, marginBottom: 8 }}>Ngưỡng cảnh cáo dẫn đến khóa tự động (DEMO)</label>
          <input
            id="admin-warning-threshold"
            type="number"
            min="1"
            max="10"
            step="1"
            required
            value={threshold}
            onChange={(event) => setThreshold(event.target.value)}
            style={{ width: '100%', maxWidth: 280, padding: '0.7rem', borderRadius: 8, border: '1px solid #CBD5E1' }}
          />
          <p style={{ ...hintStyle, marginBottom: 0, marginTop: 8 }}>Thông số này điều khiển cơ chế mô phỏng xử lý vi phạm trong DEMO; không áp dụng cho việc đăng ký hoặc đăng lớp mới.</p>
        </section>

        <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
          <Button type="submit" variant="primary" icon={Save}>Lưu cấu hình hệ thống</Button>
        </div>
      </form>

      <section style={{ ...cardStyle, marginTop: 24 }} aria-labelledby="product-rules-heading">
        <h2 id="product-rules-heading" style={{ fontSize: '1.1rem', margin: '0 0 16px' }}>Quy tắc vận hành đã thống nhất</h2>
        <div style={{ display: 'grid', gap: 16 }}>
          <div style={{ display: 'flex', gap: 12 }}>
            <BookOpen color="#2563EB" size={21} aria-hidden="true" style={{ flexShrink: 0, marginTop: 2 }} />
            <div>
              <strong>Đăng lớp trực tiếp</strong>
              <p style={{ ...hintStyle, margin: '4px 0 0' }}>Học viên và gia sư tạo lớp/gói dạy trực tiếp, không cần Admin duyệt trước. Admin có thể ẩn hoặc khóa nội dung khi có báo cáo, vi phạm hay rủi ro an toàn.</p>
            </div>
          </div>
          <div style={{ display: 'flex', gap: 12 }}>
            <UserRoundCheck color="#2563EB" size={21} aria-hidden="true" style={{ flexShrink: 0, marginTop: 2 }} />
            <div>
              <strong>Đăng ký và sử dụng tài khoản ngay</strong>
              <p style={{ ...hintStyle, margin: '4px 0 0' }}>Admin chỉ tiếp nhận sự cố đăng ký, xác minh CCCD, thay đổi họ tên cần đối chiếu và các trường hợp vi phạm. Xác minh danh tính là quy trình riêng, không phải phê duyệt đăng ký.</p>
            </div>
          </div>
          <div style={{ display: 'flex', gap: 12 }}>
            <ShieldCheck color="#2563EB" size={21} aria-hidden="true" style={{ flexShrink: 0, marginTop: 2 }} />
            <div>
              <strong>Địa chỉ cụ thể và lịch linh hoạt</strong>
              <p style={{ ...hintStyle, margin: '4px 0 0' }}>Không có danh mục khu vực hoặc địa bàn do Admin quản lý, không đặt thời lượng buổi học hay giờ vận hành toàn sàn. Thời gian do các bên chọn theo lớp và lịch trống thực tế.</p>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}

export function AdminSettingsPageDemo() {
  return (
    <AdminShell title="Cài đặt hệ thống">
      <AdminSettingsContent />
    </AdminShell>
  );
}
