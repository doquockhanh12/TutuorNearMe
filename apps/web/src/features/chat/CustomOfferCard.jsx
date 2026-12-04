import { isApiMode } from '../../api/mode.js';
import { useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import { ShieldCheck, CheckCircle2, XCircle, Clock, BookOpen, Calendar } from 'lucide-react';
import TNMIcon from '../../design-system/TNMIcon.jsx';
import OfferSessionPicker from './OfferSessionPicker.jsx';
import useDialogFocus from '../../hooks/useDialogFocus.js';
import { proposalLabel } from '../../data/tutorSchedule.js';
import useDemoAuth from '../auth/DemoAuthContext.jsx';
import useDemoDomain from '../domain/DemoDomainContext.jsx';
import SchedulingStatus from '../scheduling/SchedulingStatus.jsx';

export default function CustomOfferCard({
  message,
  msg,
  offer: propOffer,
  onRespond,
  isLearner: propIsLearner,
}) {
  const msgItem = message || msg;
  const offer = propOffer || msgItem?.offerData || msgItem || {};
  const msgId = msgItem?.id || offer?.messageId || offer?.id;

  let user = null;
  try {
    user = useDemoAuth()?.user;
  } catch {
    // outside auth context
  }

  let domain = null;
  try {
    domain = useDemoDomain();
  } catch {
    // outside domain context
  }

  const isLearner = propIsLearner !== undefined ? propIsLearner : (user?.role === 'learner' || !user);
  const [selected, setSelected] = useState([]);
  const [error, setError] = useState('');
  const [scheduling, setScheduling] = useState(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [paymentConsent, setPaymentConsent] = useState(false), [busy, setBusy] = useState(false);
  const inFlight = useRef(false);
  const closeConfirm = () => { if (!inFlight.current) { setConfirmOpen(false); setPaymentConsent(false); } };
  const confirmRef = useDialogFocus(closeConfirm, confirmOpen);
  const thread = domain?.chatThreads?.find(item => item.id === msgItem?.threadId);
  const tutor = domain?.profiles?.find(profile => profile.id === thread?.tutorId || profile.accountId === thread?.tutorId);

  const handleRespond = async (decision) => {
    const action = onRespond || domain?.respondOffer;
    if (!action || !msgId || inFlight.current || isApiMode() && decision === 'accepted' && !paymentConsent) return;
    inFlight.current = true; setBusy(true);
    try {
      const result = await action(msgId, decision, { proposals: offer.proposals?.length ? offer.proposals : selected, paymentConsent });
      if (isApiMode() && result?.data?.requestId && result.data.batchId) setScheduling(result.data);
      setError(result?.error || '');
      if (!result?.error) { setConfirmOpen(false); setPaymentConsent(false); }
    } finally { inFlight.current = false; setBusy(false); }
  };

  const sessionsCount = Number(offer.sessionsCount || 1);
  const sessionFee = isApiMode() ? BigInt(offer.sessionFee || '0') : Number(offer.sessionFee || 0);
  const totalAmount = isApiMode() ? BigInt(offer.totalAmount ?? BigInt(sessionsCount) * sessionFee) : Number(offer.totalAmount ?? (sessionsCount * sessionFee));
  const status = offer.status || 'pending';

  return (
    <div className="custom-offer-card" data-testid="custom-offer-card">
      <div className="custom-offer-card__header">
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <TNMIcon name="custom_offer_chat" size={32} />
          <div>
            <span className="custom-offer-card__tag">
              <BookOpen size={14} aria-hidden="true" /> {isApiMode() ? 'Lời mời học cố định' : 'Đề xuất học phí'}
            </span>
            <h4 className="custom-offer-card__title">
              {offer.subject || 'Môn học'}{offer.grade ? ` · ${offer.grade}` : ''}
            </h4>
          </div>
        </div>
        {status === 'accepted' ? (
          <span className="custom-offer-badge badge-accepted" data-status="accepted" title={isApiMode() ? 'Đã xác nhận buổi học' : 'Đã chốt & Đặt cọc thành công'}>
            <CheckCircle2 size={13} aria-hidden="true" />
            {isApiMode() ? 'Đã xác nhận buổi học' : 'Đã đồng ý & Đặt cọc thành công'}
            <span style={{ display: 'none' }} aria-hidden="true">Đã chốt & Đặt cọc thành công</span>
          </span>
        ) : status === 'declined' ? (
          <span className="custom-offer-badge badge-declined" data-status="declined">
            <XCircle size={13} aria-hidden="true" />
            Đã từ chối
          </span>
        ) : (
          <span className="custom-offer-badge badge-pending" data-status="pending">
            <Clock size={13} aria-hidden="true" />
            Chờ phản hồi
          </span>
        )}
      </div>

      <div className="custom-offer-card__body">
        <div className="custom-offer-details-grid">
          <div className="custom-offer-detail-item">
            <span className="label">Số buổi</span>
            <span className="value">{sessionsCount} buổi</span>
          </div>
          <div className="custom-offer-detail-item">
            <span className="label">Học phí / buổi</span>
            <span className="value">{sessionFee.toLocaleString('vi-VN')} đ</span>
          </div>
          <div className="custom-offer-detail-item full-width">
            <span className="label">Lịch học</span>
            <span className="value">{offer.scheduleSummary || (offer.proposals?.length ? offer.proposals.map(proposalLabel).join(' · ') : isApiMode() ? 'Chưa có lịch từ máy chủ' : 'Thương lượng theo tuần')}</span>
          </div>
        </div>

        <div className="custom-offer-escrow-highlight">
          <div className="custom-offer-escrow-highlight__header" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
              <ShieldCheck size={16} aria-hidden="true" />
              {isApiMode() ? 'Tổng học phí đã niêm yết' : 'Tổng tiền cọc ký quỹ (Escrow)'}
            </span>
            <TNMIcon name="fixed_price" size={24} />
          </div>
          <div className="custom-offer-escrow-highlight__amount">
            {totalAmount.toLocaleString('vi-VN')} đ
          </div>
          <p className="custom-offer-escrow-highlight__note">
            {isApiMode() ? 'Xác nhận sẽ giữ toàn bộ học phí từ số dư khả dụng và gửi lịch để máy chủ tối ưu. Lịch chính thức xuất hiện sau khi ghép lớp được xác nhận.' : 'Ký quỹ demo được xử lý theo buổi học và chính sách hủy. Không có tiền hoặc giao dịch ngân hàng thật.'}
          </p>
        </div>

        {scheduling && <SchedulingStatus key={scheduling.batchId} receipt={scheduling} />}
        {isLearner && status === 'pending' && !scheduling && (
          <>
          {!offer.proposals?.length && <OfferSessionPicker tutorId={tutor?.id} availability={domain?.availability} lessons={domain?.lessons} duration={domain?.settings?.[tutor?.id]?.sessionMinutes} selected={selected} onChange={setSelected} limit={sessionsCount} />}
          {error && <p role="alert" className="offer-error">{error} {!isApiMode() && <Link to="/learner/wallet">Mở ví để nạp tiền</Link>}</p>}
          <div className="custom-offer-actions">
            <button
              type="button"
              className="btn-accept-offer"
              disabled={busy}
              onClick={() => setConfirmOpen(true)}
            >
              <CheckCircle2 size={16} aria-hidden="true" /> {isApiMode() ? 'Xem & xác nhận học phí' : 'Đồng ý & Đặt cọc ngay'}
            </button>
            <button
              type="button"
              className="btn-decline-offer"
              disabled={busy}
              onClick={() => handleRespond('declined')}
            >
              <XCircle size={16} aria-hidden="true" /> Từ chối
            </button>
          </div>
          </>
        )}

        {status === 'accepted' && (
          <div className="custom-offer-result-banner accepted">
            {isApiMode() ? '✓ Máy chủ đã xác nhận lịch học và giữ học phí.' : '✓ Đã đồng ý & Đặt cọc thành công qua TutorNearMe Escrow Shield.'}
          </div>
        )}

        {status === 'declined' && (
          <div className="custom-offer-result-banner declined">
            ✕ Đề xuất đã bị từ chối.
          </div>
        )}

        {!isLearner && status === 'pending' && (
          <div className="custom-offer-result-banner" style={{ background: '#f8fafc', color: '#64748b' }}>
            {isApiMode() ? 'Đang chờ học viên xác nhận lịch học cố định.' : 'Đang chờ học viên phản hồi và thanh toán ký quỹ.'}
          </div>
        )}
      </div>
      {confirmOpen && createPortal(
        <div className="custom-offer-modal-overlay" onClick={closeConfirm}>
          <div className="custom-offer-modal" ref={confirmRef} tabIndex={-1} role="dialog" aria-modal="true" aria-label={isApiMode() ? 'Xác nhận lịch học' : 'Xác nhận đặt cọc'} onClick={event => event.stopPropagation()}>
            <div className="custom-offer-modal__form">
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <TNMIcon name="fixed_price" size={32} />
                <h3 style={{ margin: 0 }}>{isApiMode() ? 'Xác nhận lịch học' : 'Xác nhận đặt cọc'}</h3>
              </div>
              <p>{sessionsCount} buổi · {sessionFee.toLocaleString('vi-VN')} đ / buổi</p>
              <strong>Tổng tiền: {totalAmount.toLocaleString('vi-VN')} đ</strong>
              <ul>
                {(offer.proposals?.length ? offer.proposals : selected).map(session => (
                  <li key={`${session.date}-${session.start}`}>{proposalLabel(session)}</li>
                ))}
              </ul>
              <p>{isApiMode() ? 'Xác nhận sẽ giữ toàn bộ học phí và gửi lịch để máy chủ tối ưu. Chờ kết quả ghép lớp trước khi coi lịch là chính thức.' : 'Tiền demo chuyển vào ký quỹ và chỉ giải ngân sau buổi học. Không có giao dịch ngân hàng thật.'}</p>
              <>
                {isApiMode() && (
                  <label>
                    <input type="checkbox" checked={paymentConsent} disabled={busy} onChange={event => setPaymentConsent(event.target.checked)} /> Tôi đồng ý giữ {totalAmount.toLocaleString('vi-VN')} đ cho {sessionsCount} buổi học.
                  </label>
                )}
                {error && <p role="alert">{error} <Link to="/learner/wallet">Mở ví</Link></p>}
              </>
              <div style={{ display: 'flex', gap: '10px', justifyContent: 'flex-end', marginTop: '12px' }}>
                <button type="button" disabled={busy} className="button button--secondary" onClick={closeConfirm}>Quay lại</button>
                <button type="button" className="button button--primary" disabled={busy || isApiMode() && !paymentConsent} onClick={() => handleRespond('accepted')}>
                  {busy ? 'Đang xác nhận…' : isApiMode() ? 'Xác nhận giữ học phí & lịch học' : 'Xác nhận đặt cọc'}
                </button>
              </div>
            </div>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
}
