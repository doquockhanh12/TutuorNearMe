import { useEffect, useRef, useState } from 'react';
import { fetchWalletEarnings } from '../../api/wallet.js';
import { financialError, financialMoney } from '../../api/payments.js';
import { tutorTransactionLabel } from '../../api/tutor.js';
import useDemoAuth from '../auth/DemoAuthContext.jsx';
import Button from '../../components/Button.jsx';
import TNMIcon from '../../design-system/TNMIcon.jsx';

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
      <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '8px' }}>
        <TNMIcon name="earnings_wallet" size={40} />
        <div>
          <h2 style={{ margin: 0, fontSize: '1.35rem', fontWeight: 700, color: 'var(--text-primary, #18213b)' }}>
            Thu nhập từ buổi học đã xác nhận và quyết toán
          </h2>
          <p style={{ margin: '4px 0 0', fontSize: '0.875rem', color: 'var(--text-muted, #5e6d8a)' }}>
            Tiền nạp và các khoản quyết toán chưa có xác nhận hợp lệ không được tính vào thu nhập đủ điều kiện rút.
          </p>
        </div>
      </div>

      {error && <p role="alert" style={{ color: 'var(--status-danger, #dc2626)', margin: '12px 0', fontWeight: 600 }}>{error}</p>}

      {!data ? (
        <p role="status" style={{ padding: '20px', color: 'var(--text-muted, #5e6d8a)', textAlign: 'center' }}>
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
              <section key={key} style={{ padding: '16px', borderRadius: '14px', background: 'var(--surface-warm, #fff9f5)', border: '1px solid var(--coral-200, #fed7d7)' }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '8px' }}>
                  <h3 style={{ margin: 0, fontSize: '0.85rem', fontWeight: 600, color: 'var(--text-secondary, #4b5874)' }}>{label}</h3>
                  <TNMIcon name={iconName} size={22} confirmed={iconName === 'tutor_payout'} />
                </div>
                <strong style={{ fontSize: '1.25rem', fontWeight: 700, fontVariantNumeric: 'tabular-nums', color: 'var(--text-primary, #18213b)' }}>
                  {financialMoney(data[key])}
                </strong>
              </section>
            ))}
          </div>

          {data.unattributedBalanceMinor != null && (
            <p style={{ margin: '0 0 12px', fontSize: '0.84rem', color: 'var(--text-secondary, #4b5874)' }}>
              Số dư nạp / chưa gắn nguồn thu nhập hợp lệ: <strong style={{ fontVariantNumeric: 'tabular-nums' }}>{financialMoney(data.unattributedBalanceMinor)}</strong> (không được rút).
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

          <div
            className="income-table-wrap"
            tabIndex={0}
            role="region"
            aria-label="Bảng thu nhập đã quyết toán"
            style={{ overflowX: 'auto', margin: '16px 0', borderRadius: '14px', border: '1px solid var(--border-default-color, #e8e4dc)' }}
          >
            <table className="income-table" style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', minWidth: '560px', marginTop: 0 }}>
              <caption className="sr-only">Thu nhập từ buổi học và lớp học đã quyết toán</caption>
              <thead>
                <tr style={{ background: 'var(--surface-warm, #fff9f5)', borderBottom: '1px solid var(--coral-200, #fed7d7)' }}>
                  <th scope="col" style={{ padding: '12px 16px', fontSize: '0.85rem', color: 'var(--text-secondary, #4b5874)' }}>Buổi học</th>
                  <th scope="col" style={{ padding: '12px 16px', fontSize: '0.85rem', color: 'var(--text-secondary, #4b5874)' }}>Quyết toán</th>
                  <th scope="col" style={{ padding: '12px 16px', fontSize: '0.85rem', textAlign: 'right', color: 'var(--text-secondary, #4b5874)' }}>Thu nhập</th>
                  <th scope="col" style={{ padding: '12px 16px', fontSize: '0.85rem', color: 'var(--text-secondary, #4b5874)' }}>Xác nhận</th>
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
                  const amountColor =
                    amountDetail.polarity === 'positive'
                      ? 'var(--status-success, #2e7000)'
                      : amountDetail.polarity === 'negative'
                        ? 'var(--status-danger, #dc2626)'
                        : 'var(--text-primary, #18213b)';

                  return (
                    <tr key={row.id || fallbackRef || index} style={{ borderBottom: '1px solid var(--border-subtle, #f2eee6)' }}>
                      <td data-label="Buổi học" style={{ padding: '12px 16px', overflowWrap: 'anywhere' }}>
                        {classRow ? (
                          <>
                            <strong>{subject || 'Lớp học đã quyết toán'}</strong>
                            <span className="sr-only"> </span>
                            <br />
                            <small style={{ color: 'var(--text-muted, #5e6d8a)' }}>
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
                            <small style={{ color: 'var(--text-muted, #5e6d8a)' }}>
                              {lessonStartText || 'Chưa có thời gian buổi học'}
                            </small>
                          </>
                        )}
                        <span className="sr-only"> </span>
                      </td>
                      <td data-label="Quyết toán" style={{ padding: '12px 16px', fontSize: '0.875rem', whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>
                        {postedDate.iso ? <time dateTime={postedDate.iso}>{postedDateText}</time> : postedDateText}
                        <span className="sr-only"> </span>
                      </td>
                      <td
                        data-label="Thu nhập"
                        style={{
                          padding: '12px 16px',
                          fontWeight: 700,
                          whiteSpace: 'nowrap',
                          fontVariantNumeric: 'tabular-nums',
                          textAlign: 'right',
                          color: amountColor,
                        }}
                      >
                        {amountDetail.text}
                        <span className="sr-only"> </span>
                      </td>
                      <td data-label="Xác nhận" style={{ padding: '12px 16px', fontSize: '0.875rem' }}>
                        {earningConfirmationLabel(row)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {!rows.length && <p style={{ padding: '12px', color: 'var(--text-muted, #5e6d8a)' }}>Chưa có thu nhập đủ điều kiện trong khoảng này.</p>}

          <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginTop: '16px' }}>
            <Button disabled={page === 1} onClick={() => setPage(p => p - 1)}>Trang trước</Button>
            <span style={{ fontSize: '0.9rem', color: 'var(--text-secondary, #4b5874)', fontWeight: 600 }}>Trang {page}</span>
            <Button disabled={!data.meta?.hasMore} onClick={() => setPage(p => p + 1)}>Trang sau</Button>
          </div>
        </>
      )}

      <div style={{ marginTop: '16px' }}>
        <Button disabled={!actorId || !isTutor} onClick={() => setVersion(v => v + 1)}>Tải lại thu nhập</Button>
      </div>
    </div>
  );
}
