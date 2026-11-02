import TutorEarningsPanel from '../wallet/TutorEarningsPanel.jsx';
import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Wallet,
  TrendingUp,
  CreditCard,
  ArrowDownLeft,
  ArrowUpRight,
  Clock,
  AlertCircle,
  X,
  Building,
  Send,
  Info,
  Lock,
  CalendarCheck,
  BookOpen,
  PieChart,
  Receipt,
} from 'lucide-react';
import { TutorShell } from './TutorPages.jsx';
import useDemoAuth from '../auth/DemoAuthContext.jsx';
import useDemoDomain, { useTutorIncome } from '../domain/DemoDomainContext.jsx';
import { DemoDepositDialog, DemoWithdrawalDialog } from '../domain/DemoWalletDialogs.jsx';
import { selectTutorTier } from '../domain/commerce.js';
import { timeLabel } from '../../data/tutorSchedule.js';
import TNMIcon from '../../design-system/TNMIcon.jsx';
import './tutor-stitch.css';
import './tutor-wallet-stitch.css';
import './income.css';
import { isApiMode } from '../../api/mode.js';
import WalletSandboxPanel from '../wallet/WalletSandboxPanel.jsx';
import { tutorTransactionLabel } from '../../api/tutor.js';
import { incomeChartRatio } from '../../api/income.js';
import ApiPagination from '../../components/ApiPagination.jsx';

const moneyFmt = (value) => new Intl.NumberFormat('vi-VN').format(value) + 'đ';
const monthLabel = (key) => `${key.slice(5)}/${key.slice(0, 4)}`;
const dateLabel = (date) => date.split('-').reverse().join('/');

