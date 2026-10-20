import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { financialMoney, fundingLabel } from '../../api/payments.js';
import useDemoDomain from '../domain/DemoDomainContext.jsx';
import Button from '../../components/Button.jsx';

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
  return <section aria-label="Học phí yêu cầu học"><h3>{fundingLabel(funding)}</h3>
    {funding && <p>{funding.sessionCount} buổi · Tổng học phí: <strong>{financialMoney(funding.amountMinor)}</strong></p>}
    {funding?.expiresAt && <p>Hạn xác nhận: {new Date(funding.expiresAt).toLocaleString('vi-VN')}</p>}
    {canFund && <><p>Gửi yêu cầu chưa trừ tiền. Xác nhận sẽ giữ toàn bộ học phí từ số dư khả dụng để gia sư có thể nhận yêu cầu.</p><label><input type="checkbox" checked={consent} disabled={busy} onChange={event => setConsent(event.target.checked)} /> Tôi đồng ý giữ {financialMoney(funding.amountMinor)} cho {funding.sessionCount} buổi học.</label><Button disabled={!consent || busy} onClick={confirm}>{busy ? 'Đang xác nhận…' : 'Xác nhận giữ toàn bộ học phí'}</Button></>}
    {error && <p role="alert">{error} <Link to="/learner/wallet">Mở ví</Link></p>}
  </section>;
}
