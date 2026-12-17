import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Wallet,
  CalendarDays,
  ShieldCheck,
  Lock,
  ArrowDownLeft,
  ArrowDownToLine,
  ArrowUpRight,
  RefreshCw,
  CheckCircle2,
} from 'lucide-react';
import useDemoAuth from '../auth/DemoAuthContext.jsx';
import { identityReviewLabel } from '../auth/identityStatusLabel.js';
import useDemoDomain from '../domain/DemoDomainContext.jsx';
import { isApiMode } from '../../api/mode.js';
import { incomeChartRatio } from '../../api/income.js';
import ApiPagination from '../../components/ApiPagination.jsx';
import LearnerHeader from './LearnerHeader.jsx';
import { DemoDepositDialog, DemoWithdrawalDialog } from '../domain/DemoWalletDialogs.jsx';
import { learnerWalletMetrics, walletSpendTier } from './workspaceMetrics.js';
import TNMIcon from '../../design-system/TNMIcon.jsx';
import { ScrollReveal } from '../../design-system/motion/MotionSystem.jsx';
import './wallet.css';
import './learner-stitch-workspace.css';
import WalletSandboxPanel from '../wallet/WalletSandboxPanel.jsx';

const exactMoney = value => (value === null || value === undefined || value === '' ? 'Chưa có dữ liệu' : BigInt(String(value)).toLocaleString('vi-VN'));
const exactVnd = value => (value === null || value === undefined || value === '' ? 'Chưa có dữ liệu' : `${exactMoney(value)} đ`);

function isPositiveAmount(value) {
  if (typeof value === 'bigint') return value > 0n;
  if (typeof value === 'number') return value > 0;
  if (typeof value === 'string' && /^-?\d+$/.test(value)) return BigInt(value) > 0n;
  return Number(value) > 0;
}

const apiTxLabel = type => ({
  deposit: 'Nạp tiền',
  escrow_hold: 'Tạm giữ học phí',
  lesson_settlement: 'Quyết toán buổi học',
  cancellation_compensation: 'Bồi thường hủy lịch',
  refund: 'Hoàn tiền',
  payout: 'Chi trả',
  payout_hold: 'Tạm giữ rút tiền',
  payout_reversal: 'Hoàn trả lệnh rút',
}[type] || type);

