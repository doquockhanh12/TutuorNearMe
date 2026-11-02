import { useEffect, useState } from 'react';
import { apiClient } from '../../api/client.js';
import { financialError, financialMoney } from '../../api/payments.js';
import Button from '../../components/Button.jsx';
import TNMIcon from '../../design-system/TNMIcon.jsx';
import { Calendar, Filter, RotateCcw } from 'lucide-react';

export default function TutorEarningsPanel() {
  const [data, setData] = useState(null), [page, setPage] = useState(1), [error, setError] = useState(''), [from, setFrom] = useState(''), [to, setTo] = useState(''), [range, setRange] = useState({}), [version, setVersion] = useState(0);

  useEffect(() => {
    let active = true;
    setData(null);
    apiClient(`/api/wallet/me/earnings?${new URLSearchParams({ page, limit: 20, ...range })}`).then(r => {
      if (active) {
        if (r.ok) setData(r.data);
        else setError(financialError(r));
      }
    });
    return () => { active = false; };
  }, [page, range, version]);

  return (
    <div className="tutor-income" style={{ padding: '24px', borderRadius: '20px', background: '#ffffff', border: '1px solid #e2e8f0', boxShadow: '0 4px 16px rgba(15, 23, 42, 0.03)', margin: '16px 0' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '14px', marginBottom: '8px' }}>
        <TNMIcon name="earnings_wallet" size={40} />
        <div>
          <h2 style={{ margin: 0, fontSize: '1.35rem', fontWeight: 800, color: '#0f172a' }}>
            Thu nhập từ buổi học đã xác nhận và quyết toán
          </h2>
          <p style={{ margin: '4px 0 0', fontSize: '0.875rem', color: '#64748b' }}>
            Tiền nạp, tiền fixture và settlement cũ chưa có xác nhận không được tính vào thu nhập đủ điều kiện rút.
          </p>
        </div>
      </div>

      {error && <p role="alert" style={{ color: '#dc2626', margin: '12px 0' }}>{error}</p>}

      {!data ? (
        <p role="status" style={{ padding: '20px', color: '#64748b', textAlign: 'center' }}>
          Đang tải thu nhập từ ledger…
        </p>
      ) : (
        <>
          <div className="income-summary" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(180px, 1fr))', gap: '14px', margin: '20px 0' }}>
            {[
              ['settledEarningsMinor', 'Đã quyết toán hợp lệ', 'earnings_wallet'],
              ['withdrawableEarningsMinor', 'Đủ điều kiện rút', 'tutor_payout'],
              ['awaitingConfirmationMinor', 'Chờ xác nhận', 'escrow_held'],
              ['disputedMinor', 'Khóa do tranh chấp', 'finance_dispute'],
              ['payoutPendingMinor', 'Đang chờ chi', 'secure_payment'],
              ['paidEarningsMinor', 'Đã rút', 'tutor_payout'],
            ].map(([key, label, iconName]) => (
              <section key={key} style={{ padding: '16px', borderRadius: '14px', background: '#f8fafc', border: '1px solid #e2e8f0' }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '8px' }}>
                  <h3 style={{ margin: 0, fontSize: '0.85rem', fontWeight: 600, color: '#475569' }}>{label}</h3>
                  <TNMIcon name={iconName} size={22} confirmed={iconName === 'tutor_payout'} />
                </div>
                <strong style={{ fontSize: '1.25rem', fontWeight: 800, color: '#0f172a' }}>
                  {financialMoney(data[key])}
                </strong>
              </section>
            ))}
          </div>

          <form
            onSubmit={e => {
              e.preventDefault();
              setPage(1);
              setRange({
                ...(from ? { from: new Date(`${from}T00:00:00`).toISOString() } : {}),
                ...(to ? { to: new Date(`${to}T23:59:59`).toISOString() } : {}),
              });
            }}
            style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'flex-end', gap: '12px', padding: '16px', background: '#f8fafc', borderRadius: '14px', margin: '16px 0' }}
          >
            <label style={{ display: 'grid', gap: '4px', fontSize: '0.85rem', fontWeight: 600, color: '#334155' }}>
              Từ ngày quyết toán
              <input type="date" value={from} onChange={e => setFrom(e.target.value)} style={{ padding: '8px 12px', borderRadius: '8px', border: '1px solid #cbd5e1', background: '#fff' }} />
            </label>
            <label style={{ display: 'grid', gap: '4px', fontSize: '0.85rem', fontWeight: 600, color: '#334155' }}>
              Đến ngày quyết toán
              <input type="date" value={to} onChange={e => setTo(e.target.value)} style={{ padding: '8px 12px', borderRadius: '8px', border: '1px solid #cbd5e1', background: '#fff' }} />
            </label>
            <Button type="submit">Lọc thu nhập</Button>
          </form>

          <div className="income-table-wrap" style={{ overflowX: 'auto', margin: '16px 0', borderRadius: '12px', border: '1px solid #e2e8f0' }}>
            <table className="income-table" style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', minWidth: '560px' }}>
              <thead>
                <tr style={{ background: '#f1f5f9', borderBottom: '1px solid #cbd5e1' }}>
                  <th style={{ padding: '12px 16px', fontSize: '0.85rem', color: '#475569' }}>Buổi học</th>
                  <th style={{ padding: '12px 16px', fontSize: '0.85rem', color: '#475569' }}>Quyết toán</th>
                  <th style={{ padding: '12px 16px', fontSize: '0.85rem', color: '#475569' }}>Thu nhập</th>
                  <th style={{ padding: '12px 16px', fontSize: '0.85rem', color: '#475569' }}>Xác nhận</th>
                </tr>
              </thead>
              <tbody>
                {data.data.map(row => (
                  <tr key={row.id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                    <td style={{ padding: '12px 16px', overflowWrap: 'anywhere' }}>
                      <strong>{row.subject || row.lesson_id}</strong>
                      <br />
                      <small style={{ color: '#64748b' }}>{new Date(row.lesson_starts_at).toLocaleString('vi-VN')}</small>
                    </td>
                    <td style={{ padding: '12px 16px', fontSize: '0.875rem' }}>
                      {new Date(row.created_at).toLocaleString('vi-VN')}
                    </td>
                    <td style={{ padding: '12px 16px', fontWeight: 700, color: '#0f172a' }}>
                      {financialMoney(row.amount_minor)}
                    </td>
                    <td style={{ padding: '12px 16px', fontSize: '0.875rem' }}>
                      {row.confirmation_status === 'resolved_release' ? 'Admin phân xử' : 'Learner xác nhận'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {!data.data.length && <p style={{ padding: '12px', color: '#64748b' }}>Chưa có thu nhập đủ điều kiện trong khoảng này.</p>}

          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginTop: '16px' }}>
            <Button disabled={page === 1} onClick={() => setPage(p => p - 1)}>Trang trước</Button>
            <span style={{ fontSize: '0.9rem', color: '#475569', fontWeight: 600 }}>Trang {page}</span>
            <Button disabled={!data.meta.hasMore} onClick={() => setPage(p => p + 1)}>Trang sau</Button>
          </div>
        </>
      )}

      <div style={{ marginTop: '18px' }}>
        <Button onClick={() => setVersion(v => v + 1)}>Tải lại thu nhập</Button>
      </div>
    </div>
  );
}
