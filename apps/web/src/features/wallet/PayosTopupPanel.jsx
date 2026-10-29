import { useEffect, useRef, useState } from 'react';
import { apiClient } from '../../api/client.js';
import { financialError, financialMoney, paymentMutation } from '../../api/payments.js';
import useDemoAuth from '../auth/DemoAuthContext.jsx';
import useDemoDomain from '../domain/DemoDomainContext.jsx';
import Button from '../../components/Button.jsx';
import './wallet-sandbox.css';

const labels = { created: 'Đang tạo thanh toán', pending: 'Chờ thanh toán', succeeded: 'Đã ghi có vào ví',
  failed: 'Thất bại', expired: 'Hết hạn', refunded: 'Đã hoàn tiền' };
export default function PayosTopupPanel({ action, onClose }) {
  const { user } = useDemoAuth(); const { refresh } = useDemoDomain();
  const storageKey = `tnm.payos.topup.${user.id}`;
  const [amount, setAmount] = useState('100000'), [busy, setBusy] = useState(false), [error, setError] = useState('');
  const [rows, setRows] = useState(null), [page, setPage] = useState(1), [version, setVersion] = useState(0);
  const [checkout, setCheckout] = useState(null);
  const inFlight = useRef(false), operation = useRef(null), form = useRef(null);
  useEffect(() => {
    operation.current = null; setCheckout(null);
    try { const saved = JSON.parse(sessionStorage.getItem(storageKey));
      if (saved && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(saved.operationId)
        && /^[1-9]\d{0,15}$/.test(saved.amountMinor) && BigInt(saved.amountMinor)>=10000n && BigInt(saved.amountMinor)<=BigInt(Number.MAX_SAFE_INTEGER)) {
        operation.current = saved; setAmount(saved.amountMinor);
      }
    } catch { /* Storage is optional; server-side idempotency remains authoritative. */ }
  }, [storageKey]);
  useEffect(() => { if (action === 'deposit') form.current?.scrollIntoView({ block: 'center' }); }, [action]);
  useEffect(() => {
    let active = true; setRows(null);
    apiClient(`/api/payments/intents?page=${page}&limit=20`).then(result => {
      if (!active) return; if (result.ok) setRows(result.data); else setError(financialError(result));
    });
    return () => { active = false; };
  }, [page, version, storageKey]);
  async function create(event) {
    event.preventDefault(); if (inFlight.current) return;
    if (!/^[1-9]\d{0,15}$/.test(amount) || BigInt(amount) < 10000n || BigInt(amount) > BigInt(Number.MAX_SAFE_INTEGER)) {
      setError('Số tiền tối thiểu 10.000 VNĐ và phải là số nguyên được cổng thanh toán hỗ trợ.'); return;
    }
    inFlight.current = true; setBusy(true); setError('');
    try {
      if (!operation.current) operation.current = { operationId: crypto.randomUUID(), amountMinor: amount, currency: 'VND' };
      try { sessionStorage.setItem(storageKey, JSON.stringify(operation.current)); } catch { /* Private browsing may deny storage. */ }
      const result = await paymentMutation('payments/intents', operation.current);
      if (!result.ok) { setError(financialError(result)); return; }
      const row = result.data;
      if (row.provider !== 'payos' || (row.checkoutUrl && !/^https:\/\/pay\.payos\.vn\/web\/[a-f0-9]{32}$/i.test(row.checkoutUrl))) {
        setError('Chưa xác nhận được cổng thanh toán. Vui lòng tải lại lệnh nạp.'); return;
      }
      setCheckout(row); operation.current = null;
      try { sessionStorage.removeItem(storageKey); } catch { /* Server receipt already exists. */ }
      setVersion(v => v + 1);
    } finally { inFlight.current = false; setBusy(false); }
  }
  async function reconcile(row) {
    if (inFlight.current) return; inFlight.current = true; setBusy(true); setError('');
    try {
      const result = await paymentMutation(`payments/${row.id}/reconcile`, { operationId: crypto.randomUUID() });
      if (!result.ok) { setError(financialError(result)); return; }
      setVersion(v => v + 1); await refresh();
    } finally { inFlight.current = false; setBusy(false); }
  }
  return <section className="wallet-sandbox" aria-labelledby="payos-topup-title">
    <h2 id="payos-topup-title">Nạp tiền qua payOS</h2>
    <p>Tối thiểu 10.000 VNĐ. Không thu phí nạp. Chỉ ghi có khi máy chủ xác minh thanh toán; quay lại từ payOS chưa có nghĩa ví đã được cộng tiền.</p>
    {action && action!=='deposit' && <p role="status">Rút và hoàn tiền thật chưa được mở trong luồng nạp payOS. Không có giao dịch nào được thực hiện.</p>}
    {error && <p role="alert">{error}</p>}
    {action === 'deposit' && <form ref={form} onSubmit={create} className="wallet-sandbox__form">
      <label>Số tiền VNĐ<input required inputMode="numeric" pattern="[1-9][0-9]{0,15}" value={amount}
        disabled={busy || !!operation.current} onChange={e => setAmount(e.target.value)} /></label>
      <Button disabled={busy} type="submit">{busy ? 'Đang xử lý…' : operation.current ? 'Thử lại cùng lệnh nạp' : 'Tạo thanh toán payOS'}</Button>
      <Button type="button" disabled={busy} onClick={onClose}>Đóng</Button>
    </form>}
    {checkout?.checkoutUrl && checkout.status !== 'succeeded' && <p><a href={checkout.checkoutUrl} target="_blank" rel="noopener noreferrer">Mở trang thanh toán payOS</a></p>}
    {!rows ? (!error && <p role="status">Đang tải lệnh nạp…</p>) : <>
      {!rows.data.length && <p>Chưa có lệnh nạp payOS.</p>}
      <div className="wallet-sandbox__table" tabIndex={0} role="region" aria-label="Lịch sử nạp payOS"><table>
        <thead><tr><th>Mã lệnh</th><th>Số tiền</th><th>Trạng thái</th><th>Thao tác</th></tr></thead>
        <tbody>{rows.data.map(row => <tr key={row.id}><td>{row.id}</td><td>{financialMoney(row.amountMinor)}</td>
          <td>{row.reviewCode ? row.status==='succeeded' ? 'Lệnh đã ghi có · Chênh lệch chờ đối soát' : 'Chờ đối soát thanh toán' : row.status==='succeeded' ? labels.succeeded : ({EXPIRED:'Link đã hết hạn',CANCELLED:'Link đã hủy',FAILED:'Thanh toán thất bại',PAID:'Đã thanh toán · Chờ máy chủ đối soát',UNDERPAID:'Chưa thanh toán đủ'})[row.providerStatus] || labels[row.status] || 'Chưa xác định'}</td><td>
            {row.checkoutUrl && ['created','pending'].includes(row.status) && !['EXPIRED','CANCELLED','FAILED'].includes(row.providerStatus) && <a href={row.checkoutUrl} target="_blank" rel="noopener noreferrer">Thanh toán</a>}
            <Button disabled={busy} onClick={() => reconcile(row)}>Kiểm tra và cập nhật ví</Button>
          </td></tr>)}</tbody></table></div>
      <div className="wallet-sandbox__actions"><Button disabled={page === 1 || busy} onClick={() => setPage(p => p - 1)}>Trang trước</Button>
        <span>Trang {page}</span><Button disabled={!rows.meta.hasMore || busy} onClick={() => setPage(p => p + 1)}>Trang sau</Button></div>
    </>}
  </section>;
}
