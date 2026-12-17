import { useEffect, useState } from 'react';
import Button from '../../components/Button.jsx';
import ApiPagination from '../../components/ApiPagination.jsx';
import { financialError } from '../../api/payments.js';
import { fetchAttendanceReviewQueue } from '../../api/tutorEvaluation.js';
import LessonAdjudicationPanel from '../wallet/LessonAdjudicationPanel.jsx';

export default function AttendanceReviewQueue() {
  const [page, setPage] = useState(1);
  const [version, setVersion] = useState(0);
  const [result, setResult] = useState(null);
  const [selected, setSelected] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let current = true;
    setLoading(true);
    setError('');
    setResult(null);
    fetchAttendanceReviewQueue(page).then(response => {
      if (!current) return;
      if (response.ok && Array.isArray(response.data?.data) && response.data?.meta) setResult(response.data);
      else setError(response.ok ? 'Dữ liệu điểm danh chưa hợp lệ. Vui lòng tải lại.' : financialError(response));
      setLoading(false);
    }).catch(() => {
      if (current) { setError('Không tải được danh sách điểm danh. Vui lòng thử lại.'); setLoading(false); }
    });
    return () => { current = false; };
  }, [page, version]);

  const refresh = () => { setSelected(null); setVersion(value => value + 1); };
  return <section className="admin-card" aria-label="Điểm danh chờ xem xét">
    <h2>Điểm danh chờ xem xét</h2>
    <p>Chọn hồ sơ để xem minh chứng và ghi nhận kết quả.</p>
    {loading && <p role="status">Đang tải danh sách điểm danh…</p>}
    {error && <p role="alert">{error} <Button type="button" variant="secondary" onClick={refresh}>Thử lại</Button></p>}
    {result && !result.data.length && <p>Không có điểm danh đang chờ xem xét.</p>}
    {result && result.data.length > 0 && <ul className="admin-attendance-list">
      {result.data.map(row => <li key={row.eventId} className="admin-attendance-list__item">
        <span>
          <strong>{row.title}</strong>{' · '}{row.eventType === 'check_in' ? 'Check-in' : 'Check-out'}{' · '}
          {new Date(row.recordedAt).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })}
        </span>
        <Button type="button" size="sm" variant="secondary" onClick={() => setSelected(row)}>Mở hồ sơ</Button>
      </li>)}
    </ul>}
    {result && <ApiPagination meta={result.meta} onPageChange={next => { setSelected(null); setPage(next); }} label="Phân trang điểm danh" disabled={loading} />}
    {selected && <LessonAdjudicationPanel key={`${selected.lessonId}:${selected.eventId}`} lessonId={selected.lessonId} role="admin" attendanceEventId={selected.eventId} onChanged={refresh} />}
  </section>;
}
