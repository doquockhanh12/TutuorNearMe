import { useId, useRef, useState } from 'react';
import { reportOffering } from '../../api/offeringDetail.js';

export default function OfferingReport({ tutorId, offering, onUnavailable }) {
  const titleId = useId();
  const dialog = useRef(null);
  const operationId = useRef(null);
  const inFlight = useRef(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [reported, setReported] = useState(false);
  const [stale, setStale] = useState(false);

  const send = async event => {
    event.preventDefault();
    if (inFlight.current || stale || reported) return;
    inFlight.current = true;
    setSubmitting(true);
    setError('');
    operationId.current ??= crypto.randomUUID();
    try {
      const result = await reportOffering(tutorId, offering.id, {
        operationId: operationId.current,
        expectedRevision: offering.publicRevision,
      });
      const receipt = result.data;
      if (result.status === 404 || (result.ok && receipt?.state === 'hidden')) {
        dialog.current?.close();
        onUnavailable(result.ok ? 'Lớp gia sư đang tạm ẩn để kiểm duyệt.' : 'Lớp gia sư hiện không còn được công bố.');
        return;
      }
      if (result.ok && receipt?.state === 'queued') {
        setReported(true);
        dialog.current?.close();
        return;
      }
      const conflict = result.status === 409 && result.code !== 'AUTH_ACCOUNT_CONTEXT_CHANGED';
      setStale(conflict);
      const message = conflict ? 'Nội dung lớp đã thay đổi. Hãy tải lại trang để xem nội dung mới.'
        : 'Chưa thể gửi báo cáo. Vui lòng thử lại.';
      setError(result.requestId ? `${message} Mã yêu cầu: ${result.requestId}` : message);
    } finally {
      inFlight.current = false;
      setSubmitting(false);
    }
  };

  return (
    <>
      {reported ? <p role="status" className="profile-report-status">Đã gửi báo cáo đến bộ phận kiểm duyệt.</p> : (
        <button className="button button--secondary button--sm" type="button" onClick={() => dialog.current.showModal()}>
          Báo cáo lớp gia sư
        </button>
      )}
      <dialog
        ref={dialog}
        className="profile-report-dialog"
        aria-labelledby={titleId}
        onCancel={event => { if (inFlight.current) event.preventDefault(); }}
      >
        <h2 id={titleId} className="profile-report-dialog__title">Báo cáo lớp gia sư</h2>
        <p className="profile-report-dialog__target"><strong>{offering.title}</strong></p>
        <p className="profile-report-dialog__copy">Nội dung đang hiển thị sẽ được gửi đến bộ phận kiểm duyệt.</p>
        {error && <p role="alert" className="profile-report-dialog__error">{error}</p>}
        <form className="profile-report-dialog__actions" onSubmit={send}>
          <button className="button button--secondary button--sm" type="button" disabled={submitting} onClick={() => dialog.current.close()}>
            Đóng
          </button>
          <button className="button button--primary button--sm" type="submit" disabled={submitting || stale}>
            {submitting ? 'Đang gửi báo cáo…' : 'Gửi báo cáo'}
          </button>
        </form>
      </dialog>
    </>
  );
}
