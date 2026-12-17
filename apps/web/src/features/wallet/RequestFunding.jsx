import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { financialMoney, fundingLabel } from '../../api/payments.js';
import useDemoDomain from '../domain/DemoDomainContext.jsx';
import Button from '../../components/Button.jsx';
import TNMIcon from '../../design-system/TNMIcon.jsx';
import SchedulingStatus from '../scheduling/SchedulingStatus.jsx';
import { Clock } from 'lucide-react';
import './wallet-sandbox.css';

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
      className="wallet-funding-card"
    >
      <div className="wallet-funding-card__head">
        <TNMIcon name="secure_payment" size={32} />
        <h3>{fundingLabel(funding)}</h3>
      </div>

      {funding && (
        <p className="wallet-funding-card__amount">
          {funding.sessionCount} buổi · Tổng học phí:{' '}
          <strong>{financialMoney(funding.amountMinor)}</strong>
        </p>
      )}

      {funding?.fundingStatus && fundingDetails[funding.fundingStatus] && (
        <p className="wallet-funding-card__detail">
          {fundingDetails[funding.fundingStatus]}
        </p>
      )}

      {awaitingTutor && <p className="wallet-funding-card__detail">Đang chờ gia sư chấp thuận điều kiện. Bạn có thể giữ học phí sau khi gia sư đồng ý.</p>}
      {pendingDirect && funding?.fundingStatus === 'reserved' && <SchedulingStatus requestId={request.id} />}

      {funding?.fundingDeadline && (
        <p className="wallet-funding-card__deadline">
          <Clock size={13} aria-hidden="true" />
          Hạn giữ học phí: {new Date(funding.fundingDeadline).toLocaleString('vi-VN')}
        </p>
      )}

      {canFund && (
        <div className="wallet-funding-card__cta-box">
          <p>
            Gia sư đã chấp thuận điều kiện. Hệ thống sẽ xếp lịch sau khi bạn xác nhận giữ học phí.
          </p>
          <label className="wallet-sandbox__check">
            <input
              type="checkbox"
              checked={consent}
              disabled={busy}
              onChange={event => setConsent(event.target.checked)}
            />
            <span>Tôi đồng ý giữ {financialMoney(funding.amountMinor)} cho {funding.sessionCount} buổi học.</span>
          </label>
          <div className="wallet-sandbox__action-row">
            <Button disabled={!consent || busy} onClick={confirm}>
              {busy ? 'Đang xác nhận…' : 'Xác nhận giữ toàn bộ học phí'}
            </Button>
          </div>
        </div>
      )}

      {error && (
        <p role="alert" className="wallet-funding-card__error">
          {error}{' '}
          <Link to="/learner/wallet" className="wallet-sandbox__link">
            Mở ví
          </Link>
        </p>
      )}
    </section>
  );
}
