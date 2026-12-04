import { useEffect, useState } from 'react';
import { fetchWalletEarnings } from '../../api/wallet.js';
import { financialError, financialMoney } from '../../api/payments.js';
import Button from '../../components/Button.jsx';
import TNMIcon from '../../design-system/TNMIcon.jsx';

export default function TutorEarningsPanel() {
  const [data, setData] = useState(null);
  const [page, setPage] = useState(1);
  const [error, setError] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [range, setRange] = useState({});
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let active = true;
    setData(null);
    setError('');
    fetchWalletEarnings({ page, limit: 20, ...range }).then(r => {
      if (active) {
        if (r.ok) setData(r.data);
        else setError(financialError(r));
      }
    });
    return () => { active = false; };
  }, [page, range, version]);

  return (
    <div
      className="tutor-income"
      style={{
        padding: '24px',
        borderRadius: '20px',
        background: 'var(--surface-white, #ffffff)',
        border: '1px solid var(--border-default-color, #e8e4dc)',
        boxShadow: 'var(--shadow-sm, 0 4px 16px rgba(24, 33, 59, 0.04))',
        margin: '16px 0',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: '14px', marginBottom: '8px' }}>
        <TNMIcon name="earnings_wallet" size={40} />
        <div>
          <h2 style={{ margin: 0, fontSize: '1.35rem', fontWeight: 800, color: 'var(--text-primary, #18213b)' }}>
            Thu nhập từ buổi học đã xác nhận và quyết toán
          </h2>
          <p style={{ margin: '4px 0 0', fontSize: '0.875rem', color: 'var(--text-muted, #5e6d8a)' }}>
            Tiền nạp, tiền fixture và settlement cũ chưa có xác nhận không được tính vào thu nhập đủ điều kiện rút.
          </p>
        </div>
      </div>

      {error && <p role="alert" style={{ color: 'var(--status-danger, #dc2626)', margin: '12px 0', fontWeight: 600 }}>{error}</p>}

      {!data ? (
        <p role="status" style={{ padding: '20px', color: 'var(--text-muted, #5e6d8a)', textAlign: 'center' }}>
          {error ? 'Chưa tải được dữ liệu thu nhập.' : 'Đang tải thu nhập từ ledger…'}
        </p>
      ) : (
        <>
          <div className="income-summary">
            {[
              ['settledEarningsMinor', 'Đã quyết toán hợp lệ', 'earnings_wallet'],
              ['withdrawableEarningsMinor', 'Đủ điều kiện rút', 'tutor_payout'],
              ['awaitingConfirmationMinor', 'Chờ xác nhận', 'escrow_held'],
              ['disputedMinor', 'Khóa do tranh chấp', 'finance_dispute'],
              ['payoutPendingMinor', 'Đang chờ chi', 'secure_payment'],
              ['paidEarningsMinor', 'Đã rút', 'tutor_payout'],
            ].map(([key, label, iconName]) => (
              <section key={key} style={{ padding: '16px', borderRadius: '14px', background: 'var(--surface-warm, #fff9f5)', border: '1px solid var(--coral-200, #fed7d7)' }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '8px' }}>
                  <h3 style={{ margin: 0, fontSize: '0.85rem', fontWeight: 600, color: 'var(--text-secondary, #4b5874)' }}>{label}</h3>
                  <TNMIcon name={iconName} size={22} confirmed={iconName === 'tutor_payout'} />
                </div>
                <strong style={{ fontSize: '1.25rem', fontWeight: 800, color: 'var(--text-primary, #18213b)' }}>
                  {financialMoney(data[key])}
                </strong>
              </section>
            ))}
          </div>

          {data.unattributedBalanceMinor != null && (
            <p style={{ margin: '0 0 12px', fontSize: '0.84rem', color: 'var(--text-secondary, #4b5874)' }}>
              Số dư nạp / chưa gắn nguồn thu nhập hợp lệ: <strong>{financialMoney(data.unattributedBalanceMinor)}</strong> (không được rút).
            </p>
          )}

          <form
            onSubmit={e => {
              e.preventDefault();
              setPage(1);
              setRange({
                ...(from ? { from: new Date(`${from}T00:00:00`).toISOString() } : {}),
                ...(to ? { to: new Date(`${to}T23:59:59`).toISOString() } : {}),
              });
            }}
            style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'flex-end', gap: '12px', padding: '16px', background: 'var(--surface-warm, #fff9f5)', border: '1px solid var(--border-default-color, #e8e4dc)', borderRadius: '14px', margin: '16px 0' }}
          >
            <label style={{ display: 'grid', gap: '4px', fontSize: '0.85rem', fontWeight: 600, color: 'var(--text-primary, #18213b)' }}>
              Từ ngày quyết toán
              <input type="date" value={from} onChange={e => setFrom(e.target.value)} style={{ padding: '8px 12px', borderRadius: '10px', border: '1px solid var(--border-strong, #c8c2b5)', background: 'var(--surface-white, #fff)', color: 'var(--text-primary, #18213b)' }} />
            </label>
            <label style={{ display: 'grid', gap: '4px', fontSize: '0.85rem', fontWeight: 600, color: 'var(--text-primary, #18213b)' }}>
              Đến ngày quyết toán
              <input type="date" value={to} onChange={e => setTo(e.target.value)} style={{ padding: '8px 12px', borderRadius: '10px', border: '1px solid var(--border-strong, #c8c2b5)', background: 'var(--surface-white, #fff)', color: 'var(--text-primary, #18213b)' }} />
            </label>
            <Button type="submit">Lọc thu nhập</Button>
          </form>

          <div className="income-table-wrap" style={{ overflowX: 'auto', margin: '16px 0', borderRadius: '14px', border: '1px solid var(--border-default-color, #e8e4dc)' }}>
            <table className="income-table" style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', minWidth: '560px' }}>
              <thead>
                <tr style={{ background: 'var(--surface-warm, #fff9f5)', borderBottom: '1px solid var(--coral-200, #fed7d7)' }}>
                  <th style={{ padding: '12px 16px', fontSize: '0.85rem', color: 'var(--text-secondary, #4b5874)' }}>Buổi học</th>
                  <th style={{ padding: '12px 16px', fontSize: '0.85rem', color: 'var(--text-secondary, #4b5874)' }}>Quyết toán</th>
                  <th style={{ padding: '12px 16px', fontSize: '0.85rem', color: 'var(--text-secondary, #4b5874)' }}>Thu nhập</th>
                  <th style={{ padding: '12px 16px', fontSize: '0.85rem', color: 'var(--text-secondary, #4b5874)' }}>Xác nhận</th>
                </tr>
              </thead>
              <tbody>
                {data.data.map(row => (
                  <tr key={row.id} style={{ borderBottom: '1px solid var(--border-subtle, #f2eee6)' }}>
                    <td style={{ padding: '12px 16px', overflowWrap: 'anywhere' }}>
                      <strong>{row.subject || row.lesson_id}</strong>
                      <br />
                      <small style={{ color: 'var(--text-muted, #5e6d8a)' }}>{new Date(row.lesson_starts_at).toLocaleString('vi-VN')}</small>
                    </td>
                    <td style={{ padding: '12px 16px', fontSize: '0.875rem' }}>
                      {new Date(row.created_at).toLocaleString('vi-VN')}
                    </td>
                    <td style={{ padding: '12px 16px', fontWeight: 700, color: 'var(--text-primary, #18213b)' }}>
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

          {!data.data.length && <p style={{ padding: '12px', color: 'var(--text-muted, #5e6d8a)' }}>Chưa có thu nhập đủ điều kiện trong khoảng này.</p>}

          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginTop: '16px' }}>
            <Button disabled={page === 1} onClick={() => setPage(p => p - 1)}>Trang trước</Button>
            <span style={{ fontSize: '0.9rem', color: 'var(--text-secondary, #4b5874)', fontWeight: 600 }}>Trang {page}</span>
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
