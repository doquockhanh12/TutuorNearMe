import { useEffect, useRef, useState } from 'react';
import {
  cancelPayoutRequest,
  createPaymentIntent,
  createPayoutRequest,
  fetchPaymentIntent,
  fetchPaymentIntents,
  fetchPayoutRequests,
  financialError,
  financialMoney,
  isValidPayosCheckoutUrl,
  processSandboxPayment,
  reconcilePayosTopup,
  requestSandboxRefund,
} from '../../api/payments.js';
import { fetchWalletEscrows, fetchWalletTransaction } from '../../api/wallet.js';
import useDemoAuth from '../auth/DemoAuthContext.jsx';
import useDemoDomain from '../domain/DemoDomainContext.jsx';
import Button from '../../components/Button.jsx';
import TNMIcon from '../../design-system/TNMIcon.jsx';
import './wallet-sandbox.css';

const names = { deposit: 'Nạp tiền sandbox', payout: 'Yêu cầu rút sandbox', refund: 'Yêu cầu hoàn tiền sandbox' };
const statusName = {
  created: 'Đã tạo lệnh',
  pending: 'Đang chờ',
  succeeded: 'Đã nạp',
  failed: 'Thất bại',
  held: 'Đang giữ',
  disputed: 'Tranh chấp · Khóa escrow',
  settled: 'Đã quyết toán',
  refunded: 'Đã hoàn',
  paid: 'Đã chi sandbox',
  cancelled: 'Đã hủy',
};
const payosStatusLabel = {
  EXPIRED: 'Link đã hết hạn',
  CANCELLED: 'Link đã hủy',
  FAILED: 'Thanh toán thất bại',
  PAID: 'Đã thanh toán · Chờ máy chủ đối soát',
  UNDERPAID: 'Chưa thanh toán đủ',
  PROCESSING: 'Đang xử lý thanh toán',
  PENDING: 'Chờ thanh toán',
};

