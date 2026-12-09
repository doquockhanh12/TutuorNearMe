import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { financialMoney, fundingLabel } from '../../api/payments.js';
import useDemoDomain from '../domain/DemoDomainContext.jsx';
import Button from '../../components/Button.jsx';
import TNMIcon from '../../design-system/TNMIcon.jsx';
import SchedulingStatus from '../scheduling/SchedulingStatus.jsx';
import { Clock } from 'lucide-react';

const fundingDetails = {
  reserved: 'Học phí đã được tạm giữ cho toàn bộ yêu cầu; chờ gia sư xác nhận lịch học.',
  bound: 'Học phí đã được gắn làm escrow cho từng buổi học đã xác nhận.',
  refunded: 'Khoản tạm giữ học phí đã được hoàn về số dư khả dụng.',
  expired: 'Thời hạn xác nhận hoặc khoản giữ học phí đã hết hạn.',
};

export default function RequestFunding({ request }) {
  const { fundRequest } = useDemoDomain();
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const inFlight = useRef(false);
  const funding = request.funding;
  const pendingDirect = request.sourceType === 'direct' && request.status === 'pending';
  const awaitingTutor = pendingDirect && funding?.consentStatus === 'awaiting_tutor';
  const canFund = pendingDirect && funding?.consentStatus === 'approved' && funding.fundingStatus === 'unfunded';

  const confirm = async () => {
    if (!consent || !canFund || inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError('');
    try {
      const result = await fundRequest(request.id, { paymentConsent: true });
      if (!result.ok) setError(result.error);
      else setConsent(false);
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  };

  return (
    <section
      aria-label="Học phí yêu cầu học"
      style={{
        border: '1px solid var(--coral-200, #fed7d7)',
        borderRadius: '18px',
        padding: '20px',
        background: 'var(--surface-white, #ffffff)',
        boxShadow: 'var(--shadow-sm, 0 2px 8px rgba(24, 33, 59, 0.05))',
        margin: '14px 0',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '10px' }}>
        <TNMIcon name="secure_payment" size={32} />
        <h3 style={{ margin: 0, fontSize: '1.1rem', fontWeight: 800, color: 'var(--text-primary, #18213b)' }}>
          {fundingLabel(funding)}
        </h3>
      </div>

      {funding && (
        <p style={{ margin: '6px 0', fontSize: '0.95rem', color: 'var(--text-secondary, #4b5874)' }}>
          {funding.sessionCount} buổi · Tổng học phí:{' '}
          <strong style={{ color: 'var(--text-primary, #18213b)' }}>{financialMoney(funding.amountMinor)}</strong>
        </p>
      )}

      {funding?.fundingStatus && fundingDetails[funding.fundingStatus] && (
        <p style={{ margin: '4px 0 8px', fontSize: '0.86rem', color: 'var(--text-secondary, #4b5874)' }}>
          {fundingDetails[funding.fundingStatus]}
        </p>
      )}

      {awaitingTutor && <p>Đang chờ gia sư chấp thuận điều kiện. Bạn có thể giữ học phí sau khi gia sư đồng ý.</p>}
      {pendingDirect && funding?.fundingStatus === 'reserved' && <SchedulingStatus requestId={request.id} />}

      {funding?.fundingDeadline && (
        <p style={{ margin: '4px 0 12px', fontSize: '0.85rem', color: 'var(--text-muted, #5e6d8a)', display: 'flex', alignItems: 'center', gap: '5px' }}>
          <Clock size={13} aria-hidden="true" />
          Hạn giữ học phí: {new Date(funding.fundingDeadline).toLocaleString('vi-VN')}
        </p>
      )}

      {canFund && (
        <div style={{ padding: '14px', borderRadius: '14px', background: 'var(--surface-warm, #fff9f5)', border: '1px solid var(--coral-200, #fed7d7)', marginTop: '12px' }}>
          <p style={{ margin: '0 0 10px', fontSize: '0.875rem', color: 'var(--text-secondary, #4b5874)', lineHeight: 1.5 }}>
            Gia sư đã chấp thuận điều kiện. Hệ thống sẽ xếp lịch sau khi bạn xác nhận giữ học phí.
          </p>
          <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '0.9rem', fontWeight: 600, color: 'var(--text-primary, #18213b)', marginBottom: '12px', cursor: 'pointer' }}>
            <input
              type="checkbox"
              checked={consent}
              disabled={busy}
              onChange={event => setConsent(event.target.checked)}
              style={{ width: '18px', height: '18px', accentColor: 'var(--coral-600, #d83d2e)' }}
            />
            Tôi đồng ý giữ {financialMoney(funding.amountMinor)} cho {funding.sessionCount} buổi học.
          </label>
          <Button disabled={!consent || busy} onClick={confirm}>
            {busy ? 'Đang xác nhận…' : 'Xác nhận giữ toàn bộ học phí'}
          </Button>
        </div>
      )}

      {error && (
        <p role="alert" style={{ color: 'var(--status-danger, #dc2626)', fontSize: '0.875rem', marginTop: '10px', fontWeight: 600 }}>
          {error}{' '}
          <Link to="/learner/wallet" style={{ color: 'var(--coral-600, #d83d2e)', fontWeight: 700, textDecoration: 'underline' }}>
            Mở ví
          </Link>
        </p>
      )}
    </section>
  );
}
