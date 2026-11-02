import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { financialMoney, fundingLabel } from '../../api/payments.js';
import useDemoDomain from '../domain/DemoDomainContext.jsx';
import Button from '../../components/Button.jsx';
import TNMIcon from '../../design-system/TNMIcon.jsx';
import { Clock, ShieldCheck } from 'lucide-react';

export default function RequestFunding({ request }) {
  const { fundRequest } = useDemoDomain();
  const [consent, setConsent] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState('');
  const inFlight = useRef(false);
  const funding = request.funding;
  const canFund = request.sourceType === 'direct' && request.status === 'pending' && funding?.fundingStatus === 'unfunded';

  const confirm = async () => {
    if (!consent || !canFund || inFlight.current) return;
    inFlight.current = true; setBusy(true); setError('');
    try {
      const result = await fundRequest(request.id, { paymentConsent: true });
      if (!result.ok) setError(result.error);
      else setConsent(false);
    } finally { inFlight.current = false; setBusy(false); }
  };

  return (
    <section
      aria-label="Học phí yêu cầu học"
      style={{
        border: '1px solid #e2e8f0',
        borderRadius: '16px',
        padding: '20px',
        background: '#ffffff',
        boxShadow: '0 2px 8px rgba(15, 23, 42, 0.04)',
        margin: '14px 0',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '10px' }}>
        <TNMIcon name="secure_payment" size={32} />
        <h3 style={{ margin: 0, fontSize: '1.1rem', fontWeight: 800, color: '#0f172a' }}>
          {fundingLabel(funding)}
        </h3>
      </div>

      {funding && (
        <p style={{ margin: '6px 0', fontSize: '0.95rem', color: '#334155' }}>
          {funding.sessionCount} buổi · Tổng học phí: <strong style={{ color: '#0f172a' }}>{financialMoney(funding.amountMinor)}</strong>
        </p>
      )}

      {funding?.expiresAt && (
        <p style={{ margin: '4px 0 12px', fontSize: '0.85rem', color: '#64748b', display: 'flex', alignItems: 'center', gap: '5px' }}>
          <Clock size={13} aria-hidden="true" />
          Hạn xác nhận: {new Date(funding.expiresAt).toLocaleString('vi-VN')}
        </p>
      )}

      {canFund && (
        <div style={{ padding: '14px', borderRadius: '12px', background: '#f8fafc', border: '1px solid #e2e8f0', marginTop: '12px' }}>
          <p style={{ margin: '0 0 10px', fontSize: '0.875rem', color: '#475569', lineHeight: 1.5 }}>
            Gửi yêu cầu chưa trừ tiền. Xác nhận sẽ giữ toàn bộ học phí từ số dư khả dụng để gia sư có thể nhận yêu cầu.
          </p>
          <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '0.9rem', fontWeight: 600, color: '#1e293b', marginBottom: '12px', cursor: 'pointer' }}>
            <input
              type="checkbox"
              checked={consent}
              disabled={busy}
              onChange={event => setConsent(event.target.checked)}
              style={{ width: '18px', height: '18px' }}
            />
            Tôi đồng ý giữ {financialMoney(funding.amountMinor)} cho {funding.sessionCount} buổi học.
          </label>
          <Button disabled={!consent || busy} onClick={confirm}>
            {busy ? 'Đang xác nhận…' : 'Xác nhận giữ toàn bộ học phí'}
          </Button>
        </div>
      )}

      {error && (
        <p role="alert" style={{ color: '#dc2626', fontSize: '0.875rem', marginTop: '10px' }}>
          {error} <Link to="/learner/wallet" style={{ color: '#2563eb', fontWeight: 600 }}>Mở ví</Link>
        </p>
      )}
    </section>
  );
}
