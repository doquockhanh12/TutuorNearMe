import { useEffect, useState } from 'react';
import { ClipboardList, Search } from 'lucide-react';
import { apiClient } from '../../api/client.js';
import { isApiMode } from '../../api/mode.js';

const pageSize = 20;
const fields = [
  ['actorId', 'Mã người thực hiện', 'text', 36],
  ['action', 'Hành động', 'text', 100],
  ['entityType', 'Loại đối tượng', 'text', 80],
  ['entityId', 'Mã đối tượng', 'text', 36],
  ['from', 'Từ thời điểm', 'datetime-local'],
  ['to', 'Đến thời điểm', 'datetime-local'],
];
const roleLabels = { super_admin: 'Super Admin', admin: 'Admin', learner: 'Learner', tutor: 'Tutor', system: 'Hệ thống' };
const resultLabels = { success: 'Thành công', failed: 'Thất bại', denied: 'Từ chối', pending: 'Đang xử lý', recorded: 'Đã ghi nhận' };
const timeFormatter = new Intl.DateTimeFormat('vi-VN', { dateStyle: 'short', timeStyle: 'medium', timeZone: 'Asia/Ho_Chi_Minh' });
const uuid = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i;

function feePercent(value) {
  const bps = value?.platformFeeBps ?? value?.platform_fee_bps;
  return Number.isInteger(bps) && bps >= 0 && bps <= 10000 ? (bps / 100).toLocaleString('vi-VN') + '%' : null;
}

export function AdminLogsContent() {
  const [draft, setDraft] = useState({});
  const [query, setQuery] = useState({ page: 1, limit: pageSize });
  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(isApiMode);
  const [loadError, setLoadError] = useState('');
  const [filterError, setFilterError] = useState('');

  useEffect(() => {
    if (!isApiMode()) return;
    const request = new AbortController();
    apiClient('/api/super-admin/audit?' + new URLSearchParams(query), { signal: request.signal }).then(response => {
      if (request.signal.aborted) return;
      setLoading(false);
      if (response.ok && Array.isArray(response.data?.items) && response.data?.meta) setResult(response.data);
      else setLoadError('Không thể tải nhật ký hệ thống. Hãy thử lại.');
    });
    return () => request.abort();
  }, [query]);

  function load(next) {
    setLoading(true);
    setLoadError('');
    setResult(null);
    setQuery(next);
  }

  function applyFilters(event) {
    event.preventDefault();
    const next = { page: 1, limit: pageSize };
    for (const [key, value] of Object.entries(draft)) {
      const text = value.trim();
      if (text) next[key] = text;
    }
    setFilterError('');
    if (['actorId', 'entityId'].some(key => next[key] && !uuid.test(next[key]))) {
      setFilterError('Mã người thực hiện và mã đối tượng phải là UUID hợp lệ.');
      return;
    }
    for (const key of ['from', 'to']) {
      if (!next[key]) continue;
      const date = new Date(next[key] + '+07:00');
      if (Number.isNaN(date.getTime())) {
        setFilterError('Thời điểm lọc không hợp lệ.');
        return;
      }
      next[key] = date.toISOString();
    }
    if (next.from && next.to && next.from > next.to) {
      setFilterError('Thời điểm kết thúc phải từ thời điểm bắt đầu trở đi.');
      return;
    }
    load(next);
  }

  return <>
    <div className="sa-panel-heading"><div>
      <h2 id="logs-heading"><ClipboardList size={20} aria-hidden="true" /> Nhật ký hoạt động hệ thống</h2>
      <p>Lọc và xem lịch sử kiểm toán. Bộ lọc thời gian dùng giờ Việt Nam.</p>
    </div></div>
    {!isApiMode() && <p role="status">Cần kết nối API để xem nhật ký hệ thống.</p>}
    {isApiMode() && <>
      <form className="sa-register" onSubmit={applyFilters}>
        <div className="sa-register-grid">
          <label>Vai trò người thực hiện
            <select value={draft.actorRole ?? ''} onChange={event => setDraft(value => ({ ...value, actorRole: event.target.value }))}>
              <option value="">Mọi vai trò</option>
              {Object.entries(roleLabels).map(([role, label]) => <option key={role} value={role}>{label}</option>)}
            </select>
          </label>
          {fields.map(([key, label, type, maxLength]) => <label key={key}>{label}
            <input type={type} maxLength={maxLength} value={draft[key] ?? ''}
              onChange={event => setDraft(value => ({ ...value, [key]: event.target.value }))} />
          </label>)}
        </div>
        <div className="sa-register-footer">
          <button className="sa-primary" type="submit"><Search size={17} aria-hidden="true" /> Lọc nhật ký</button>
        </div>
      </form>
      {filterError && <p className="sa-alert sa-alert--error" role="alert">{filterError}</p>}
      {loadError && <p className="sa-alert sa-alert--error" role="alert">{loadError}</p>}
      {loading && <p className="sa-empty" role="status">Đang tải nhật ký…</p>}
      {result && <>
        <div className="sa-table-scroll sa-audit-table" tabIndex={0} role="region" aria-label="Bảng nhật ký hệ thống">
          <table className="sa-table">
            <thead><tr><th>Thời gian</th><th>Người thực hiện</th><th>Hành động</th><th>Đối tượng</th><th>Kết quả</th></tr></thead>
            <tbody>{result.items.map(log => {
              const before = feePercent(log.before);
              const after = feePercent(log.after);
              const date = new Date(log.createdAt ?? NaN);
              return <tr key={log.id}>
                <td>{Number.isNaN(date.getTime()) ? '—' : timeFormatter.format(date)}</td>
                <td><strong>{roleLabels[log.actorRole] ?? (log.actorId ? 'Tài khoản' : 'Hệ thống')}</strong>{log.actorId && <span>{log.actorId}</span>}</td>
                <td>{log.action}{log.correlationId && <span>Tham chiếu {log.correlationId}</span>}</td>
                <td>{log.entityType ?? '—'}{log.entityId && <span>{log.entityId}</span>}</td>
                <td>{resultLabels[log.result] ?? log.result ?? '—'}{before && after && <span>{before} → {after}</span>}</td>
              </tr>;
            })}</tbody>
          </table>
          {result.items.length === 0 && <p className="sa-empty">Không có nhật ký phù hợp.</p>}
        </div>
        <div className="sa-pagination">
          <span>Trang {result.meta.page}</span>
          <div>
            <button type="button" disabled={query.page <= 1} onClick={() => load({ ...query, page: query.page - 1 })}>Trang trước</button>
            <button type="button" disabled={!result.meta.hasNext} onClick={() => load({ ...query, page: query.page + 1 })}>Trang sau</button>
          </div>
        </div>
      </>}
    </>}
  </>;
}
