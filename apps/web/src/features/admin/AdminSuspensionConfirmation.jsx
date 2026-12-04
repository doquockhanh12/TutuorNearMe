import { useState, useEffect } from 'react';
import { AlertTriangle, ShieldCheck } from 'lucide-react';
import Button from '../../components/Button.jsx';
import AdminSlideOver from './AdminSlideOver.jsx';

export default function AdminSuspensionConfirmation({ target, onClose, onConfirm }) {
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    setReason('');
    setError('');
  }, [target?.id]);

  if (!target) return null;
  const suspended = target.status === 'suspended' || target.moderationStatus === 'suspended';

  const confirm = () => {
    if (!reason.trim()) {
      setError('Cần ghi rõ lý do quyết định.');
      return;
    }
    const result = onConfirm(target.id, !suspended, reason.trim());
    if (result?.error) setError(result.error);
    else onClose();
  };

  return (
    <AdminSlideOver
      open
      onClose={onClose}
      title={suspended ? 'Mở khóa tài khoản' : 'Khóa tài khoản'}
      subtitle={target.fullName || target.name || target.username}
      footer={
        <Button onClick={confirm}>
          {suspended ? 'Xác nhận mở khóa tài khoản' : 'Xác nhận khóa tài khoản'}
        </Button>
      }
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
        <div className={`admin-callout ${suspended ? 'admin-callout--success' : 'admin-callout--danger'}`}>
          {suspended ? (
            <ShieldCheck size={20} style={{ flexShrink: 0, marginTop: 2 }} />
          ) : (
            <AlertTriangle size={20} style={{ flexShrink: 0, marginTop: 2 }} />
          )}
          <p style={{ margin: 0 }}>
            Quyết định quản trị này sẽ được ghi nhận vào nhật ký hoạt động của tài khoản liên quan.
          </p>
        </div>

        <label className="admin-form-field">
          Lý do quyết định
          <textarea
            className="admin-textarea"
            rows={4}
            required
            value={reason}
            onChange={e => setReason(e.target.value)}
            placeholder={suspended ? 'Nhập căn cứ mở khóa tài khoản...' : 'Nhập lý do tạm khóa tài khoản...'}
          />
        </label>
        {error && <p role="alert" className="admin-form-error">{error}</p>}
      </div>
    </AdminSlideOver>
  );
}
