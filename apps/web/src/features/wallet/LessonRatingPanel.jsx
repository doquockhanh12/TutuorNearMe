import { useEffect, useRef, useState } from 'react';
import { apiClient } from '../../api/client.js';
import { financialError } from '../../api/payments.js';
import Button from '../../components/Button.jsx';
import './wallet-sandbox.css';

export default function LessonRatingPanel({ lessonId, initialReview, closed = false }) {
  const [rating, setRating] = useState(initialReview?.rating ?? 5);
  const [comment, setComment] = useState(initialReview?.comment ?? '');
  const [saved, setSaved] = useState(Boolean(initialReview));
  const [locallyClosed, setLocallyClosed] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const operation = useRef(null);
  const inFlight = useRef(false);
  const currentLesson = useRef(lessonId);

  useEffect(() => {
    currentLesson.current = lessonId;
    operation.current = null;
    inFlight.current = false;
    setRating(initialReview?.rating ?? 5);
    setComment(initialReview?.comment ?? '');
    setSaved(Boolean(initialReview));
    setLocallyClosed(false);
    setError('');
    setBusy(false);
  }, [lessonId, initialReview?.id]);

  const submit = async event => {
    event.preventDefault();
    if (inFlight.current || closed || locallyClosed) return;
    const payload = { rating: Number(rating), ...(comment.trim() ? { comment: comment.trim() } : {}) };
    const key = JSON.stringify([lessonId, payload]);
    if (operation.current?.key !== key) operation.current = { key, id: crypto.randomUUID() };
    inFlight.current = true;
    setBusy(true);
    setError('');
    try {
      const result = await apiClient(`/api/lessons/${encodeURIComponent(lessonId)}/review`, {
        method: 'POST', body: { operationId: operation.current.id, ...payload },
      });
      if (currentLesson.current !== lessonId) return;
      if (result.ok) {
        operation.current = null;
        setSaved(true);
      } else if (result.status === 409 && result.code === 'LESSON_RATING_CLOSED') {
        setLocallyClosed(true);
      } else {
        setError(financialError(result));
      }
    } finally {
      if (currentLesson.current === lessonId) {
        inFlight.current = false;
        setBusy(false);
      }
    }
  };

  const disabled = busy || closed || locallyClosed;
  return (
    <section className="wallet-rating-panel" aria-label="Đánh giá buổi học">
      <h4>Đánh giá buổi học</h4>
      {saved && <p role="status" className="wallet-sandbox__status">Đã lưu đánh giá buổi học.</p>}
      {(closed || locallyClosed) && <p className="wallet-rating-panel__closed-note">Buổi học đã chốt, bạn không thể thay đổi đánh giá.</p>}
      {error && <p role="alert" className="wallet-sandbox__alert">{error}</p>}
      <form className="wallet-rating-panel__form" onSubmit={submit}>
        <label>
          Điểm đánh giá buổi học
          <select value={rating} disabled={disabled} onChange={event => setRating(Number(event.target.value))}>
            {Array.from({ length: 10 }, (_, index) => index + 1).map(value => <option key={value} value={value}>{value}</option>)}
          </select>
        </label>
        <label>
          Nhận xét buổi học
          <textarea maxLength={2000} value={comment} disabled={disabled} onChange={event => setComment(event.target.value)} />
        </label>
        <div className="wallet-rating-panel__actions">
          <Button type="submit" disabled={disabled}>Gửi đánh giá buổi học</Button>
        </div>
      </form>
    </section>
  );
}