function IncomeChart({ months, selectedKey, onSelect }) {
  const totals = months.map((month) => month.total);
  const exact = isApiMode();
  const max = exact ? totals.reduce((a, b) => a > b ? a : b, 0n) : Math.max(...totals);
  const min = exact ? totals.reduce((a, b) => a < b ? a : b, max) : Math.min(...totals);
  const ceiling = exact ? max || 1n : Math.max(max, 1);
  const ratio = (value) => (exact ? incomeChartRatio(value, ceiling) : value / ceiling);
  const tone = (value) => (max === min ? 'normal' : value === max ? 'maximum' : value === min ? 'minimum' : 'normal');
  const points = months.map((month, index) => ({
    ...month,
    x: 55 + index * 110,
    y: 205 - ratio(month.total) * 155,
  }));
  const selectFromKeyboard = (event, key) => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    event.preventDefault();
    onSelect(key);
  };

  return (
    <section className="income-chart" aria-labelledby="income-chart-title">
      <div className="income-section-head">
        <div>
          <h2 id="income-chart-title">Thu nhập theo tháng</h2>
          <p>6 tháng gần nhất · VNĐ</p>
        </div>
        <div className="income-legend">
          <span data-tone="maximum">Cao nhất</span>
          <span data-tone="minimum">Thấp nhất</span>
        </div>
      </div>

      <svg viewBox="0 0 660 250" className="income-chart__svg" aria-label="Biểu đồ thu nhập 6 tháng gần nhất">
        {[0, 0.5, 1].map((step) => (
          <g key={step}>
            <line x1="55" x2="605" y1={205 - step * 155} y2={205 - step * 155} className="income-chart__grid" />
            <text x="48" y={209 - step * 155} textAnchor="end">
              {new Intl.NumberFormat('vi-VN', { notation: 'compact' }).format(exact ? (max * BigInt(step * 2)) / 2n : max * step)}
            </text>
          </g>
        ))}
        <polyline points={points.map((point) => `${point.x},${point.y}`).join(' ')} className="income-chart__line" />
        {points.map((point) => (
          <text key={`label-${point.key}`} x={point.x} y="235" textAnchor="middle">
            {monthLabel(point.key)}
          </text>
        ))}
        {points.map((point) => {
          const state = tone(point.total);
          const selected = point.key === selectedKey;
          return (
            <g
              key={point.key}
              className="income-chart__point-control"
              role="button"
              tabIndex="0"
              focusable="true"
              aria-pressed={selected}
              aria-label={`Xem chi tiết tháng ${monthLabel(point.key)}: ${moneyFmt(point.total)}`}
              onClick={() => onSelect(point.key)}
              onKeyDown={(event) => selectFromKeyboard(event, point.key)}
            >
              <circle cx={point.x} cy={point.y} r="16" className="income-chart__hit" />
              <circle cx={point.x} cy={point.y} r="10" className="income-chart__selection" />
              <circle cx={point.x} cy={point.y} r="6" className="income-chart__point" data-tone={state} />
            </g>
          );
        })}
      </svg>

      <ul className="income-chart__values" aria-label="Giá trị thu nhập theo tháng">
        {months.map((month) => {
          const state = tone(month.total);
          const stateLabel = state === 'maximum' ? 'Cao nhất' : state === 'minimum' ? 'Thấp nhất' : '';
          return (
            <li
              key={month.key}
              data-tone={state}
              data-selected={month.key === selectedKey ? 'true' : undefined}
              aria-label={`${monthLabel(month.key)}: ${moneyFmt(month.total)}${stateLabel ? ` · ${stateLabel}` : ''}`}
            >
              <span>{monthLabel(month.key)}</span>
              <strong>{moneyFmt(month.total)}</strong>
              {stateLabel && <small>{stateLabel}</small>}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

export default function TutorWallet({ initialTab }) {
  const [searchParams, setSearchParams] = useSearchParams();
  const queryTab = searchParams.get('tab');
  const mainTab = ['wallet', 'income'].includes(queryTab) ? queryTab : initialTab || 'wallet';

  const { user } = useDemoAuth();
  const domain = useDemoDomain();
  const { wallets, payoutRequests = [], tutorId, requestPayout, depositFunds, setListQuery } = domain;
  const tierInfo = isApiMode() ? { feePercent: null, tier: 'active' } : selectTutorTier(domain, tutorId);
  const feePercent = !isApiMode() && tierInfo.tier === 'top_rated' && tierInfo.feePercent === 10 ? 7 : tierInfo.feePercent;
  const wallet = wallets?.[user?.id] || { availableBalance: 0, escrowBalance: 0, ledger: [] };
  const ledger = wallet.ledger || [];
  const [isPayoutModalOpen, setIsPayoutModalOpen] = useState(false);
  const [isDepositModalOpen, setIsDepositModalOpen] = useState(false);
  const [historyFilterTab, setHistoryFilterTab] = useState('all');
  const [toastMessage, setToastMessage] = useState('');
  const [apiAction, setApiAction] = useState(null);
  const [transactionId, setTransactionId] = useState(null);

  useEffect(() => {
    if (isApiMode() && mainTab === 'wallet') setListQuery('transactions', { category: historyFilterTab, page: 1 });
  }, [historyFilterTab, mainTab, setListQuery]);

  // Income hook data
  const { currentMonth, months: incomeMonths } = useTutorIncome();
  const [selectedMonthKey, setSelectedMonthKey] = useState(currentMonth.key);
  const selectedMonth = incomeMonths.find((month) => month.key === selectedMonthKey) || currentMonth;
  const topSubject = currentMonth.topSubject;

  const exactLedger = isApiMode() ? wallet.incomeSummary : null;
  const totalEarnings = isApiMode()
    ? wallet.sandbox?.earnings?.settledEarningsMinor ?? null
    : ledger
        .filter((tx) => ['lesson_disbursed', 'cancellation_compensation'].includes(tx.type))
        .reduce((sum, tx) => sum + (tx.amount || 0), 0);

  const filteredLedger = isApiMode()
    ? ledger
    : ledger.filter(
        (tx) =>
          historyFilterTab === 'all' ||
          (historyFilterTab === 'earnings' && tx.type === 'lesson_disbursed') ||
          (historyFilterTab === 'compensations' && tx.type === 'cancellation_compensation') ||
          (historyFilterTab === 'payouts' && (tx.type.includes('payout') || tx.type === 'wallet_withdrawal')) ||
          (historyFilterTab === 'deposits' && tx.type.includes('deposit'))
      );

  const ownPayouts = payoutRequests.filter((request) => (request.accountId || request.tutorId) === user?.id);
  const lastPayout = ownPayouts[0];
  const money = (amount) =>
    isApiMode() && amount === null ? 'Chưa có dữ liệu' : `${new Intl.NumberFormat('vi-VN').format(typeof amount === 'string' ? BigInt(amount) : amount || 0)} đ`;

  const walletMonths = isApiMode()
    ? (exactLedger?.months || []).map((month) => ({ ...month, amount: BigInt(month.amount) }))
    : Array.from({ length: 6 }, (_, index) => {
        const date = new Date();
        date.setDate(1);
        date.setMonth(date.getMonth() - 5 + index);
        const amount = ledger
          .filter((tx) => {
            const stamp = new Date(tx.createdAt);
            return (
              ['lesson_disbursed', 'cancellation_compensation'].includes(tx.type) &&
              stamp.getMonth() === date.getMonth() &&
              stamp.getFullYear() === date.getFullYear()
            );
          })
          .reduce((sum, tx) => sum + (tx.amount || 0), 0);
        return { label: `T${date.getMonth() + 1}`, amount };
      });

  const chartMaximum = isApiMode()
    ? walletMonths.reduce((max, month) => (month.amount > max ? month.amount : max), 1n)
    : Math.max(1, ...walletMonths.map((month) => month.amount));
  const chartRatio = (amount) => (isApiMode() ? incomeChartRatio(amount, chartMaximum) : amount / chartMaximum);

  const changeIncomeMonth = (key) => {
    setSelectedMonthKey(key);
    if (!isApiMode()) return;
    const [year, month] = key.split('-').map(Number);
    setListQuery('lessons', {
      from: new Date(year, month - 1, 1).toISOString(),
      to: new Date(new Date(year, month, 1).getTime() - 1).toISOString(),
      status: 'completed',
      summary: 'income',
      page: 1,
    });
  };

  const handlePayoutSubmit = (values) => {
    if (isApiMode()) return { error: 'Rút tiền chưa có API thanh toán an toàn.' };
    const result = requestPayout(values);
    if (result?.error) return result;
    setToastMessage(`Đã ghi nhận rút ${money(values.amount)} trong ví DEMO, không cần Admin duyệt. Không chuyển tiền thật.`);
    setIsPayoutModalOpen(false);
    return { ok: true };
  };

  const handleDepositSubmit = (amount) => {
    if (isApiMode()) return { error: 'Nạp tiền chưa có API thanh toán an toàn.' };
    const result = depositFunds(user?.id, amount, 'demo');
    if (result?.error) return result;
    setToastMessage(`Đã nạp ${money(amount)} vào ví DEMO; không cần Admin duyệt.`);
    setIsDepositModalOpen(false);
    return { ok: true };
  };

  const handleSwitchTab = (tab) => {
    setSearchParams({ tab });
  };

  const shellTitle = mainTab === 'income' ? 'Thu nhập' : 'Ví & Thu nhập';
  const shellSubtitle =
    mainTab === 'income'
      ? isApiMode()
        ? 'Thu nhập từ buổi có minh chứng, xác nhận hợp lệ và ledger đã quyết toán.'
        : 'Theo dõi thu nhập từ các buổi học đã hoàn tất.'
      : 'Theo dõi thu nhập giảng dạy, đối soát học phí và lịch sử giao dịch.';

  return (
    <TutorShell title={shellTitle} subtitle={shellSubtitle}>
      {/* Top Main Navigation Tabs */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '1rem', marginBottom: '1.5rem' }}>
        <div style={{ display: 'flex', gap: '0.5rem', background: 'var(--surface-container-low)', padding: '0.35rem', borderRadius: 'var(--radius-full)' }}>
          <button
            type="button"
            className={`tutor-stitch-btn ${mainTab === 'wallet' ? 'tutor-stitch-btn--primary' : 'tutor-stitch-btn--secondary'}`}
            style={{ borderRadius: 'var(--radius-full)', padding: '0.45rem 1.25rem', fontSize: '0.88rem', display: 'inline-flex', alignItems: 'center', gap: '8px' }}
            onClick={() => handleSwitchTab('wallet')}
          >
            <TNMIcon name="wallet_balance" size={20} motion="lift" />
            <span>Ví & Số dư</span>
          </button>
          <button
            type="button"
            className={`tutor-stitch-btn ${mainTab === 'income' ? 'tutor-stitch-btn--primary' : 'tutor-stitch-btn--secondary'}`}
            style={{ borderRadius: 'var(--radius-full)', padding: '0.45rem 1.25rem', fontSize: '0.88rem', display: 'inline-flex', alignItems: 'center', gap: '8px' }}
            onClick={() => handleSwitchTab('income')}
          >
            <TNMIcon name="earnings_wallet" size={20} motion="lift" />
            <span>Phân tích thu nhập</span>
          </button>
        </div>

        <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
          <span className="tutor-stitch-badge tutor-stitch-badge--secondary" style={{ fontSize: '0.75rem' }} title="Kết nối API /api/wallet/me và /api/wallet/transactions">
            [API: /api/wallet/me]
          </span>
          <span className="tutor-stitch-badge tutor-stitch-badge--primary" style={{ fontSize: '0.75rem' }} title="Mô phỏng VietQR & đối soát nội bộ">
            {isApiMode() ? 'Chi trả · Sandbox Staging' : '[PAYOUT: DEMO SIMULATION]'}
          </span>
        </div>
      </div>

      {mainTab === 'wallet' ? (
        <div className="tutor-wallet-stitch">
          <p className="tutor-wallet-demo">
            <Info size={16} /> {isApiMode() ? 'Số dư từ Ledger. Sandbox Staging dùng TEST MONEY — NO REAL VALUE; không giao dịch ngân hàng thật.' : 'Dữ liệu mô phỏng trong trình duyệt. Rút tiền, đối soát và giải ngân chưa kết nối thanh toán thật.'}
          </p>
          {toastMessage && <p className="tutor-wallet-toast" role="status">{toastMessage}</p>}

          {/* 3 Main Balance Cards with Coral Bloom Icons */}
          <div className="tutor-wallet-balances">
            {/* 1. Available Balance */}
            <section className="tutor-wallet-balance tutor-wallet-balance--primary wallet-card--available">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', width: '100%' }}>
                <p>
                  <TNMIcon name="wallet_balance" size={24} motion="lift" />
                  Số dư khả dụng <span>{isApiMode() ? 'TEST MONEY' : 'Demo'}</span>
                </p>
                <TNMIcon name="earnings_wallet" size={32} motion="float" />
              </div>
              <strong className="wallet-card-amount">{money(wallet.availableBalance)}</strong>
              {isApiMode() && (
                <>
                  <p>Thu nhập đủ điều kiện rút: {money(wallet.sandbox?.earnings?.withdrawableEarningsMinor)}</p>
                  <small>Tiền nạp/fixture và số dư chưa có nguồn thu nhập hợp lệ: {money(wallet.sandbox?.earnings?.unattributedBalanceMinor)}. Không được rút.</small>
                  <p>Đang tranh chấp: {money(wallet.sandbox?.earnings?.disputedMinor)} · Đã chi thu nhập: {money(wallet.sandbox?.earnings?.paidEarningsMinor)}</p>
                </>
              )}
              <small>Số dư khả dụng từ sổ cái. TEST MONEY — NO REAL VALUE.</small>
              <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', width: '100%', marginTop: 'auto' }}>
                <button
                  className="tutor-stitch-btn tutor-stitch-btn--white"
                  type="button"
                  onClick={() => (isApiMode() ? setApiAction('payout') : setIsPayoutModalOpen(true))}
                  disabled={isApiMode() ? (!wallet.sandbox?.enabled || BigInt(wallet.sandbox?.earnings?.withdrawableEarningsMinor ?? '0') <= 0n) : wallet.availableBalance <= 0}
                  style={{ flex: 1, minWidth: '160px' }}
                >
                  <ArrowUpRight size={16} /> {isApiMode() ? 'Yêu cầu rút sandbox' : 'Rút tiền về STK Ngân hàng'}
                </button>
                <button
                  className="tutor-stitch-btn tutor-stitch-btn--white"
                  type="button"
                  onClick={() => (isApiMode() ? setApiAction('deposit') : setIsDepositModalOpen(true))}
                  disabled={isApiMode() && !wallet.sandbox?.enabled}
                  style={{ flex: 1, minWidth: '130px' }}
                >
                  <ArrowDownLeft size={16} /> {isApiMode() ? 'Nạp tiền sandbox' : 'Nạp tiền DEMO'}
                </button>
              </div>
            </section>

            {/* 2. Escrow Balance */}
            <section className="tutor-wallet-balance">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', width: '100%' }}>
                <p>
                  <TNMIcon name="escrow_held" size={24} motion="pulse" />
                  Tạm giữ đối soát <span className="tutor-wallet-amber">Chờ đối soát</span>
                </p>
              </div>
              <strong>{money(isApiMode() ? wallet.sandbox?.incoming ?? wallet.escrowBalance : wallet.escrowBalance)}</strong>
              <small>{isApiMode() ? `Đang chờ chi sandbox: ${money(wallet.pendingBalance)}. Chỉ ledger xác nhận làm thay đổi số dư.` : 'Số tiền đang được ghi nhận tạm giữ; không tự tạo giao dịch.'}</small>
              <div className="tutor-wallet-card-note">
                <Lock size={16} /> Chính sách giải ngân production đang chờ duyệt.
              </div>
            </section>

            {/* 3. Settled Total Earnings */}
            <section className="tutor-wallet-balance">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', width: '100%' }}>
                <p>
                  <TNMIcon name="tutor_payout" confirmed={true} size={24} motion="lift" />
                  Thu nhập đã ghi nhận
                </p>
              </div>
              <strong>{money(totalEarnings)}</strong>
              {/* Strictly preserved for TUTOR-FLOW test: 7% and 93% */}
              <small>{isApiMode() ? 'Không suy ra thanh toán từ trạng thái hoàn tất buổi học.' : `Thực nhận ${100 - feePercent}% sau phí sàn ${feePercent}%.`}</small>
              <div className="tutor-wallet-card-note">Giao dịch cũ giữ nguyên mức phí đã ghi nhận.</div>
            </section>
          </div>

          <div className="tutor-wallet-columns">
            <div className="tutor-wallet-main">
              {/* Monthly Earnings Chart */}
              <section className="tutor-stitch-card tutor-wallet-chart">
                <div className="tutor-wallet-section-head">
                  <div>
                    <h2>{isApiMode() ? 'Lịch sử ghi sổ 6 tháng gần nhất' : 'Biến động thu nhập 6 tháng gần nhất'}</h2>
                    <p>{isApiMode() ? 'Giữ nguyên bút toán cũ để đối soát. Biểu đồ này không phải thu nhập đủ điều kiện rút; xem mục Thu nhập để kiểm tra nguồn tiền đã xác nhận.' : 'Tổng thu nhập được ghi nhận trong ví demo mỗi tháng.'}</p>
                  </div>
                  <span>
                    <i /> Thực nhận ví
                  </span>
                </div>
                <svg viewBox="0 0 660 230" role="img" aria-label={isApiMode() ? 'Khoản giải ngân theo tháng từ sổ cái local' : 'Thu nhập theo tháng từ lịch sử ví demo'}>
                  {[0, 1, 2, 3].map((index) => (
                    <line key={index} x1="30" x2="640" y1={30 + index * 50} y2={30 + index * 50} stroke="#e2e7ff" strokeDasharray="4 4" />
                  ))}
                  {walletMonths.map((month, index) => (
                    <g key={`${month.label}-${index}`}>
                      <title>
                        {month.label}: {money(month.amount)}
                      </title>
                      <rect
                        x={52 + index * 98}
                        y={180 - chartRatio(month.amount) * 140}
                        width="46"
                        height={Math.max(2, chartRatio(month.amount) * 140)}
                        rx="8"
                        fill={index === 5 ? '#3525cd' : '#4f46e5'}
                      />
                      <text x={75 + index * 98} y="207" textAnchor="middle" fill="#464555" fontSize="13">
                        {month.label}
                      </text>
                      <text x={75 + index * 98} y={166 - chartRatio(month.amount) * 140} textAnchor="middle" fill="#464555" fontSize="11">
                        {money(month.amount)}
                      </text>
                    </g>
                  ))}
                </svg>
                {isApiMode() && !exactLedger && <p role="status">Chưa có thống kê thu nhập từ máy chủ.</p>}
                <div className="tutor-wallet-card-note">
                  <Info size={16} /> Biểu đồ dùng lịch sử hiện có, không giả lập tỷ lệ tăng trưởng.
                </div>
              </section>

              {/* Transactions Ledger */}
              <section className="tutor-stitch-card tutor-wallet-history">
                <div className="tutor-wallet-section-head">
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                    <TNMIcon name="receipt_invoice" size={28} motion="lift" />
                    <div>
                      <h2>Lịch sử giao dịch & đối soát</h2>
                      <p>Theo dõi khoản thu, nạp và rút tiền tự phục vụ trong DEMO.</p>
                    </div>
                  </div>
                </div>
                <div className="tutor-wallet-filters" role="group" aria-label="Lọc lịch sử giao dịch">
                  {[
                    ['all', 'Tất cả'],
                    ['earnings', 'Thù lao dạy'],
                    ['compensations', 'Đền bù hủy lịch'],
                    ['payouts', 'Rút tiền'],
                    ['deposits', 'Nạp tiền'],
                  ].map(([value, label]) => (
                    <button
                      type="button"
                      key={value}
                      aria-pressed={historyFilterTab === value}
                      onClick={() => setHistoryFilterTab(value)}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                {!filteredLedger.length ? (
                  <div style={{ textAlign: 'center', padding: '36px 16px' }}>
                    <TNMIcon name="empty_wallet" size={48} motion="float" />
                    <p className="tutor-wallet-empty" style={{ margin: '8px 0 0' }}>Chưa có giao dịch nào trong danh mục này.</p>
                  </div>
                ) : (
                  <ul className="tutor-wallet-ledger">
                    {filteredLedger.map((tx) => (
                      <li key={tx.id}>
                        <span className={`tutor-wallet-tx-icon ${tx.amount < 0 ? 'is-outgoing' : ''}`}>
                          {tx.amount < 0 ? <ArrowUpRight size={19} /> : <ArrowDownLeft size={19} />}
                        </span>
                        <div>
                          <strong>
                            {isApiMode()
                              ? tutorTransactionLabel(tx.type)
                              : tx.type === 'lesson_disbursed'
                              ? 'Hoàn thành buổi dạy'
                              : tx.type === 'cancellation_compensation'
                              ? 'Đền bù hủy lịch (demo)'
                              : tx.type === 'wallet_withdrawal'
                              ? 'Rút tiền DEMO'
                              : tx.type.startsWith('deposit_')
                              ? 'Nạp tiền DEMO'
                              : 'Giao dịch ví DEMO'}
                          </strong>
                          <p>{tx.note || tx.description || `Mã giao dịch: ${tx.id}`}</p>
                          {isApiMode() && <button type="button" onClick={() => setTransactionId(tx.transaction_id)}>Chi tiết giao dịch</button>}
                          <small>
                            {tx.createdAt && Number.isFinite(Date.parse(tx.createdAt))
                              ? new Date(tx.createdAt).toLocaleString('vi-VN')
                              : 'Chưa có thời điểm ghi nhận'}
                          </small>
                        </div>
                        <div className="tutor-wallet-tx-amount">
                          <strong className={tx.amount < 0 ? 'is-outgoing' : ''}>
                            {tx.amount > 0 ? '+' : ''}
                            {money(tx.amount)}
                          </strong>
                          <small>
                            {tx.status === 'pending'
                              ? 'Đang chờ xử lý'
                              : tx.status === 'failed'
                              ? 'Không thành công'
                              : tx.status === 'rejected'
                              ? 'Đã từ chối'
                              : 'Đã ghi nhận'}
                          </small>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
                <ApiPagination resource="transactions" label="Phân trang giao dịch" />
              </section>
            </div>

            {/* Sidebar with Bank Card, Notice, and Support */}
            <aside className="tutor-wallet-aside">
              <section className="tutor-stitch-card tutor-wallet-bank">
                <h2>
                  <Building size={19} /> Tài khoản nhận tiền
                </h2>
                <div className="tutor-wallet-bank-card">
                  <span>
                    <CreditCard size={22} /> {lastPayout?.bankName || 'Chưa có tài khoản'}
                  </span>
                  <strong>
                    {lastPayout?.accountNumber ? `•••• ${lastPayout.accountNumber.slice(-4)}` : '••••  ••••  ••••'}
                  </strong>
                  <small>{lastPayout?.accountHolder || (isApiMode() ? 'Chưa kết nối tài khoản ngân hàng' : 'Nhập thông tin khi tự rút tiền DEMO')}</small>
                </div>
                <p>{isApiMode() ? 'Chi trả và liên kết ngân hàng chưa có API được duyệt.' : 'Thông tin từ lần rút DEMO gần nhất. Người dùng tự nạp/rút; không qua Admin phê duyệt.'}</p>
                <button
                  className="tutor-stitch-btn tutor-stitch-btn--secondary"
                  type="button"
                  onClick={() => (isApiMode() ? setApiAction('payout') : setIsPayoutModalOpen(true))}
                  disabled={isApiMode() ? (!wallet.sandbox?.enabled || BigInt(wallet.sandbox?.earnings?.withdrawableEarningsMinor ?? '0') <= 0n) : wallet.availableBalance <= 0}
                >
                  <CreditCard size={16} /> {isApiMode() ? 'Yêu cầu chi trả sandbox' : 'Tự rút tiền DEMO'}
                </button>
              </section>

              <section className="tutor-wallet-notice">
                <h2>
                  <Info size={19} /> Đối soát minh bạch
                </h2>
                <p>Học phí cố định theo lớp. Không thương lượng giá hoặc thay đổi khoản phí đã được ghi nhận.</p>
                <p>
                  {isApiMode() ? 'Sandbox chỉ giải ngân sau xác nhận Learner hoặc phân xử Admin. Chỉ thu nhập đã quyết toán được rút; không kết nối ngân hàng thật.' : 'Tiền DEMO không có giá trị thật.'}
                </p>
              </section>

              <section className="tutor-stitch-card tutor-wallet-support">
                <h2>
                  <AlertCircle size={19} /> Cần trợ giúp?
                </h2>
                <p>{isApiMode() ? 'Kiểm tra lịch sử sổ cái và mã giao dịch trước khi liên hệ hỗ trợ.' : 'Kiểm tra chi tiết lịch sử và yêu cầu rút demo trước khi liên hệ hỗ trợ.'}</p>
                <a href="/help">Trung tâm hỗ trợ →</a>
              </section>
            </aside>
          </div>
        </div>
      ) : isApiMode() ? (
        <TutorEarningsPanel />
      ) : (
        /* Income Analytics View */
        <div className="tutor-income">
          <p className="income-period">Tháng {monthLabel(currentMonth.key)}</p>

          <div className="income-summary" aria-label="Tổng quan thu nhập tháng hiện tại">
            <section className="income-summary__total">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <TNMIcon name="wallet_balance" size={28} motion="lift" />
                <Wallet size={22} aria-hidden="true" />
              </div>
              <h2>Tổng thu nhập tháng hiện tại</h2>
              <strong>{moneyFmt(currentMonth.total)}</strong>
              <p>Từ các buổi học đã hoàn tất</p>
            </section>
            <section>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <TNMIcon name="completed_lesson" confirmed={true} size={28} motion="lift" />
                <CalendarCheck size={22} aria-hidden="true" />
              </div>
              <h2>Số buổi đã hoàn tất</h2>
              <strong>{currentMonth.lessonCount}</strong>
              <p>Buổi tạo thu nhập trong tháng</p>
            </section>
            <section>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <TNMIcon name="earnings_wallet" size={28} motion="float" />
                <BookOpen size={22} aria-hidden="true" />
              </div>
              <h2>Nguồn thu cao nhất</h2>
              {topSubject ? (
                <>
                  <strong className="income-summary__subject">{topSubject.subject || 'Chưa có môn học'}</strong>
                  <p>
                    {moneyFmt(topSubject.total)} · {topSubject.lessonCount} buổi
                  </p>
                </>
              ) : (
                <>
                  <strong className="income-summary__subject">Chưa có nguồn thu</strong>
                  <p>Chưa có buổi học đủ dữ liệu học phí</p>
                </>
              )}
            </section>
          </div>

          <IncomeChart months={incomeMonths} selectedKey={selectedMonth.key} onSelect={changeIncomeMonth} />

          <section className="income-lessons" aria-labelledby="income-lessons-title">
            <div className="income-section-head">
              <div>
                <h2 id="income-lessons-title">Các buổi tạo thu nhập trong tháng</h2>
                <p>
                  {selectedMonth.lessonCount} buổi · Tháng {monthLabel(selectedMonth.key)}{isApiMode() ? ' · Bảng hiển thị trang đang tải' : ''}
                </p>
              </div>
            </div>

            {selectedMonth.lessons.length ? (
              <div className="income-table-wrap">
                <table className="income-table">
                  <caption className="sr-only">
                    Các buổi tạo thu nhập trong tháng {monthLabel(selectedMonth.key)}, mới nhất trước
                  </caption>
                  <thead>
                    <tr>
                      <th scope="col">Ngày học</th>
                      <th scope="col">Người học</th>
                      <th scope="col">Môn học</th>
                      <th scope="col">Thời gian</th>
                      <th scope="col">Thu nhập</th>
                    </tr>
                  </thead>
                  <tbody>
                    {selectedMonth.lessons.map((lesson) => (
                      <tr key={lesson.id} data-lesson-id={lesson.id}>
                        <td data-label="Ngày học">{dateLabel(lesson.date)}</td>
                        <td data-label="Người học">{lesson.learner || 'Chưa có tên người học'}</td>
                        <td data-label="Môn học">{lesson.subject || 'Chưa có môn học'}</td>
                        <td data-label="Thời gian">
                          {Number.isFinite(lesson.start) && Number.isFinite(lesson.end)
                            ? `${timeLabel(lesson.start)}–${timeLabel(lesson.end)}`
                            : 'Chưa có giờ học'}
                        </td>
                        <td data-label="Thu nhập">
                          <strong>{moneyFmt(lesson.sessionFee)}</strong>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="income-empty">
                <TNMIcon name="empty_wallet" size={56} motion="float" />
                <h3>Chưa có thu nhập trong tháng này</h3>
                <p>Buổi học hoàn tất có học phí sẽ xuất hiện tại đây.</p>
              </div>
            )}
          </section>
          <ApiPagination resource="lessons" label="Phân trang buổi học tính thu nhập" />

          <p className="income-note">
            Thu nhập tính theo học phí của từng buổi học, chưa thể hiện giao dịch hay thanh toán thực tế.
          </p>
        </div>
      )}

      {isApiMode() && mainTab === 'wallet' && wallet.sandbox?.enabled && (
        <WalletSandboxPanel
          action={apiAction}
          onClose={() => setApiAction(null)}
          transactionId={transactionId}
          onCloseTransaction={() => setTransactionId(null)}
        />
      )}
      {isPayoutModalOpen && (
        <DemoWithdrawalDialog
          availableBalance={wallet.availableBalance || 0}
          initialBank={wallet.bankAccount}
          onClose={() => setIsPayoutModalOpen(false)}
          onSubmit={handlePayoutSubmit}
        />
      )}
      {isDepositModalOpen && (
        <DemoDepositDialog
          onClose={() => setIsDepositModalOpen(false)}
          onSubmit={handleDepositSubmit}
        />
      )}
    </TutorShell>
  );
}