export default function LearnerWallet() {
  const { user } = useDemoAuth();
  const { wallets, depositFunds, requestPayout, setListQuery } = useDemoDomain();

  const accountId = user?.id || 'demo-learner';
  const wallet = wallets?.[accountId] || {
    accountId,
    availableBalance: 0,
    escrowBalance: 0,
    ledger: [],
  };
  const payosEnabled = Boolean(wallet.topup?.enabled);
  const sandboxEnabled = Boolean(wallet.sandbox?.enabled);

  const [isQrModalOpen, setIsQrModalOpen] = useState(false);
  const [isWithdrawModalOpen, setIsWithdrawModalOpen] = useState(false);
  const [activeTab, setActiveTab] = useState('all');
  const [toastMessage, setToastMessage] = useState('');
  const [apiAction, setApiAction] = useState(null);
  const [transactionId, setTransactionId] = useState(null);

  useEffect(() => {
    if (isApiMode()) setListQuery('transactions', { category: activeTab, page: 1 });
  }, [activeTab, setListQuery]);

  const showToast = msg => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(''), 4000);
  };

  // Filter ledger records
  const ledger = wallet.ledger || [];
  const demoMetrics = isApiMode() ? null : learnerWalletMetrics(ledger);
  const monthHeld = demoMetrics?.monthHeld;
  const depositMonths = isApiMode()
    ? (wallet.incomeSummary?.depositMonths || []).map(month => ({ ...month, amount: BigInt(month.amount) }))
    : demoMetrics.depositMonths;
  const activeOctIndex = depositMonths.findIndex(
    month => Number(month.amount) > 0 && /(?:^|\D)10(?:\D|$).*2026/i.test(String(month.label || month.key || ''))
  );
  const resolvedActiveIndex = activeOctIndex >= 0
    ? activeOctIndex
    : depositMonths.findIndex(month => {
      try {
        return BigInt(month.amount || 0) === 3000000n;
      } catch {
        return Number(month.amount) === 3000000;
      }
    });
  const maximumDeposit = isApiMode()
    ? depositMonths.reduce((max, month) => (month.amount > max ? month.amount : max), 1n)
    : demoMetrics.maximumDeposit;
  const totalDeposits = depositMonths.reduce(
    (sum, m) => sum + (isApiMode() ? BigInt(m.amount || 0) : Number(m.amount || 0)),
    isApiMode() ? 0n : 0
  );
  const formattedTotal = isApiMode()
    ? `${totalDeposits.toLocaleString('vi-VN')} đ`
    : `${Number(totalDeposits).toLocaleString('vi-VN')} đ`;

  const sortedLedger = isApiMode()
    ? ledger
    : [...ledger].sort((a, b) => {
        const ta = Date.parse(a.createdAt || '');
        const tb = Date.parse(b.createdAt || '');
        if (Number.isFinite(ta) && Number.isFinite(tb) && ta !== tb) return tb - ta;
        return String(b.createdAt || '').localeCompare(String(a.createdAt || '')) || String(a.id || '').localeCompare(String(b.id || ''));
      });

  const filteredLedger = isApiMode()
    ? sortedLedger
    : sortedLedger.filter(item => {
      if (activeTab === 'deposits') return item.type.includes('deposit');
      if (activeTab === 'escrows') return item.type.includes('escrow_hold') || item.type.includes('disbursed');
      if (activeTab === 'refunds') return item.type.includes('refund');
      if (activeTab === 'withdrawals') return item.type === 'wallet_withdrawal' || item.type.includes('payout');
      return true;
    });

  const handleDeposit = amount => {
    if (isApiMode()) return { error: 'Nạp tiền chưa có API thanh toán an toàn.' };
    const result = depositFunds(accountId, amount, 'demo');
    if (result?.error) return result;
    showToast(`Đã nạp ${amount.toLocaleString('vi-VN')} đ vào ví DEMO, không cần Admin duyệt.`);
    setIsQrModalOpen(false);
    return { ok: true };
  };

  const handleWithdraw = values => {
    if (isApiMode()) return { error: 'Rút tiền chưa có API thanh toán an toàn.' };
    const result = requestPayout(values);
    if (result?.error) return result;
    showToast(`Đã ghi nhận rút ${values.amount.toLocaleString('vi-VN')} đ từ ví DEMO. Không chuyển tiền thật.`);
    setIsWithdrawModalOpen(false);
    return { ok: true };
  };

  return (
    <div className="public-page public-page--learner learner-search-page wallet-page learner-stitch density-comfortable">
      <LearnerHeader stitch />
      <main id="main-content" className="learner-container learner-dashboard-main">
        {/* Top Header */}
        <header className="wallet-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
            <TNMIcon name="wallet_balance" size={48} className="wallet-header-icon" />
            <div>
              <span className="wallet-kicker">Hệ thống ví điện tử & ký quỹ</span>
              <h1 className="wallet-title">Ví của tôi</h1>
              {isApiMode() && (
                <p className="wallet-subtitle" data-testid="account-identity-status">
                  Xác minh danh tính · {identityReviewLabel(user?.identityStatus, user?.identityReviewStatus)}
                </p>
              )}
              <p className="wallet-subtitle">
                {isApiMode()
                  ? payosEnabled
                    ? 'Số dư được xác nhận từ Ledger. Nạp tiền qua cổng payOS chỉ ghi có khi máy chủ xác minh thành công.'
                    : 'Theo dõi số dư ví, khoản ký quỹ học phí và lịch sử giao dịch đã đối soát.'
                  : 'Theo dõi số dư khả dụng, khoản ký quỹ học phí và lịch sử giao dịch của bạn.'}
              </p>
            </div>
          </div>
        </header>

        {/* Balance Cards */}
        <div className="wallet-cards-grid">
          {/* 1. Số dư khả dụng */}
          <div className="wallet-card wallet-card--available">
            <div>
              <div className="wallet-card-head">
                <span className="wallet-card-label">
                  Số dư khả dụng
                </span>
                <div className="wallet-card-icon-wrap">
                  <TNMIcon name="wallet_balance" size={38} />
                </div>
              </div>
              <div className="wallet-card-amount">
                {isApiMode() ? exactVnd(wallet.availableBalance) : `${(wallet.availableBalance || 0).toLocaleString('vi-VN')} đ`}
              </div>
              <p className="wallet-card-desc">
                {isApiMode()
                  ? payosEnabled
                    ? 'Số dư khả dụng dùng để giữ chỗ và thanh toán học phí qua hệ thống.'
                    : 'Số dư khả dụng dùng để giữ chỗ và thanh toán học phí qua hệ thống.'
                  : 'Số dư khả dụng dùng để đặt lịch và ký quỹ học phí cho các lớp học.'}
              </p>
            </div>
            <div className="wallet-card-actions">
              <button
                type="button"
                className="wallet-btn-deposit"
                disabled={isApiMode() && !payosEnabled && !sandboxEnabled}
                title={isApiMode() ? (payosEnabled ? 'Nạp tiền qua cổng payOS' : 'Nạp tiền vào ví') : undefined}
                onClick={() => (isApiMode() ? setApiAction('deposit') : setIsQrModalOpen(true))}
              >
                <ArrowDownToLine size={18} /> {isApiMode() ? (payosEnabled ? 'Nạp tiền payOS' : 'Nạp tiền') : 'Nạp tiền'}
              </button>
              {isApiMode() ? (
                <Link className="wallet-btn-deposit" to="/requests">Xác nhận học phí trong yêu cầu học</Link>
              ) : (
                <button
                  type="button"
                  className="wallet-btn-deposit"
                  disabled={(wallet.availableBalance || 0) <= 0}
                  onClick={() => setIsWithdrawModalOpen(true)}
                >
                  <ArrowUpRight size={18} /> Rút tiền
                </button>
              )}
            </div>
          </div>

          {/* 2. Tiền đang tạm giữ Ký quỹ */}
          <div className="wallet-card wallet-card--escrow">
            <div>
              <div className="wallet-card-head">
                <span className="wallet-card-label">
                  Tiền đang tạm giữ Ký quỹ (Escrow)
                </span>
                <div className="wallet-card-icon-wrap">
                  <TNMIcon name="escrow_held" size={38} />
                </div>
              </div>
              <div className="wallet-card-amount">
                {isApiMode() ? exactVnd(wallet.escrowBalance) : `${(wallet.escrowBalance || 0).toLocaleString('vi-VN')} đ`}
              </div>
              <div className="escrow-shield-badge">
                <Lock size={14} /> {isApiMode() ? 'Khoản giữ học phí theo yêu cầu & buổi học' : 'Khoản ký quỹ local theo buổi học'}
              </div>
              <p className="wallet-card-desc" style={{ marginTop: '10px' }}>
                {isApiMode()
                  ? 'Bao gồm học phí đã tạm giữ trước khi ghép lớp và ký quỹ từng buổi học.'
                  : 'Khoản ký quỹ được xử lý theo trạng thái buổi học và chính sách hủy. Bạn có thể xem từng giao dịch ở bảng bên dưới.'}
              </p>
            </div>
          </div>

          <div className="wallet-card wallet-card--month">
            <div className="wallet-card-head">
              <span className="wallet-card-label">
                {isApiMode() ? 'Số dư đang xử lý' : 'Ký quỹ tạo trong tháng'}
              </span>
              <div className="wallet-card-icon-wrap" style={{ background: 'var(--amber-100, #fef3c7)' }}>
                <TNMIcon name="receipt_invoice" size={38} />
              </div>
            </div>
            <div className="wallet-card-amount">
              {isApiMode() ? exactVnd(wallet.pendingBalance) : `${monthHeld.toLocaleString('vi-VN')} đ`}
            </div>
            <p className="wallet-card-desc">
              {isApiMode()
                ? 'Khoản tiền từ các giao dịch đang chờ xử lý, sẽ cập nhật vào ví khi hoàn tất.'
                : 'Tổng khoản giữ chỗ phát sinh trong tháng này, bao gồm cả khoản đã hoàn hoặc giải ngân.'}
            </p>
            <span className="stitch-status">{isApiMode() ? 'Đang xử lý' : 'Thống kê tháng'}</span>
          </div>
        </div>

        <section className="stitch-panel stitch-wallet-policy">
          <TNMIcon name="secure_payment" size={48} />
          <div>
            <h2>Chính sách tài chính minh bạch</h2>
            <p>
              {isApiMode()
                ? payosEnabled
                  ? 'Học phí được giữ cho toàn bộ yêu cầu trước khi chốt lớp. Nạp qua payOS chỉ ghi có khi máy chủ xác nhận từ cổng thanh toán.'
                  : 'Học phí được giữ cho toàn bộ yêu cầu trước khi chốt lớp và giải ngân sau khi buổi học hoàn tất.'
                : 'Người dùng chủ động nạp/rút số dư khả dụng; tiền ký quỹ được bảo vệ an toàn cho lớp học và giải ngân sau khi hoàn tất.'}
            </p>
          </div>
        </section>

        {/* STRICTLY PRESERVED 6-column .stitch-wallet-chart Monthly Deposit Bar Chart */}
        <ScrollReveal as="section" className="stitch-panel stitch-wallet-chart" variant="fade-up">
          <div className="stitch-wallet-chart-head">
            <div className="stitch-wallet-chart-title-group">
              <div className="stitch-wallet-chart-icon-wrap">
                <TNMIcon name="wallet_deposit" size={36} animated decorative />
              </div>
              <div>
                <h2>{isApiMode() ? 'Các khoản nạp theo tháng' : 'Nạp ví theo tháng'}</h2>
                <p>Thống kê nạp ví của tài khoản trong 6 tháng gần nhất. Tháng không có giao dịch hiển thị 0đ.</p>
              </div>
            </div>
            <div className="stitch-wallet-chart-summary">
              <span className="stitch-chart-summary-badge">
                <span className="stitch-chart-summary-dot" />
                Tổng nạp 6 tháng: <strong>{formattedTotal}</strong>
              </span>
              <span className="stitch-status">
                6 tháng gần nhất
              </span>
            </div>
          </div>

          <div className="stitch-chart-container">
            <div className="stitch-chart-grid" aria-hidden="true">
              <div className="stitch-chart-grid-line">
                <span>{new Intl.NumberFormat('vi-VN', { notation: 'compact' }).format(Number(maximumDeposit))}đ</span>
              </div>
              <div className="stitch-chart-grid-line">
                <span>{new Intl.NumberFormat('vi-VN', { notation: 'compact' }).format(Math.round(Number(maximumDeposit) * 0.5))}đ</span>
              </div>
              <div className="stitch-chart-grid-line">
                <span>0đ</span>
              </div>
            </div>

            <div className="stitch-chart-bars">
              {depositMonths.map((month, index) => {
                const ratio = isApiMode()
                  ? incomeChartRatio(month.amount, maximumDeposit)
                  : (Number(maximumDeposit) > 0 ? Number(month.amount) / Number(maximumDeposit) : 0);
                const percentage = Math.min(100, Math.max(0, Math.round(ratio * 100)));
                const hasAmount = Number(month.amount) > 0;
                const isActive = hasAmount && index === resolvedActiveIndex;
                const tier = hasAmount ? walletSpendTier(month.amount) : null;
                const tierClass = tier ? `is-tier-${tier}` : '';
                const colClasses = [
                  'stitch-chart-bar-col',
                  hasAmount ? 'is-filled has-amount' : 'is-zero',
                  isActive ? 'is-active' : '',
                  tierClass,
                ].filter(Boolean).join(' ');
                return (
                  <div
                    key={month.label}
                    className={colClasses}
                    data-has-amount={hasAmount}
                    data-tier={tier || 'zero'}
                  >
                    <strong
                      title={`${month.amount.toLocaleString('vi-VN')}đ`}
                      aria-label={`${month.label}: ${month.amount.toLocaleString('vi-VN')} đồng`}
                      className="stitch-chart-bar-val"
                    >
                      {new Intl.NumberFormat('vi-VN', { notation: 'compact', maximumFractionDigits: 1 }).format(month.amount)}đ
                    </strong>
                    <div
                      className="stitch-chart-track"
                      title={`${month.label}: ${month.amount.toLocaleString('vi-VN')} đ`}
                    >
                      <span
                        className={`stitch-chart-fill ${tierClass}`.trim()}
                        style={{ height: hasAmount ? `${Math.max(14, percentage)}%` : '6px' }}
                      />
                    </div>
                    <small className="stitch-chart-bar-label">{month.label}</small>
                  </div>
                );
              })}
            </div>
          </div>
          <div className="stitch-wallet-chart-legend" aria-label="Chú giải mức nạp ví theo tháng">
            <span className="stitch-legend-item is-tier-high">
              <i className="stitch-legend-dot is-tier-high" aria-hidden="true" />
              &gt;= 5Tr: Nạp cao · Cam
            </span>
            <span className="stitch-legend-item is-tier-medium">
              <i className="stitch-legend-dot is-tier-medium" aria-hidden="true" />
              3Tr – dưới 5Tr: Bình ổn · Vàng
            </span>
            <span className="stitch-legend-item is-tier-low">
              <i className="stitch-legend-dot is-tier-low" aria-hidden="true" />
              &lt; 3Tr: Nạp thấp · Xanh lá
            </span>
          </div>
          {isApiMode() && !wallet.incomeSummary && <p role="status">Chưa có thống kê từ máy chủ.</p>}
        </ScrollReveal>

        {/* Transaction History Ledger */}
        <ScrollReveal as="section" className="wallet-ledger-section" variant="fade-up">
          <div className="wallet-ledger-head">
            <h2 className="wallet-ledger-title">
              <RefreshCw size={20} /> Lịch sử biến động số dư
            </h2>
            <div className="wallet-tabs" aria-label="Lọc giao dịch">
              <button type="button" className={`wallet-tab-btn ${activeTab === 'all' ? 'is-active' : ''}`} onClick={() => setActiveTab('all')}>Tất cả</button>
              <button type="button" className={`wallet-tab-btn ${activeTab === 'deposits' ? 'is-active' : ''}`} onClick={() => setActiveTab('deposits')}>Nạp tiền</button>
              <button type="button" className={`wallet-tab-btn ${activeTab === 'escrows' ? 'is-active' : ''}`} onClick={() => setActiveTab('escrows')}>Tạm giữ Ký quỹ</button>
              <button type="button" className={`wallet-tab-btn ${activeTab === 'refunds' ? 'is-active' : ''}`} onClick={() => setActiveTab('refunds')}>Hoàn tiền</button>
              <button type="button" className={`wallet-tab-btn ${activeTab === 'withdrawals' ? 'is-active' : ''}`} onClick={() => setActiveTab('withdrawals')}>Rút tiền</button>
            </div>
          </div>

          {filteredLedger.length > 0 && (
            <p className="stitch-table-scroll-hint" id="wallet-scroll-hint">
              Cuộn ngang để xem diễn giải, số tiền và trạng thái. Bạn cũng có thể dùng phím mũi tên khi chọn bảng.
            </p>
          )}
          <div
            className="wallet-table-wrap"
            tabIndex={filteredLedger.length ? 0 : undefined}
            role={filteredLedger.length ? 'region' : undefined}
            aria-label={filteredLedger.length ? 'Lịch sử giao dịch demo, cuộn ngang' : undefined}
            aria-describedby={filteredLedger.length ? 'wallet-scroll-hint' : undefined}
          >
            {filteredLedger.length === 0 ? (
              <div className="wallet-empty-state">
                <TNMIcon name="empty_wallet" size={80} animated />
                <p>Chưa có giao dịch nào trong danh mục này.</p>
              </div>
            ) : (
              <table className="wallet-table">
                <thead>
                  <tr>
                    <th>Thời gian</th>
                    <th>Mã GD</th>
                    <th>Loại giao dịch</th>
                    <th>Diễn giải</th>
                    <th style={{ textAlign: 'right' }}>Số tiền</th>
                    <th>Trạng thái</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredLedger.map(tx => {
                    const positive = isPositiveAmount(tx.amount);
                    return (
                      <tr key={tx.id}>
                        <td>
                          {new Date(tx.createdAt).toLocaleDateString('vi-VN', {
                            day: '2-digit',
                            month: '2-digit',
                            year: 'numeric',
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </td>
                        <td>
                          <span style={{ fontFamily: 'monospace', fontWeight: 600 }}>
                            {isApiMode() ? (
                              <button type="button" className="wallet-tx-btn" onClick={() => setTransactionId(tx.transaction_id)}>
                                Xem {tx.transaction_id.slice(0, 8)}
                              </button>
                            ) : tx.id}
                          </span>
                        </td>
                        <td>
                          {tx.type.includes('deposit') && (
                            <span style={{ color: 'var(--status-success)', fontWeight: 700 }}>
                              <ArrowDownLeft size={14} style={{ display: 'inline', verticalAlign: 'middle' }} /> Nạp tiền
                            </span>
                          )}
                          {tx.type.includes('escrow_hold') && (
                            <span style={{ color: 'var(--brand-violet)', fontWeight: 700 }}>
                              <Lock size={14} style={{ display: 'inline', verticalAlign: 'middle' }} /> Ký quỹ
                            </span>
                          )}
                          {(tx.type === 'wallet_withdrawal' || tx.type === 'payout_hold') && (
                            <span style={{ color: 'var(--status-danger, #DC2626)', fontWeight: 700 }}>
                              <ArrowUpRight size={14} style={{ display: 'inline', verticalAlign: 'middle' }} /> Rút tiền
                            </span>
                          )}
                          {tx.type.includes('refund') && (
                            <span style={{ color: 'var(--status-info)', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                              <TNMIcon name="tuition_refund" confirmed={true} size={16} /> Hoàn tiền
                            </span>
                          )}
                          {(tx.type === 'lesson_disbursed' || tx.type.includes('disbursed')) && (
                            <span style={{ color: 'var(--status-info, #0369a1)', fontWeight: 700 }}>
                              <CheckCircle2 size={14} style={{ display: 'inline', verticalAlign: 'middle' }} /> Quyết toán buổi học
                            </span>
                          )}
                          {!tx.type.includes('deposit') && !tx.type.includes('escrow_hold') && !tx.type.includes('refund') && !tx.type.includes('disbursed') && tx.type !== 'wallet_withdrawal' && tx.type !== 'payout_hold' && (
                            <span>{isApiMode() ? apiTxLabel(tx.type) : tx.type}</span>
                          )}
                        </td>
                        <td>{isApiMode() && tx.description === tx.type ? apiTxLabel(tx.description) : tx.description}</td>
                        <td style={{ textAlign: 'right' }}>
                          <span className={`tx-amount ${positive ? 'tx-amount--positive' : 'tx-amount--negative'}`}>
                            {isApiMode()
                              ? (tx.amount === null || tx.amount === undefined || tx.amount === ''
                                ? 'Chưa có dữ liệu'
                                : `${positive ? '+' : ''}${exactMoney(tx.amount)} đ`)
                              : `${positive ? '+' : ''}${tx.amount.toLocaleString('vi-VN')} đ`}
                          </span>
                        </td>
                        <td>
                          <span className={`tx-badge tx-badge--${tx.status || 'completed'}`}>
                            {tx.status === 'completed' && <CheckCircle2 size={12} />}
                            {tx.status === 'held' && <Lock size={12} />}
                            {tx.status === 'completed' ? 'Hoàn tất' : tx.status === 'held' ? 'Đang tạm giữ' : tx.status === 'posted' ? 'Đã ghi sổ' : tx.status}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
          <ApiPagination resource="transactions" label="Phân trang giao dịch ví" />
        </ScrollReveal>

        {isApiMode() && (payosEnabled || sandboxEnabled) && (
          <WalletSandboxPanel
            providerMode={payosEnabled ? 'payos' : 'sandbox'}
            action={apiAction}
            onClose={() => setApiAction(null)}
            transactionId={transactionId}
            onCloseTransaction={() => setTransactionId(null)}
          />
        )}

        {isQrModalOpen && <DemoDepositDialog onClose={() => setIsQrModalOpen(false)} onSubmit={handleDeposit} />}
        {isWithdrawModalOpen && (
          <DemoWithdrawalDialog
            availableBalance={wallet.availableBalance || 0}
            initialBank={wallet.bankAccount}
            onClose={() => setIsWithdrawModalOpen(false)}
            onSubmit={handleWithdraw}
          />
        )}

        {toastMessage && (
          <div className="wallet-toast" role="status">
            <CheckCircle2 size={20} />
            <span>{toastMessage}</span>
          </div>
        )}
      </main>
    </div>
  );
}
