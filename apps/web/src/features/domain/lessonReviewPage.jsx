import { useEffect, useState } from 'react';
import { apiPage } from '../../api/page.js';
import './lesson-homework.css';

const emptyReviews = [];

export function useLessonReviewPage(path, { manual = false, accountContext = '' } = {}) {
  const [page, setPage] = useState(1);
  const [requested, setRequested] = useState(!manual);
  const [attempt, setAttempt] = useState(0);
  const [response, setResponse] = useState(null);
  const requestKey = path && requested ? `${accountContext}:${path}:${page}:${attempt}` : '';
  useEffect(() => {
    if (!requestKey) return;
    let current = true;
    apiPage(path, { page, limit: 20 }).then(result => {
      if (current) setResponse({ key: requestKey, result });
    });
    return () => { current = false; };
  }, [path, page, requestKey]);

  const result = requestKey && response?.key === requestKey ? response.result : null;
  return {
    requested,
    pending: Boolean(requestKey && !result),
    loaded: Boolean(result?.ok),
    rows: result?.ok ? result.data : emptyReviews,
    meta: result?.ok ? result.meta : null,
    error: result && !result.ok ? result : null,
    load: () => setRequested(true),
    retry: () => setAttempt(value => value + 1),
    setPage,
  };
}

export function LessonReviewPageStatus({ list }) {
  if (!list.requested) return (
    <div className="tnm-domain-feedback__actions">
      <button type="button" className="button button--secondary button--sm" onClick={list.load}>
        Xem nhận xét đã duyệt
      </button>
    </div>
  );
  if (list.pending) return <p role="status" className="tnm-domain-feedback__status">Đang tải nhận xét…</p>;
  if (list.error) return (
    <div className="tnm-domain-feedback">
      <p role="alert" className="tnm-domain-feedback__alert">
        <span>Không tải được nhận xét.{list.error.requestId && ` Mã yêu cầu: ${list.error.requestId}`}</span>
        <button type="button" className="button button--secondary button--sm" onClick={list.retry}>
          Thử lại
        </button>
      </p>
    </div>
  );
  return null;
}
