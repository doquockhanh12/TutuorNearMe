import { useRef, useState } from 'react';
import Button from '../../components/Button.jsx';
import { financialError } from '../../api/payments.js';
import { retryOperation } from '../../api/tutor.js';
import { evaluateTutorClass } from '../../api/tutorEvaluation.js';

export default function SettledClassEvaluation({ requestId }) {
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const inFlight = useRef(false);
  const operation = useRef(retryOperation());

  async function evaluate() {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError('');
    setResult(null);
    try {
      const response = await operation.current('evaluate-class', { requestId }, id => evaluateTutorClass(requestId, id));
      if (response.ok) setResult(response.data);
      else setError(financialError(response));
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  return (
    <section aria-label="Đánh giá lớp sau quyết toán" style={{ marginTop: '16px' }}>
      <Button size="sm" variant="secondary" disabled={busy} onClick={evaluate}>Tính và lưu đánh giá lớp</Button>
      {error && <p role="alert" className="auth-message auth-message--error">{error}</p>}
      {result && (
        <p role="status">
          {result.evaluationComplete ? 'Đã lưu đánh giá lớp.' : 'Lớp đang chờ hoàn tất đánh giá.'}
          {` Tổng số buổi: ${result.totalLessons}. `}
          {result.averageRating == null ? 'Chưa có đánh giá được duyệt.' : `Điểm chất lượng: ${Number(result.averageRating).toLocaleString('vi-VN')} / 10.`}
        </p>
      )}
    </section>
  );
}
