import { useEffect, useMemo, useRef, useState } from 'react';
import AdminShell from './AdminShell.jsx';
import Button from '../../components/Button.jsx';
import TNMIcon from '../../design-system/TNMIcon.jsx';
import {
  claimIdentityReview, currentIdentityReview, decideIdentityReview, identityEvidenceKinds,
  identityReviewError, identityReviewEvidence,
} from '../../api/identityReview.js';
import './identity-review.css';

const evidenceLabels = {
  document_front: 'Ảnh mặt trước CCCD',
  document_back: 'Ảnh mặt sau CCCD',
  nfc_portrait: 'Chân dung từ chip NFC',
  liveness_selfie: 'Selfie từ Active Liveness',
};

function AssignedReview({ review, onDecided, onExpired, onBusy }) {
  const [images, setImages] = useState({});
  const [loaded, setLoaded] = useState({});
  const [error, setError] = useState('');
  const [imageVersion, setImageVersion] = useState(0);
  const [reason, setReason] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState(null);
  const inFlight = useRef(false);
  const [expired, setExpired] = useState(() => !Number.isFinite(Date.parse(review.expiresAt)) || Date.parse(review.expiresAt) <= Date.now());
  const availableKinds = useMemo(() => identityEvidenceKinds.filter(kind => review.evidenceKinds?.includes(kind)), [review.evidenceKinds]);
  const allImagesLoaded = availableKinds.length > 0 && availableKinds.every(kind => loaded[kind]);
  const checksPassed = review.hybridProofReady === true && ['documentAuthenticity', 'nfc', 'liveness', 'binding'].every(key => review.checks?.[key] === true);

  useEffect(() => {
    const expiresIn = Date.parse(review.expiresAt) - Date.now();
    if (!Number.isFinite(expiresIn) || expiresIn <= 0) { setExpired(true); onExpired(); return; }
    const timer = setTimeout(() => { setExpired(true); onExpired(); }, expiresIn);
    return () => clearTimeout(timer);
  }, [review.expiresAt, onExpired]);

  useEffect(() => {
    if (expired) return;
    let active = true;
    const urls = [];
    setImages({});
    setLoaded({});
    setConfirmed(false);
    setError('');
    Promise.all(availableKinds.map(async kind => {
      const result = await identityReviewEvidence(kind, review.assignmentId);
      if (!active) return;
      if (!result.ok) { setError(identityReviewError(result)); return; }
      const url = URL.createObjectURL(result.data);
      urls.push(url);
      setImages(previous => ({ ...previous, [kind]: url }));
    }));
    return () => { active = false; urls.forEach(url => URL.revokeObjectURL(url)); };
  }, [expired, imageVersion, review.assignmentId, availableKinds]);

  const submit = async decision => {
    const trimmedReason = reason.trim();
    if (inFlight.current || expired || (decision === 'approve' && (!allImagesLoaded || !confirmed || !checksPassed)) || trimmedReason.length < 10 || trimmedReason.length > 500) return;
    const attempt = pending || { decision, input: { operationId: crypto.randomUUID(), expectedAssignmentId: review.assignmentId, reason: trimmedReason, evidenceReviewed: confirmed && allImagesLoaded } };
    if (attempt.decision !== decision) return;
    inFlight.current = true;
    setBusy(true);
    onBusy(true);
    setPending(attempt);
    setError('');
    try {
      const result = await decideIdentityReview(attempt.decision, attempt.input);
      if (result.ok) onDecided(result.data);
      else { setError(identityReviewError(result)); if (result.status > 0 && result.status < 500) setPending(null); }
    } finally { inFlight.current = false; setBusy(false); onBusy(false); }
  };

  if (expired) return <p role="status">Thời gian xử lý hồ sơ đã hết. Tải lại để kiểm tra phân công hiện tại.</p>;
  return (
    <section className="admin-section identity-review" aria-label="Hồ sơ được phân công">
      <div className="identity-review__heading">
        <h2>Đối chiếu chứng cứ</h2>
        <p>Hạn xử lý: <time dateTime={review.expiresAt}>{new Date(review.expiresAt).toLocaleString('vi-VN')}</time></p>
      </div>
      <p>So sánh ảnh tài liệu với chân dung NFC và selfie. Đặc điểm khuôn mặt không thay thế kiểm tra tính xác thực tài liệu, NFC hoặc Liveness.</p>
      {error && <p className="auth-message auth-message--error" role="alert">{error}</p>}
      <div className="identity-review__evidence">
        {availableKinds.map(kind => (
          <figure key={kind} className={`identity-review__image identity-review__image--${kind}`}>
            <figcaption>{evidenceLabels[kind]}</figcaption>
            {images[kind] ? (
              <img
                src={images[kind]}
                alt={evidenceLabels[kind]}
                onLoad={() => setLoaded(previous => ({ ...previous, [kind]: true }))}
                onError={() => {
                  setLoaded(previous => ({ ...previous, [kind]: false }));
                  setError('Không hiển thị được ảnh. Hãy tải lại chứng cứ trước khi quyết định.');
                }}
              />
            ) : (
              <p role="status">Đang tải chứng cứ…</p>
            )}
          </figure>
        ))}
      </div>
      {!allImagesLoaded && (
        <Button variant="secondary" disabled={busy || !!pending} onClick={() => setImageVersion(value => value + 1)}>
          Tải lại chứng cứ
        </Button>
      )}
      <dl className="identity-review__checks">
        <div>
          <dt>Độ tương đồng</dt>
          <dd>{Number.isFinite(review.similarityPercent) ? `${review.similarityPercent}%` : 'Chưa xác định'}</dd>
        </div>
        {review.verificationMode && (
          <div>
            <dt>Chế độ xác thực</dt>
            <dd>{review.verificationMode}</dd>
          </div>
        )}
        {review.reasonCode && (
          <div>
            <dt>Mã trạng thái</dt>
            <dd>{review.reasonCode}</dd>
          </div>
        )}
        {[['documentAuthenticity', 'Tài liệu'], ['nfc', 'NFC'], ['liveness', 'Liveness'], ['binding', 'Liên kết giao dịch']].map(([key, label]) => (
          <div key={key}>
            <dt>{label}</dt>
            <dd>{review.checks?.[key] === true && (key !== 'nfc' || review.hybridProofReady === true) ? 'Đạt' : 'Không đủ điều kiện'}</dd>
          </div>
        ))}
      </dl>
      {!checksPassed && <p role="alert">Chứng cứ chưa đủ điều kiện. Không thể xác minh tài khoản từ hồ sơ này.</p>}
      {!review.hybridProofReady && <p role="status">Hồ sơ chưa có đầy đủ bằng chứng Hybrid độc lập. Có thể từ chối kèm lý do để người dùng xác minh lại; không được phê duyệt bằng ảnh hoặc điểm khuôn mặt.</p>}
      <div className="identity-review__decision">
        <label htmlFor="identity-review-reason">Lý do quyết định (10–500 ký tự sau khi bỏ khoảng trắng đầu/cuối)</label>
        <textarea
          id="identity-review-reason"
          rows={4}
          minLength={10}
          maxLength={500}
          required
          value={reason}
          disabled={busy || !!pending}
          onChange={event => setReason(event.target.value)}
        />
        <label className="identity-review__confirmation">
          <input
            type="checkbox"
            checked={confirmed}
            disabled={!allImagesLoaded || busy || !!pending}
            onChange={event => setConfirmed(event.target.checked)}
          />
          Tôi đã xem đầy đủ {availableKinds.length === 4 ? 'bốn ảnh chứng cứ' : `${availableKinds.length} ảnh chứng cứ hiện có`} và kiểm tra kết quả xác thực.
        </label>
        {pending && !busy && <p role="status">Kết quả chưa được xác nhận. Thử lại quyết định đang chờ với cùng nội dung.</p>}
        <div className="identity-review__actions">
          {['reject', 'approve'].map(decision => (
            <Button
              key={decision}
              variant={decision === 'approve' ? 'primary' : 'secondary'}
              disabled={busy || (decision === 'approve' && (!allImagesLoaded || !confirmed || !checksPassed)) || reason.trim().length < 10 || reason.trim().length > 500 || (!!pending && pending.decision !== decision)}
              onClick={() => submit(decision)}
            >
              {busy && pending?.decision === decision
                ? 'Đang gửi…'
                : pending?.decision === decision
                ? 'Thử lại quyết định'
                : decision === 'approve'
                ? 'Phê duyệt'
                : 'Từ chối'}
            </Button>
          ))}
        </div>
      </div>
    </section>
  );
}

