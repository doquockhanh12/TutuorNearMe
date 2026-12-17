import { useEffect, useRef, useState } from 'react';
import { fetchWalletEarnings } from '../../api/wallet.js';
import { financialError, financialMoney } from '../../api/payments.js';
import { tutorTransactionLabel } from '../../api/tutor.js';
import useDemoAuth from '../auth/DemoAuthContext.jsx';
import Button from '../../components/Button.jsx';
import TNMIcon from '../../design-system/TNMIcon.jsx';
import './wallet-sandbox.css';

const CLASS_SETTLEMENT_TYPES = new Set(['class_settlement', 'class_financial_closeout', 'class']);

function cleanText(value) {
  return typeof value === 'string' ? value.trim() : '';
}

function earningRequestRef(row) {
  return row?.request_id ?? row?.requestId ?? row?.reference_id ?? row?.referenceId ?? null;
}

function earningTransactionRef(row) {
  return row?.transaction_id ?? row?.ledger_transaction_id ?? row?.transactionId ?? row?.ledgerTransactionId ?? null;
}

function isClassSettlementRow(row) {
  if (!row || row.lesson_id != null) return false;
  const kind =
    row.transaction_type ??
    row.transactionType ??
    row.source_type ??
    row.sourceType ??
    row.entry_type ??
    row.entryType ??
    row.earning_type ??
    row.earningType ??
    row.kind ??
    null;
  return (
    CLASS_SETTLEMENT_TYPES.has(kind) ||
    CLASS_SETTLEMENT_TYPES.has(row.confirmation_status) ||
    Boolean(earningRequestRef(row))
  );
}

function earningPostedAt(row) {
  return row?.settled_at ?? row?.settledAt ?? row?.posted_at ?? row?.postedAt ?? row?.created_at ?? row?.createdAt ?? null;
}

function parseDateTime(value) {
  if (value == null || value === '') return { text: null, iso: undefined };
  const ms = Date.parse(value);
  if (!Number.isFinite(ms)) return { text: null, iso: undefined };
  const date = new Date(ms);
  return { text: date.toLocaleString('vi-VN'), iso: date.toISOString() };
}

function formatEarningAmountDetail(row) {
  const exact = row?.amount_exact ?? row?.amountExact ?? row?.settled_amount_exact ?? row?.settledAmountExact;
  if (typeof exact === 'string') {
    const match = /^([+-]?)(\d+)(?:\.(\d+))?$/.exec(exact.trim());
    if (match) {
      const [, sign, whole, frac = ''] = match;
      const trimmedFrac = frac.replace(/0+$/, '');
      const wholeBig = BigInt(whole);
      const isZero = wholeBig === 0n && !trimmedFrac;
      const isNegative = sign === '-' && !isZero;
      const prefix = isZero ? '' : isNegative ? '-' : '+';
      return {
        text: `${prefix}${wholeBig.toLocaleString('vi-VN')}${trimmedFrac ? `,${trimmedFrac}` : ''} đ`,
        polarity: isZero ? 'zero' : isNegative ? 'negative' : 'positive',
      };
    }
  }
  const minor = row?.amount_minor;
  if (minor == null || minor === '') {
    return { text: financialMoney(null), polarity: 'empty' };
  }
  if (
    typeof minor === 'bigint' ||
    (typeof minor === 'number' && Number.isSafeInteger(minor)) ||
    (typeof minor === 'string' && /^[+-]?\d+$/.test(minor.trim()))
  ) {
    const minorBig = BigInt(typeof minor === 'string' ? minor.trim() : minor);
    const formatted = financialMoney(minorBig);
    if (minorBig > 0n) {
      return { text: formatted.startsWith('+') ? formatted : `+${formatted}`, polarity: 'positive' };
    }
    if (minorBig < 0n) return { text: formatted, polarity: 'negative' };
    return { text: formatted, polarity: 'zero' };
  }
  return { text: financialMoney(null), polarity: 'empty' };
}

