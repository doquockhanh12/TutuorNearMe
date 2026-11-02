import { useEffect, useRef, useState } from 'react';
import { apiClient } from '../../api/client.js';
import { financialError, financialMoney, paymentMutation } from '../../api/payments.js';
import useDemoAuth from '../auth/DemoAuthContext.jsx';
import useDemoDomain from '../domain/DemoDomainContext.jsx';
import Button from '../../components/Button.jsx';
import TNMIcon from '../../design-system/TNMIcon.jsx';
import './wallet-sandbox.css';

const names = { deposit: 'Nạp tiền sandbox', payout: 'Yêu cầu rút sandbox', refund: 'Yêu cầu hoàn tiền sandbox' };
const statusName = { pending: 'Đang chờ', succeeded: 'Đã nạp', failed: 'Thất bại', held: 'Đang giữ', disputed: 'Tranh chấp · Khóa escrow', settled: 'Đã quyết toán', refunded: 'Đã hoàn', paid: 'Đã chi sandbox', cancelled: 'Đã hủy' };

export default function WalletSandboxPanel({ action, onClose, transactionId, onCloseTransaction }) {
  const { user } = useDemoAuth();
  const { refresh, setListQuery } = useDemoDomain();
  const [tab, setTab] = useState('escrows'), [page, setPage] = useState(1), [status, setStatus] = useState('');
  const [rows, setRows] = useState(null), [error, setError] = useState(''), [message, setMessage] = useState(''), [version, setVersion] = useState(0), [loading, setLoading] = useState(false);
  const [amount, setAmount] = useState('100000'), [reason, setReason] = useState(''), [refund, setRefund] = useState(null), [detail, setDetail] = useState(null);
  const [from, setFrom] = useState(''), [to, setTo] = useState(''), [busy, setBusy] = useState(false);
  const inFlight = useRef(false), operation = useRef(null), formRef = useRef(null);
  const kind = refund ? 'refund' : action;
  const path = tab === 'payouts' ? 'payout-requests' : tab === 'payments' ? 'payments/intents' : 'wallet/me/escrows';

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    setRows(null);
    apiClient(`/api/${path}?${new URLSearchParams({ page, limit: 20, ...(status ? { status } : {}) })}`).then(result => {
      if (!active) return;
      if (result.ok) setRows(result.data);
      else setError(financialError(result));
      setLoading(false);
    });
    return () => { active = false; };
  }, [path, page, status, version]);

  useEffect(() => {
    setDetail(null);
    if (!transactionId) return;
    let active = true;
    apiClient(`/api/wallet/me/transactions/${transactionId}`).then(r => {
      if (!active) return;
      if (r.ok) setDetail(r.data);
      else setError(financialError(r));
    });
    return () => { active = false; };
  }, [transactionId]);

  useEffect(() => {
    if (kind) formRef.current?.scrollIntoView({ block: 'center' });
  }, [kind]);

  const run = async (endpoint, payload, process = false) => {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError('');
    setMessage('');
    const key = JSON.stringify([endpoint, payload]);
    if (operation.current?.key !== key) operation.current = { key, id: crypto.randomUUID() };
    try {
      let result = await paymentMutation(endpoint, { ...payload, operationId: operation.current.id });
      if (!result.ok) { setError(financialError(result)); return; }
      if (process) {
        const delivered = await paymentMutation(`payments/${result.data.id}/process`, { operationId: crypto.randomUUID() });
        if (delivered.ok) result = delivered;
        else setError(financialError(delivered));
      }
      setMessage(`Máy chủ xác nhận: ${statusName[result.data.status] || result.data.status}. TEST MONEY — NO REAL VALUE.`);
      operation.current = null;
      setRefund(null);
      onClose?.();
      setVersion(v => v + 1);
      await refresh();
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  };

  const submit = e => {
    e.preventDefault();
    if (kind === 'refund') return run(`payments/${refund.id}/refund-request`, { reason });
    return run(kind === 'deposit' ? 'payments/intents' : 'payout-requests', { amountMinor: amount, currency: 'VND' }, true);
  };

  return (
    <section className="wallet-sandbox" aria-labelledby="wallet-sandbox-title">
      <div className="wallet-sandbox-header">
        <TNMIcon name="secure_payment" size={38} />
        <div>
          <h2 id="wallet-sandbox-title" style={{ margin: 0 }}>Giao dịch sandbox</h2>
          <p style={{ margin: '4px 0 0' }}>
            TEST MONEY — NO REAL VALUE. Không kết nối ngân hàng. Học phí được giữ cho toàn bộ yêu cầu trước khi chốt lớp. Các khoản giữ dưới đây do máy chủ xác nhận.
          </p>
        </div>
      </div>

      {error && <p role="alert">{error}</p>}
      {message && <p role="status">{message}</p>}

      <div className="wallet-sandbox__actions">
        {[
          ['escrows', 'Khoản giữ', 'escrow_held'],
          ['payments', 'Lệnh nạp', 'wallet_deposit'],
          ...(user.role === 'tutor' ? [['payouts', 'Yêu cầu rút', 'tutor_payout']] : []),
        ].map(([key, label, iconName]) => (
          <Button
            key={key}
            disabled={busy}
            variant={tab === key ? 'primary' : 'secondary'}
            onClick={() => { setTab(key); setPage(1); setStatus(''); }}
          >
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
              <TNMIcon name={iconName} size={18} confirmed={iconName === 'tutor_payout'} />
              {label}
            </span>
          </Button>
        ))}
        <Button disabled={busy || loading} onClick={() => { setVersion(v => v + 1); refresh(); }}>
          Tải lại
        </Button>
      </div>

      <form
        className="wallet-sandbox__actions"
        onSubmit={e => {
          e.preventDefault();
          setListQuery('transactions', {
            page: 1,
            from: from ? new Date(`${from}T00:00:00`).toISOString() : undefined,
            to: to ? new Date(`${to}T23:59:59`).toISOString() : undefined,
          });
        }}
      >
        <label>
          Giao dịch từ ngày
          <input type="date" value={from} onChange={e => setFrom(e.target.value)} />
        </label>
        <label>
          Đến ngày
          <input type="date" value={to} onChange={e => setTo(e.target.value)} />
        </label>
        <Button type="submit">Lọc lịch sử ví</Button>
      </form>

      <label style={{ display: 'grid', gap: '6px', maxWidth: '240px', margin: '14px 0' }}>
        Lọc trạng thái
        <select
          value={status}
          onChange={e => { setStatus(e.target.value); setPage(1); }}
        >
          <option value="">Tất cả</option>
          {(tab === 'escrows'
            ? ['held', 'disputed', 'settled', 'refunded']
            : tab === 'payments'
            ? ['pending', 'succeeded', 'failed', 'refunded']
            : ['pending', 'paid', 'failed', 'cancelled']
          ).map(s => (
            <option key={s} value={s}>{statusName[s]}</option>
          ))}
        </select>
      </label>

      {loading && <p role="status">Đang tải giao dịch…</p>}

      {rows && (
        <>
          <div className="wallet-sandbox__table" tabIndex={0} role="region" aria-label="Bảng giao dịch sandbox, có thể cuộn">
            <table>
              <thead>
                <tr>
                  <th>Mã</th>
                  <th>Số tiền</th>
                  <th>Trạng thái</th>
                  <th>Thao tác</th>
                </tr>
              </thead>
              <tbody>
                {rows.data.map(row => (
                  <tr key={row.id}>
                    <td>{row.id}</td>
                    <td style={{ fontWeight: 700 }}>{financialMoney(row.amountMinor)}</td>
                    <td>{statusName[row.status]}</td>
                    <td>
                      {['deposit', 'payout'].includes(row.kind) && row.status === 'pending' && (
                        <Button disabled={busy} onClick={() => run(`payments/${row.id}/process`, {})}>
                          Xử lý sandbox
                        </Button>
                      )}
                      {user.role === 'learner' && ['held', 'succeeded'].includes(row.status) && (
                        <Button disabled={busy} onClick={() => { setRefund(row); setReason(''); }}>
                          Hoàn tiền sandbox
                        </Button>
                      )}
                      {row.kind === 'payout' && row.status === 'pending' && (
                        <Button disabled={busy} onClick={() => run(`payout-requests/${row.id}/cancel`, {})}>
                          Hủy yêu cầu
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {!rows.data.length && <p>Chưa có giao dịch phù hợp.</p>}

          <div className="wallet-sandbox__actions" style={{ alignItems: 'center' }}>
            <Button disabled={page === 1 || loading} onClick={() => setPage(p => p - 1)}>
              Trang trước
            </Button>
            <span style={{ fontSize: '0.9rem', fontWeight: 600 }}>Trang {page}</span>
            <Button disabled={!rows.meta.hasMore || loading} onClick={() => setPage(p => p + 1)}>
              Trang sau
            </Button>
          </div>
        </>
      )}

      {kind && (
        <form ref={formRef} className="wallet-sandbox__form" onSubmit={submit} aria-label={names[kind]}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <TNMIcon
              name={kind === 'deposit' ? 'wallet_deposit' : kind === 'payout' ? 'tutor_payout' : 'finance_dispute'}
              size={28}
              confirmed={kind === 'payout'}
            />
            <h3 style={{ margin: 0 }}>{names[kind]}</h3>
          </div>
          {kind === 'refund' ? (
            <label>
              Lý do
              <textarea required minLength={10} maxLength={500} value={reason} onChange={e => setReason(e.target.value)} />
            </label>
          ) : (
            <label>
              Số tiền VND
              <input required inputMode="numeric" pattern="[1-9][0-9]{0,7}" value={amount} onChange={e => setAmount(e.target.value)} />
              <small>{kind === 'deposit' ? 'Tối đa 5.000.000 đ' : 'Tối đa 50.000.000 đ; chỉ dùng tiền thử nghiệm.'}</small>
            </label>
          )}
          <div style={{ display: 'flex', gap: '10px', marginTop: '6px' }}>
            <Button type="submit" disabled={busy}>
              {busy ? 'Đang xử lý…' : 'Gửi yêu cầu sandbox'}
            </Button>
            <Button type="button" disabled={busy} onClick={() => { setRefund(null); onClose?.(); }}>
              Đóng
            </Button>
          </div>
        </form>
      )}

      {transactionId && (
        <section role="region" aria-label="Chi tiết giao dịch ví" style={{ marginTop: '20px', padding: '16px', background: '#f8fafc', borderRadius: '16px', border: '1px solid #e2e8f0' }}>
          <h3 style={{ margin: '0 0 12px' }}>Chi tiết giao dịch</h3>
          {!detail ? (
            <p>Đang tải…</p>
          ) : (
            <dl style={{ margin: '0 0 16px' }}>
              <dt>Mã</dt>
              <dd>{detail.id}</dd>
              <dt>Loại</dt>
              <dd>{detail.transaction_type}</dd>
              <dt>Biến động</dt>
              <dd style={{ fontWeight: 700, color: '#0f172a' }}>{financialMoney(detail.amount_minor)}</dd>
              <dt>Ghi sổ</dt>
              <dd>{new Date(detail.posted_at).toLocaleString('vi-VN')}</dd>
            </dl>
          )}
          <Button onClick={onCloseTransaction}>Đóng chi tiết</Button>
        </section>
      )}
    </section>
  );
}
