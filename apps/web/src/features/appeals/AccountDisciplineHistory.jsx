import { useEffect, useState } from 'react';
import { apiClient } from '../../api/client.js';
import Button from '../../components/Button.jsx';

const restrictionLabels = {
  cannot_accept_classes: 'Hạn chế nhận lớp',
  cannot_post_classes: 'Hạn chế đăng lớp',
  appeal_only: 'Hạn chế quyền truy cập',
  full_suspension: 'Khóa tài khoản',
};
const dateTime = new Intl.DateTimeFormat('vi-VN', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Ho_Chi_Minh' });
const formatWhen = value => {
  const date = new Date(value);
  return value && Number.isFinite(date.getTime()) ? dateTime.format(date) : 'Chưa rõ thời điểm';
};
const requestIdPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export default function AccountDisciplineHistory() {
  const [history, setHistory] = useState(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    apiClient('/api/auth/restrictions', { signal: controller.signal }).then(result => {
      if (controller.signal.aborted) return;
      const { restrictions, warnings } = result.data ?? {};
      if (result.ok && Array.isArray(restrictions) && Array.isArray(warnings)) {
        setHistory({ restrictions, warnings });
        return;
      }
      const requestId = requestIdPattern.test(result.requestId || '') ? result.requestId : '';
      setHistory({ error: `Không tải được lịch sử vi phạm.${requestId ? ` Mã yêu cầu: ${requestId}.` : ''}` });
    });
    return () => controller.abort();
  }, [attempt]);

  return (
    <section className="appeal-form appeal-discipline-panel" aria-labelledby="account-discipline-heading">
      <h2 id="account-discipline-heading">Lịch sử vi phạm</h2>
      {!history ? <p role="status">Đang tải lịch sử vi phạm…</p> : history.error ? (
        <div className="appeal-error appeal-error-row" role="alert">
          <span>{history.error}</span>
          <Button type="button" size="sm" variant="secondary" onClick={() => { setHistory(null); setAttempt(value => value + 1); }}>
            Tải lại
          </Button>
        </div>
      ) : history.restrictions.length || history.warnings.length ? (
        <ul className="appeal-discipline-list">
          {history.restrictions.map(({ id, type, reason, startsAt, endsAt, liftedAt }) => (
            <li key={id} className="appeal-discipline-item">
              <div className="appeal-discipline-item__head">
                <strong>{restrictionLabels[type] || 'Hạn chế tài khoản'}</strong>
                <time className="appeal-discipline-meta" dateTime={startsAt}>{formatWhen(startsAt)}</time>
              </div>
              <p className="appeal-prose appeal-prose--flush">{reason}</p>
              {liftedAt ? <p className="appeal-discipline-meta">Đã gỡ hạn chế vào {formatWhen(liftedAt)}.</p> :
                endsAt && <p className="appeal-discipline-meta">Thời hạn đến {formatWhen(endsAt)}.</p>}
            </li>
          ))}
          {history.warnings.map(({ id, reason, issuedAt, revokedAt }) => (
            <li key={id} className="appeal-discipline-item">
              <div className="appeal-discipline-item__head">
                <strong>Cảnh cáo</strong>
                <time className="appeal-discipline-meta" dateTime={issuedAt}>{formatWhen(issuedAt)}</time>
              </div>
              <p className="appeal-prose appeal-prose--flush">{reason}</p>
              {revokedAt && <p className="appeal-discipline-meta">Đã thu hồi cảnh cáo vào {formatWhen(revokedAt)}.</p>}
            </li>
          ))}
        </ul>
      ) : <p>Chưa có cảnh cáo hoặc hạn chế.</p>}
    </section>
  );
}