function earningConfirmationLabel(row) {
  if (isClassSettlementRow(row)) return tutorTransactionLabel('class_settlement');
  return row?.confirmation_status === 'resolved_release' ? 'Admin phân xử' : 'Learner xác nhận';
}

export default function TutorEarningsPanel() {
  const { user } = useDemoAuth();
  const actorId = user?.id ?? null;
  const actorContext = user?.context ?? null;
  const isTutor = user?.role === 'tutor';
  const actorKey = actorId ? `${actorId}:${user?.role ?? ''}:${actorContext ?? ''}` : null;
  const previousActorKey = useRef(actorKey);
  const [data, setData] = useState(null);
  const [page, setPage] = useState(1);
  const [error, setError] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [range, setRange] = useState({});
  const [version, setVersion] = useState(0);

  useEffect(() => {
    if (previousActorKey.current && previousActorKey.current !== actorKey) {
      setData(null);
      setError('');
      setPage(1);
      setFrom('');
      setTo('');
      setRange({});
    }
    previousActorKey.current = actorKey;
  }, [actorKey]);

  useEffect(() => {
    let active = true;
    setData(null);
    setError('');
    if (!actorId || !isTutor) return () => { active = false; };
    fetchWalletEarnings({ page, limit: 20, ...range }).then(r => {
      if (active) {
        if (r.ok) setData(r.data);
        else setError(financialError(r));
      }
    }).catch(() => {
      if (active) setError('Chưa tải được dữ liệu thu nhập.');
    });
    return () => { active = false; };
  }, [actorId, actorContext, isTutor, page, range, version]);

  const rows = Array.isArray(data?.data) ? data.data : [];

  return (
    <div className="tutor-income tutor-earnings-panel">
      <div className="tutor-earnings-panel__header">
        <TNMIcon name="earnings_wallet" size={40} />
        <div>
          <h2>Thu nhập từ buổi học đã xác nhận và quyết toán</h2>
          <p>
            Tiền nạp và các khoản quyết toán chưa có xác nhận hợp lệ không được tính vào thu nhập đủ điều kiện rút.
          </p>
        </div>
      </div>

      {error && <p role="alert" className="wallet-sandbox__alert">{error}</p>}

      {!data ? (
        <p role="status" className="wallet-sandbox__status">
          {!actorId
            ? 'Phiên đăng nhập đã kết thúc. Vui lòng đăng nhập lại để xem thu nhập.'
            : !isTutor
              ? 'Chỉ tài khoản gia sư mới có dữ liệu thu nhập.'
              : error
                ? 'Chưa tải được dữ liệu thu nhập.'
                : 'Đang tải dữ liệu thu nhập…'}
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
              <section key={key}>
                <div className="tutor-earnings-panel__kpi-head">
                  <h3>{label}</h3>
                  <TNMIcon name={iconName} size={22} confirmed={iconName === 'tutor_payout'} />
                </div>
                <strong className="tutor-earnings-panel__kpi-value">
                  {financialMoney(data[key])}
                </strong>
              </section>
            ))}
          </div>

          {data.unattributedBalanceMinor != null && (
            <p className="tutor-earnings-panel__unattributed">
              Số dư nạp / chưa gắn nguồn thu nhập hợp lệ: <strong className="wallet-sandbox__amount-cell">{financialMoney(data.unattributedBalanceMinor)}</strong> (không được rút).
            </p>
          )}

          <form
            className="tutor-earnings-panel__filter"
            onSubmit={e => {
              e.preventDefault();
              setPage(1);
              setRange({
                ...(from ? { from: new Date(`${from}T00:00:00`).toISOString() } : {}),
                ...(to ? { to: new Date(`${to}T23:59:59`).toISOString() } : {}),
              });
            }}
          >
            <label>
              Từ ngày quyết toán
              <input type="date" value={from} onChange={e => setFrom(e.target.value)} />
            </label>
            <label>
              Đến ngày quyết toán
              <input type="date" value={to} onChange={e => setTo(e.target.value)} />
            </label>
            <Button type="submit">Lọc thu nhập</Button>
          </form>

          <div
            className="income-table-wrap"
            tabIndex={0}
            role="region"
            aria-label="Bảng thu nhập đã quyết toán"
          >
            <table className="income-table">
              <caption className="sr-only">Thu nhập từ buổi học và lớp học đã quyết toán</caption>
              <thead>
                <tr>
                  <th scope="col">Buổi học</th>
                  <th scope="col">Quyết toán</th>
                  <th scope="col">Thu nhập</th>
                  <th scope="col">Xác nhận</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row, index) => {
                  const classRow = isClassSettlementRow(row);
                  const subject = cleanText(row.subject) || cleanText(row.title);
                  const requestRef = earningRequestRef(row);
                  const fallbackRef = requestRef ?? earningTransactionRef(row) ?? row.id ?? null;
                  const postedDate = parseDateTime(earningPostedAt(row));
                  const postedDateText = postedDate.text || 'Chưa có thời điểm quyết toán';
                  const lessonStartText = parseDateTime(row.lesson_starts_at).text;
                  const amountDetail = formatEarningAmountDetail(row);
                  const amountClass =
                    amountDetail.polarity === 'positive'
                      ? 'tutor-earnings-panel__amount-cell is-positive'
                      : amountDetail.polarity === 'negative'
                        ? 'tutor-earnings-panel__amount-cell is-negative'
                        : 'tutor-earnings-panel__amount-cell';

                  return (
                    <tr key={row.id || fallbackRef || index}>
                      <td data-label="Buổi học">
                        {classRow ? (
                          <>
                            <strong>{subject || 'Lớp học đã quyết toán'}</strong>
                            <span className="sr-only"> </span>
                            <br />
                            <small>
                              {subject
                                ? 'Lớp học đã quyết toán'
                                : requestRef
                                  ? `Mã lớp: ${requestRef}`
                                  : fallbackRef
                                    ? `Mã đối soát: ${fallbackRef}`
                                    : 'Chưa có mã lớp'}
                            </small>
                          </>
                        ) : (
                          <>
                            <strong>{subject || row.lesson_id || 'Buổi học đã quyết toán'}</strong>
                            <span className="sr-only"> </span>
                            <br />
                            <small>
                              {lessonStartText || 'Chưa có thời gian buổi học'}
                            </small>
                          </>
                        )}
                        <span className="sr-only"> </span>
                      </td>
                      <td data-label="Quyết toán" className="tutor-earnings-panel__date-cell">
                        {postedDate.iso ? <time dateTime={postedDate.iso}>{postedDateText}</time> : postedDateText}
                        <span className="sr-only"> </span>
                      </td>
                      <td data-label="Thu nhập" className={amountClass}>
                        {amountDetail.text}
                        <span className="sr-only"> </span>
                      </td>
                      <td data-label="Xác nhận">
                        {earningConfirmationLabel(row)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {!rows.length && <p className="tutor-earnings-panel__empty">Chưa có thu nhập đủ điều kiện trong khoảng này.</p>}

          <div className="wallet-sandbox__action-row wallet-sandbox__pager">
            <Button variant="secondary" size="sm" className="wallet-sandbox__outline-btn" disabled={page === 1} onClick={() => setPage(p => p - 1)}>Trang trước</Button>
            <span className="wallet-sandbox__page-label">Trang {page}</span>
            <Button variant="secondary" size="sm" className="wallet-sandbox__outline-btn" disabled={!data.meta?.hasMore} onClick={() => setPage(p => p + 1)}>Trang sau</Button>
          </div>
        </>
      )}

      <div className="wallet-sandbox__action-row">
        <Button variant="secondary" size="sm" className="wallet-sandbox__outline-btn" disabled={!actorId || !isTutor} onClick={() => setVersion(v => v + 1)}>Tải lại thu nhập</Button>
      </div>
    </div>
  );
}