function PayosTopupView({ action, onClose, transactionId, onCloseTransaction }) {
  const { user } = useDemoAuth();
  const { refresh } = useDemoDomain();
  const storageKey = `tnm.payos.topup.${user?.id || 'anonymous'}`;
  const [amount, setAmount] = useState('100000');
  const [rows, setRows] = useState(null);
  const [page, setPage] = useState(1);
  const [checkout, setCheckout] = useState(null);
  const [detail, setDetail] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [version, setVersion] = useState(0);
  const inFlight = useRef(false);
  const operation = useRef(null);
  const formRef = useRef(null);

  useEffect(() => {
    try {
      const saved = sessionStorage.getItem(storageKey);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed?.operationId && parsed?.amountMinor) {
          operation.current = parsed;
          setAmount(String(parsed.amountMinor));
        }
      }
    } catch { /* Private browsing may deny sessionStorage. */ }
  }, [storageKey]);

  useEffect(() => {
    let active = true;
    setError('');
    setRows(null);
    fetchPaymentIntents({ page, limit: 20 }).then(result => {
      if (!active) return;
      if (result.ok) setRows(result.data);
      else setError(financialError(result));
    });
    return () => { active = false; };
  }, [page, version]);

  useEffect(() => {
    setDetail(null);
    if (!transactionId) return;
    let active = true;
    fetchWalletTransaction(transactionId).then(r => {
      if (!active) return;
      if (r.ok) setDetail(r.data);
      else setError(financialError(r));
    });
    return () => { active = false; };
  }, [transactionId]);

  useEffect(() => {
    if (action === 'deposit') formRef.current?.scrollIntoView({ block: 'center' });
  }, [action]);

  async function create(event) {
    event.preventDefault();
    if (inFlight.current) return;
    if (!/^[1-9]\d{0,15}$/.test(amount) || BigInt(amount) < 10000n || BigInt(amount) > BigInt(Number.MAX_SAFE_INTEGER)) {
      setError('Số tiền tối thiểu 10.000 VNĐ và phải là số nguyên được cổng thanh toán hỗ trợ.');
      return;
    }
    inFlight.current = true;
    setBusy(true);
    setError('');
    try {
      if (!operation.current) {
        operation.current = { operationId: crypto.randomUUID(), amountMinor: amount, currency: 'VND' };
      }
      try { sessionStorage.setItem(storageKey, JSON.stringify(operation.current)); } catch { /* Private browsing may deny storage. */ }
      const result = await createPaymentIntent(operation.current);
      if (!result.ok) {
        setError(financialError(result));
        return;
      }
      const row = result.data;
      if (row.provider !== 'payos' || (row.checkoutUrl && !isValidPayosCheckoutUrl(row.checkoutUrl))) {
        setError('Chưa xác nhận được cổng thanh toán. Vui lòng tải lại lệnh nạp.');
        return;
      }
      setCheckout(row);
      operation.current = null;
      try { sessionStorage.removeItem(storageKey); } catch { /* Server receipt already exists. */ }
      setVersion(v => v + 1);
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  async function reconcile(row) {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError('');
    try {
      const result = await reconcilePayosTopup(row.id, crypto.randomUUID());
      if (!result.ok) {
        setError(financialError(result));
        return;
      }
      setVersion(v => v + 1);
      await refresh?.();
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  return (
    <section className="wallet-sandbox" aria-labelledby="payos-topup-title">
      <div className="wallet-sandbox-header">
        <TNMIcon name="wallet_deposit" size={38} />
        <div>
          <h2 id="payos-topup-title" style={{ margin: 0 }}>Nạp tiền qua payOS</h2>
          <p style={{ margin: '4px 0 0' }}>
            Tối thiểu 10.000 VNĐ. Không thu phí nạp. Chỉ ghi có khi máy chủ xác minh thanh toán; quay lại từ payOS chưa có nghĩa ví đã được cộng tiền.
          </p>
        </div>
      </div>

      {action && action !== 'deposit' && (
        <p role="status">Rút và hoàn tiền thật chưa được mở trong luồng nạp payOS. Không có giao dịch nào được thực hiện.</p>
      )}
      {error && <p role="alert">{error}</p>}

      {action === 'deposit' && (
        <form ref={formRef} onSubmit={create} className="wallet-sandbox__form" aria-label="Nạp tiền qua payOS">
          <label>
            Số tiền VNĐ
            <input
              required
              inputMode="numeric"
              pattern="[1-9][0-9]{0,15}"
              value={amount}
              disabled={busy || Boolean(operation.current)}
              onChange={e => setAmount(e.target.value)}
            />
          </label>
          <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
            <Button disabled={busy} type="submit">
              {busy ? 'Đang xử lý…' : operation.current ? 'Thử lại cùng lệnh nạp' : 'Tạo thanh toán payOS'}
            </Button>
            <Button type="button" variant="secondary" disabled={busy} onClick={onClose}>
              Đóng
            </Button>
          </div>
        </form>
      )}

      {checkout?.checkoutUrl && checkout.status !== 'succeeded' && isValidPayosCheckoutUrl(checkout.checkoutUrl) && (
        <p role="status">
          <a href={checkout.checkoutUrl} target="_blank" rel="noopener noreferrer" style={{ color: 'var(--coral-700, #bd2e20)', fontWeight: 700 }}>
            Mở trang thanh toán payOS
          </a>
        </p>
      )}

      {!rows ? (!error && <p role="status">Đang tải lệnh nạp…</p>) : (
        <>
          {!rows.data.length && <p>Chưa có lệnh nạp payOS.</p>}
          <div className="wallet-sandbox__table" tabIndex={0} role="region" aria-label="Lịch sử nạp payOS">
            <table>
              <thead>
                <tr>
                  <th>Mã lệnh</th>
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
                    <td>
                      {row.reviewCode
                        ? (row.status === 'succeeded' ? 'Lệnh đã ghi có · Chênh lệch chờ đối soát' : 'Chờ đối soát thanh toán')
                        : row.status === 'succeeded'
                          ? statusName.succeeded
                          : payosStatusLabel[row.providerStatus] || statusName[row.status] || 'Chưa xác định'}
                    </td>
                    <td>
                      {isValidPayosCheckoutUrl(row.checkoutUrl)
                        && ['created', 'pending'].includes(row.status)
                        && !['EXPIRED', 'CANCELLED', 'FAILED'].includes(row.providerStatus) && (
                          <a
                            href={row.checkoutUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            style={{ marginRight: '8px', color: 'var(--coral-600, #d83d2e)', fontWeight: 700 }}
                          >
                            Thanh toán
                          </a>
                        )}
                      <Button disabled={busy} onClick={() => reconcile(row)}>
                        Kiểm tra và cập nhật ví
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="wallet-sandbox__actions" style={{ alignItems: 'center' }}>
            <Button disabled={page === 1 || busy} onClick={() => setPage(p => p - 1)}>Trang trước</Button>
            <span style={{ fontSize: '0.9rem', fontWeight: 600 }}>Trang {page}</span>
            <Button disabled={!rows.meta.hasMore || busy} onClick={() => setPage(p => p + 1)}>Trang sau</Button>
          </div>
        </>
      )}

      {transactionId && (
        <section role="region" aria-label="Chi tiết giao dịch ví" style={{ marginTop: '20px', padding: '16px', background: 'var(--surface-warm, #fff9f5)', borderRadius: '16px', border: '1px solid var(--coral-200, #fed7d7)' }}>
          <h3 style={{ margin: '0 0 12px' }}>Chi tiết giao dịch</h3>
          {!detail ? (
            <p>Đang tải…</p>
          ) : (
            <dl style={{ margin: '0 0 16px' }}>
              <dt>Mã</dt><dd>{detail.id}</dd>
              <dt>Loại</dt><dd>{detail.transaction_type}</dd>
              <dt>Biến động</dt><dd style={{ fontWeight: 700, color: 'var(--text-primary, #18213b)' }}>{financialMoney(detail.amount_minor)}</dd>
              <dt>Ghi sổ</dt><dd>{new Date(detail.posted_at).toLocaleString('vi-VN')}</dd>
            </dl>
          )}
          <Button onClick={onCloseTransaction}>Đóng chi tiết</Button>
        </section>
      )}
    </section>
  );
}

export default function WalletSandboxPanel({ providerMode = 'sandbox', action, onClose, transactionId, onCloseTransaction }) {
  if (providerMode === 'payos') {
    return (
      <PayosTopupView
        action={action}
        onClose={onClose}
        transactionId={transactionId}
        onCloseTransaction={onCloseTransaction}
      />
    );
  }

  return (
    <SandboxWalletView
      action={action}
      onClose={onClose}
      transactionId={transactionId}
      onCloseTransaction={onCloseTransaction}
    />
  );
}

function normalizeSandboxWalletPage(result) {
  if (!result || !result.ok) return null;
  const payload = Array.isArray(result.data)
    ? { data: result.data, meta: result.meta }
    : result.data && typeof result.data === 'object'
      ? { data: result.data.data, meta: result.data.meta }
      : null;
  if (!payload || !Array.isArray(payload.data)) return null;
  const { meta } = payload;
  if (!meta || typeof meta !== 'object' || Array.isArray(meta)) return null;
  if (typeof meta.hasMore !== 'boolean') return null;
  return result.summary !== undefined
    ? { data: payload.data, meta, summary: result.summary }
    : { data: payload.data, meta };
}

function SandboxWalletView({ action, onClose, transactionId, onCloseTransaction }) {
  const { user } = useDemoAuth();
  const { refresh, setListQuery } = useDemoDomain();
  const [tab, setTab] = useState('escrows');
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState('');
  const [rows, setRows] = useState(null);
  const [listError, setListError] = useState('');
  const [actionError, setActionError] = useState('');
  const [message, setMessage] = useState('');
  const [version, setVersion] = useState(0);
  const [loading, setLoading] = useState(false);
  const [amount, setAmount] = useState('100000');
  const [reason, setReason] = useState('');
  const [refund, setRefund] = useState(null);
  const [txDetail, setTxDetail] = useState({ id: null, loading: false, data: null, error: '' });
  const [paymentDetail, setPaymentDetail] = useState({ id: null, loading: false, data: null, error: '' });
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [busy, setBusy] = useState(false);
  const [remainderQuote, setRemainderQuote] = useState(null);
  const inFlight = useRef(false);
  const operation = useRef(null);
  const formRef = useRef(null);
  const txReqRef = useRef(0);
  const paymentDetailReqRef = useRef(0);
  const kind = refund ? 'refund' : action;
  const latestAmountRef = useRef(amount);
  const latestKindRef = useRef(kind);
  latestAmountRef.current = amount;
  latestKindRef.current = kind;

  const normalizePayoutAmount = raw => {
    const trimmed = String(raw ?? '').trim();
    if (!trimmed) return null;
    const commaCount = (trimmed.match(/,/g) || []).length;
    const dotCount = (trimmed.match(/\./g) || []).length;
    if (commaCount + dotCount > 1) return null;
    const normalized = trimmed.replace(',', '.');
    if (!/^(?:[1-9][0-9]{0,7}(?:\.[0-9]{1,2})?|0\.(?:0[1-9]|[1-9][0-9]?))$/.test(normalized)) {
      return null;
    }
    return normalized;
  };

  const splitDecimalParts = vndStr => {
    const [intPart, fracPart = ''] = vndStr.split('.');
    return [intPart, fracPart.padEnd(2, '0')];
  };

  const parseValidRemainderQuote = (data, expectedAmount) => {
    if (!data || typeof data !== 'object' || !expectedAmount) return null;
    if (data.currency !== 'VND') return null;
    const { requestedVnd, wholeVnd, remainderVnd } = data;
    if (
      typeof requestedVnd !== 'string' ||
      typeof wholeVnd !== 'string' ||
      typeof remainderVnd !== 'string'
    ) {
      return null;
    }
    if (!/^(?:[1-9][0-9]{0,7}(?:\.[0-9]{1,2})?|0\.(?:0[1-9]|[1-9][0-9]?))$/.test(requestedVnd)) return null;
    if (!/^(?:0|[1-9][0-9]{0,7})$/.test(wholeVnd)) return null;
    if (!/^0\.(?:0[1-9]|[1-9][0-9]?)$/.test(remainderVnd)) return null;
    const [reqW, reqF] = splitDecimalParts(requestedVnd);
    const [expW, expF] = splitDecimalParts(expectedAmount);
    const [, remF] = splitDecimalParts(remainderVnd);
    if (reqW !== expW || reqF !== expF) return null;
    if (wholeVnd !== reqW || remF !== reqF) return null;
    return { requestedVnd, wholeVnd, remainderVnd, currency: 'VND' };
  };

  const formatWholeVnd = wholeStr => wholeStr.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  const formatRemainderVnd = vndStr => {
    const [intPart, fracPart] = splitDecimalParts(vndStr);
    return `${intPart},${fracPart}`;
  };
  const safeMoney = value => {
    if (typeof value === 'string' && /^-?\d+$/.test(value)) return financialMoney(value);
    if (typeof value === 'number' && Number.isSafeInteger(value)) return financialMoney(value);
    return 'Chưa có dữ liệu';
  };

  useEffect(() => {
    let active = true;
    setLoading(true);
    setListError('');
    setRows(null);
    const params = { page, limit: 20, ...(status ? { status } : {}) };
    const loader = tab === 'escrows'
      ? fetchWalletEscrows(params)
      : tab === 'payments'
        ? fetchPaymentIntents(params)
        : fetchPayoutRequests(params);
    loader.then(result => {
      if (!active) return;
      if (result?.ok) {
        const normalized = normalizeSandboxWalletPage(result);
        if (normalized) setRows(normalized);
        else {
          setRows(null);
          setListError('Dữ liệu danh sách giao dịch không hợp lệ. Vui lòng thử lại.');
        }
      } else {
        setListError(result ? financialError(result) : 'Không thể tải danh sách giao dịch. Vui lòng thử lại.');
      }
      setLoading(false);
    }).catch(() => {
      if (!active) return;
      setRows(null);
      setListError('Không thể tải danh sách giao dịch. Vui lòng thử lại.');
      setLoading(false);
    });
    return () => { active = false; };
  }, [tab, page, status, version]);

  const formatDetailFailure = (err, fallback) => (
    err && typeof err === 'object' && !Array.isArray(err) && ('error' in err || 'code' in err || 'requestId' in err || 'status' in err)
      ? financialError(err)
      : fallback
  );

  const resetPaymentDetail = () => {
    paymentDetailReqRef.current += 1;
    setPaymentDetail({ id: null, loading: false, data: null, error: '' });
  };

  const openPaymentIntentDetail = intentId => {
    if (!intentId) return;
    const reqId = ++paymentDetailReqRef.current;
    setPaymentDetail({ id: intentId, loading: true, data: null, error: '' });
    Promise.resolve().then(() => fetchPaymentIntent(intentId)).then(r => {
      if (paymentDetailReqRef.current !== reqId) return;
      if (
        r?.ok
        && r.data
        && String(r.data.id) === String(intentId)
        && (!r.data.kind || r.data.kind === 'deposit')
      ) {
        setPaymentDetail({ id: intentId, loading: false, data: r.data, error: '' });
      } else {
        setPaymentDetail({
          id: intentId,
          loading: false,
          data: null,
          error: r && !r.ok ? financialError(r) : 'Không thể tải chi tiết lệnh nạp. Vui lòng thử lại.',
        });
      }
    }).catch(err => {
      if (paymentDetailReqRef.current !== reqId) return;
      setPaymentDetail({
        id: intentId,
        loading: false,
        data: null,
        error: formatDetailFailure(err, 'Không thể tải chi tiết lệnh nạp. Vui lòng thử lại.'),
      });
    });
  };

  const closeTransactionDetail = () => {
    txReqRef.current += 1;
    setTxDetail({ id: null, loading: false, data: null, error: '' });
    onCloseTransaction?.();
  };

  useEffect(() => () => {
    txReqRef.current += 1;
    paymentDetailReqRef.current += 1;
  }, []);

  useEffect(() => {
    resetPaymentDetail();
  }, [tab, page, status, version, user?.id, user?.role, user?.context]);

  useEffect(() => {
    const reqId = ++txReqRef.current;
    if (!transactionId) {
      setTxDetail({ id: null, loading: false, data: null, error: '' });
      return;
    }
    let active = true;
    setTxDetail({ id: transactionId, loading: true, data: null, error: '' });
    Promise.resolve().then(() => fetchWalletTransaction(transactionId)).then(r => {
      if (!active || txReqRef.current !== reqId) return;
      if (r?.ok && r.data && (r.data.id == null || String(r.data.id) === String(transactionId))) {
        setTxDetail({ id: transactionId, loading: false, data: r.data, error: '' });
      } else {
        setTxDetail({
          id: transactionId,
          loading: false,
          data: null,
          error: r && !r.ok ? financialError(r) : 'Không thể tải chi tiết giao dịch. Vui lòng thử lại.',
        });
      }
    }).catch(err => {
      if (!active || txReqRef.current !== reqId) return;
      setTxDetail({
        id: transactionId,
        loading: false,
        data: null,
        error: formatDetailFailure(err, 'Không thể tải chi tiết giao dịch. Vui lòng thử lại.'),
      });
    });
    return () => { active = false; };
  }, [transactionId]);

  useEffect(() => {
    setRemainderQuote(null);
    if (kind) formRef.current?.scrollIntoView({ block: 'center' });
  }, [kind]);

  const run = async (endpoint, payload, process = false) => {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setActionError('');
    setMessage('');
    const key = JSON.stringify([endpoint, payload]);
    if (operation.current?.key !== key) operation.current = { key, id: crypto.randomUUID(), intentId: null };
    try {
      const processMatch = /^payments\/([^/]+)\/process$/.exec(endpoint);
      let result = process && operation.current.intentId
        ? { ok: true, data: { id: operation.current.intentId } }
        : await (endpoint === 'payments/intents'
          ? createPaymentIntent({ ...payload, operationId: operation.current.id })
          : endpoint === 'payout-requests'
            ? createPayoutRequest({ ...payload, operationId: operation.current.id })
            : endpoint.endsWith('/refund-request')
              ? requestSandboxRefund(refund.id, { ...payload, operationId: operation.current.id })
              : processSandboxPayment(processMatch?.[1] || '', operation.current.id));
      if (!result.ok) {
        const errCode = result.code || result.error?.code || result.data?.code;
        if (endpoint === 'payout-requests' && result.status === 409 && errCode === 'PAYOUT_REMAINDER_CONSENT_REQUIRED') {
          const quote = parseValidRemainderQuote(result.data, payload?.amountMinor);
          const stillCurrent =
            latestKindRef.current === 'payout' &&
            normalizePayoutAmount(latestAmountRef.current) === payload?.amountMinor;
          if (quote && stillCurrent) {
            setRemainderQuote({ ...quote, submittedAmount: payload.amountMinor });
          } else {
            setRemainderQuote(null);
            setActionError('Không thể xác nhận phần tiền lẻ cho số tiền rút hiện tại. Vui lòng thử lại.');
          }
          operation.current = null;
          return;
        }
        if (endpoint === 'payout-requests' && result.status === 503 && errCode === 'FRACTIONAL_PAYOUT_UNAVAILABLE') {
          setRemainderQuote(null);
          const rawReqId = result.requestId ?? result.data?.requestId;
          const reqId = typeof rawReqId === 'string' && rawReqId.trim() ? rawReqId.trim() : '';
          setActionError(
            reqId
              ? `Chưa ghi nhận khoản rút hoặc quyên góp. Mã tham chiếu: ${reqId}`
              : 'Chưa ghi nhận khoản rút hoặc quyên góp.',
          );
          operation.current = null;
          return;
        }
        setActionError(financialError(result));
        return;
      }
      if (
        endpoint === 'payout-requests' &&
        result.data?.status === 'no_payout' &&
        (result.status === undefined || result.status === 200)
      ) {
        setRemainderQuote(null);
        setMessage('Bạn đã chọn giữ tiền lẻ trong ví.');
        operation.current = null;
        setRefund(null);
        onClose?.();
        setVersion(v => v + 1);
        await refresh();
        return;
      }
      if (process) {
        if (endpoint === 'payout-requests' && result.status !== undefined && result.status !== 201) {
          setRemainderQuote(null);
          setMessage(`Máy chủ xác nhận: ${statusName[result.data?.status] || 'Chưa xác định'}.`);
          operation.current = null;
          setRefund(null);
          onClose?.();
          setVersion(v => v + 1);
          await refresh();
          return;
        }
        const paymentId = typeof result.data?.id === 'string' ? result.data.id.trim() : '';
        if (!paymentId) {
          setRemainderQuote(null);
          setActionError('Phản hồi giao dịch không hợp lệ. Vui lòng kiểm tra lịch sử giao dịch.');
          operation.current = null;
          return;
        }
        operation.current.intentId = paymentId;
        const delivered = await processSandboxPayment(paymentId, crypto.randomUUID());
        if (!delivered.ok) {
          setActionError(financialError(delivered));
          setVersion(v => v + 1);
          return;
        }
        result = delivered;
      }
      setMessage(`Máy chủ xác nhận: ${statusName[result.data?.status] || 'Chưa xác định'}.`);
      setRemainderQuote(null);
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
    if (inFlight.current) return;
    if (kind === 'refund') return run(`payments/${refund.id}/refund-request`, { reason });
    if (kind === 'deposit') {
      const depositAmount = String(amount ?? '').trim();
      if (!/^[1-9][0-9]{0,7}$/.test(depositAmount)) {
        setActionError('Số tiền nạp phải là số nguyên dương hợp lệ.');
        return;
      }
      return run('payments/intents', { amountMinor: depositAmount, currency: 'VND' }, true);
    }
    const payoutAmount = normalizePayoutAmount(amount);
    if (!payoutAmount) {
      setRemainderQuote(null);
      setActionError('Số tiền rút không hợp lệ. Vui lòng nhập số dương tối đa 8 chữ số nguyên và 2 chữ số thập phân.');
      return;
    }
    setRemainderQuote(null);
    return run('payout-requests', { amountMinor: payoutAmount, currency: 'VND' }, true);
  };

  const submitRemainderChoice = donateRemainder => {
    if (inFlight.current || kind !== 'payout' || !remainderQuote) return;
    const currentNormalized = normalizePayoutAmount(amount);
    if (!currentNormalized || currentNormalized !== remainderQuote.submittedAmount) {
      setRemainderQuote(null);
      return;
    }
    return run(
      'payout-requests',
      { amountMinor: currentNormalized, currency: 'VND', donateRemainder: Boolean(donateRemainder) },
      true,
    );
  };

  const activeRemainderQuote =
    kind === 'payout' &&
    remainderQuote &&
    normalizePayoutAmount(amount) === remainderQuote.submittedAmount
      ? remainderQuote
      : null;

  return (
    <section className="wallet-sandbox" aria-labelledby="wallet-sandbox-title">
      <div className="wallet-sandbox-header">
        <TNMIcon name="secure_payment" size={38} />
        <div>
          <h2 id="wallet-sandbox-title" style={{ margin: 0 }}>Giao dịch sandbox</h2>
          <p style={{ margin: '4px 0 0' }}>
            Không kết nối ngân hàng. Học phí được giữ cho toàn bộ yêu cầu trước khi chốt lớp. Các khoản giữ dưới đây do máy chủ xác nhận.
          </p>
        </div>
      </div>

      {(actionError || listError) && <p role="alert">{[actionError, listError].filter(Boolean).join(' · ')}</p>}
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
                    <td style={{ fontWeight: 700 }}>{safeMoney(row.amountMinor)}</td>
                    <td>{statusName[row.status] || 'Chưa xác định'}</td>
                    <td>
                      {tab === 'payments' && row.kind === 'deposit' && (
                        <Button type="button" disabled={busy} onClick={() => openPaymentIntentDetail(row.id)}>
                          Chi tiết lệnh nạp
                        </Button>
                      )}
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
                        <Button disabled={busy} onClick={async () => {
                          if (inFlight.current) return;
                          inFlight.current = true;
                          setBusy(true);
                          setActionError('');
                          setMessage('');
                          try {
                            const res = await cancelPayoutRequest(row.id, crypto.randomUUID());
                            if (!res.ok) setActionError(financialError(res));
                            else {
                              setMessage(`Máy chủ xác nhận: ${statusName[res.data.status] || 'Chưa xác định'}.`);
                              operation.current = null;
                              setVersion(v => v + 1);
                              await refresh();
                            }
                          } finally {
                            inFlight.current = false;
                            setBusy(false);
                          }
                        }}>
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
              <input
                required
                inputMode={kind === 'payout' ? 'decimal' : 'numeric'}
                pattern={kind === 'payout'
                  ? '(?:[1-9][0-9]{0,7}(?:[.,][0-9]{1,2})?|0[.,](?:0[1-9]|[1-9][0-9]?))'
                  : '[1-9][0-9]{0,7}'}
                value={amount}
                onChange={e => {
                  setAmount(e.target.value);
                  setRemainderQuote(null);
                }}
              />
              <small>{kind === 'deposit' ? 'Tối đa 5.000.000 đ' : 'Tối đa 50.000.000 đ; chỉ dùng tiền thử nghiệm.'}</small>
            </label>
          )}
          {activeRemainderQuote && (
            <div
              role="region"
              aria-label="Xác nhận phần tiền lẻ"
              style={{
                marginTop: '12px',
                padding: '12px 14px',
                borderRadius: '12px',
                background: 'var(--surface-warm, #fff9f5)',
                border: '1px solid var(--coral-200, #fed7d7)',
              }}
            >
              <p style={{ margin: '0 0 6px', fontWeight: 600 }}>
                Số tiền rút có phần lẻ dưới 1 VND. Vui lòng chọn cách xử lý phần lẻ:
              </p>
              <p style={{ margin: '0 0 4px' }}>
                Phần nguyên rút ra: <strong>{formatWholeVnd(activeRemainderQuote.wholeVnd)} VND</strong>
              </p>
              <p style={{ margin: '0 0 10px' }}>
                Phần tiền lẻ: <strong>{formatRemainderVnd(activeRemainderQuote.remainderVnd)} VND</strong>
              </p>
              <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
                <Button type="button" disabled={busy} onClick={() => submitRemainderChoice(false)}>
                  Giữ lại trong ví
                </Button>
                <Button type="button" disabled={busy} onClick={() => submitRemainderChoice(true)}>
                  Quyên góp phần lẻ
                </Button>
              </div>
            </div>
          )}
          <div style={{ display: 'flex', gap: '10px', marginTop: '6px' }}>
            <Button type="submit" disabled={busy}>
              {busy ? 'Đang xử lý…' : 'Gửi yêu cầu sandbox'}
            </Button>
            <Button type="button" disabled={busy} onClick={() => { setRemainderQuote(null); setRefund(null); onClose?.(); }}>
              Đóng
            </Button>
          </div>
        </form>
      )}

      {paymentDetail.id && (
        <section
          role="region"
          aria-label="Chi tiết lệnh nạp"
          style={{ marginTop: '20px', padding: '16px', background: 'var(--surface-warm, #fff9f5)', borderRadius: '16px', border: '1px solid var(--coral-200, #fed7d7)' }}
        >
          <h3 style={{ margin: '0 0 12px' }}>Chi tiết lệnh nạp</h3>
          {paymentDetail.loading ? (
            <p>Đang tải…</p>
          ) : paymentDetail.error ? (
            <p role="alert">{paymentDetail.error}</p>
          ) : paymentDetail.data ? (
            <dl style={{ margin: '0 0 16px' }}>
              <dt>Mã</dt><dd>{paymentDetail.data.id}</dd>
              {paymentDetail.data.kind && (
                <>
                  <dt>Loại</dt><dd>{names[paymentDetail.data.kind] || 'Giao dịch'}</dd>
                </>
              )}
              <dt>Số tiền</dt><dd style={{ fontWeight: 700, color: 'var(--text-primary, #18213b)' }}>{safeMoney(paymentDetail.data.amountMinor)}</dd>
              <dt>Trạng thái</dt><dd>{statusName[paymentDetail.data.status] || 'Chưa xác định'}</dd>
              {paymentDetail.data.currency && (
                <>
                  <dt>Tiền tệ</dt><dd>{paymentDetail.data.currency}</dd>
                </>
              )}
            </dl>
          ) : null}
          <Button type="button" onClick={resetPaymentDetail}>Đóng chi tiết</Button>
        </section>
      )}

      {transactionId && (() => {
        const txMatches = txDetail.id === transactionId;
        const txLoading = !txMatches || txDetail.loading;
        const txError = txMatches ? txDetail.error : '';
        const txData = txMatches ? txDetail.data : null;
        return (
          <section role="region" aria-label="Chi tiết giao dịch ví" style={{ marginTop: '20px', padding: '16px', background: 'var(--surface-warm, #fff9f5)', borderRadius: '16px', border: '1px solid var(--coral-200, #fed7d7)' }}>
            <h3 style={{ margin: '0 0 12px' }}>Chi tiết giao dịch</h3>
            {txLoading ? (
              <p>Đang tải…</p>
            ) : txError ? (
              <p role="alert">{txError}</p>
            ) : txData ? (
              <dl style={{ margin: '0 0 16px' }}>
                <dt>Mã</dt><dd>{txData.id}</dd>
                <dt>Loại</dt><dd>{txData.transaction_type}</dd>
                <dt>Biến động</dt><dd style={{ fontWeight: 700, color: 'var(--text-primary, #18213b)' }}>{safeMoney(txData.amount_minor)}</dd>
                <dt>Ghi sổ</dt><dd>{new Date(txData.posted_at).toLocaleString('vi-VN')}</dd>
              </dl>
            ) : null}
            <Button type="button" onClick={closeTransactionDetail}>Đóng chi tiết</Button>
          </section>
        );
      })()}
    </section>
  );
}