export default function AdminIdentityReviewPage() {
  const [review, setReview] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [version, setVersion] = useState(0);
  const operation = useRef(null);
  const inFlight = useRef(false);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    setReview(null);
    currentIdentityReview().then(result => {
      if (active) {
        if (result.ok) setReview(result.data);
        else setError(identityReviewError(result));
        setLoading(false);
      }
    });
    return () => { active = false; };
  }, [version]);

  const claim = async () => {
    if (inFlight.current || review) return;
    inFlight.current = true;
    setBusy(true);
    setError('');
    setNotice('');
    operation.current ||= crypto.randomUUID();
    try {
      const result = await claimIdentityReview(operation.current);
      if (result.ok) {
        operation.current = null;
        setReview(result.data);
        if (!result.data) setNotice('Hiện chưa có hồ sơ phù hợp trong hàng chờ.');
      } else {
        setError(identityReviewError(result));
        if (result.status > 0 && result.status < 500) operation.current = null;
      }
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  };

  return (
    <AdminShell title="Xét duyệt danh tính">
      <div className="admin-page-head">
        <div className="admin-page-head__title-group">
          <div className="admin-page-head__avatar-badge">
            <TNMIcon name="id_verified" size={42} />
          </div>
          <div>
            <span className="eyebrow">CHỨNG THỰC BẢO MẬT & BLIND KYC</span>
            <h1>Xét duyệt danh tính</h1>
            <p>Hệ thống phân công từng hồ sơ. Chỉ hồ sơ đang được giao cho bạn mới có thể xem và xử lý.</p>
          </div>
        </div>
      </div>
      <div className="identity-review__actions" style={{ marginBottom: 16 }}>
        <Button disabled={loading || busy || !!review} onClick={claim}>
          {busy ? 'Đang nhận hồ sơ…' : 'Nhận hồ sơ tiếp theo'}
        </Button>
        <Button variant="secondary" disabled={loading || busy} onClick={() => setVersion(value => value + 1)}>
          Tải lại hồ sơ hiện tại
        </Button>
      </div>
      {error && <p className="auth-message auth-message--error" role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}
      {loading ? (
        <p role="status">Đang kiểm tra hồ sơ được giao…</p>
      ) : review ? (
        <AssignedReview
          key={review.assignmentId}
          review={review}
          onBusy={setBusy}
          onExpired={() => setNotice('Phân công đã hết hạn. Tải lại hồ sơ hiện tại trước khi tiếp tục.')}
          onDecided={result => {
            setReview(null);
            setNotice(result.status === 'verified' ? 'Đã phê duyệt và xác minh tài khoản.' : 'Đã từ chối hồ sơ.');
          }}
        />
      ) : (
        !error && !notice && <p>Chưa có hồ sơ được giao. Chọn “Nhận hồ sơ tiếp theo” để bắt đầu.</p>
      )}
    </AdminShell>
  );
}
