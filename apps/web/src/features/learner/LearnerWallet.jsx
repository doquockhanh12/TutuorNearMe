import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Wallet,
  CalendarDays,
  ShieldCheck,
  Lock,
  QrCode,
  ArrowDownLeft,
  ArrowUpRight,
  RefreshCw,
  CheckCircle2,
  X,
  Sparkles,
  Info,
} from 'lucide-react';
import useDemoAuth from '../auth/DemoAuthContext.jsx';
import useDemoDomain from '../domain/DemoDomainContext.jsx';
import { isApiMode } from '../../api/mode.js';
import { incomeChartRatio } from '../../api/income.js';
import ApiPagination from '../../components/ApiPagination.jsx';
import LearnerHeader from './LearnerHeader.jsx';
import { DemoDepositDialog, DemoWithdrawalDialog } from '../domain/DemoWalletDialogs.jsx';
import { learnerWalletMetrics } from './workspaceMetrics.js';
import TNMIcon from '../../design-system/TNMIcon.jsx';
import './wallet.css';
import './learner-stitch-workspace.css';
import WalletSandboxPanel from '../wallet/WalletSandboxPanel.jsx';

const exactMoney = value => value === null || value === undefined ? 'Chưa được API hỗ trợ' : BigInt(String(value)).toLocaleString('vi-VN');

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

  const [isQrModalOpen, setIsQrModalOpen] = useState(false);
  const [isWithdrawModalOpen, setIsWithdrawModalOpen] = useState(false);
  const [activeTab, setActiveTab] = useState('all');
  const [toastMessage, setToastMessage] = useState('');
  const [apiAction,setApiAction]=useState(null),[transactionId,setTransactionId]=useState(null);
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
  const depositMonths = isApiMode() ? (wallet.incomeSummary?.depositMonths || []).map(month => ({ ...month, amount: BigInt(month.amount) })) : demoMetrics.depositMonths;
  const maximumDeposit = isApiMode() ? depositMonths.reduce((max, month) => month.amount > max ? month.amount : max, 1n) : demoMetrics.maximumDeposit;
  const filteredLedger = isApiMode() ? ledger : ledger.filter((item) => {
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
            <TNMIcon name="wallet_balance" size={56} animated className="wallet-header-icon" />
            <div>
              <span className="wallet-kicker">HỆ THỐNG VÍ ĐIỆN TỬ & KÝ QUỸ</span>
              <h1 className="wallet-title">Ví của tôi</h1>
              <p className="wallet-subtitle">
                {isApiMode() ? 'Số dư được xác nhận từ Ledger. Sandbox chỉ dùng TEST MONEY — NO REAL VALUE, không chuyển tiền ngân hàng.' : 'Theo dõi số dư và khoản ký quỹ trong bản demo. Không có giao dịch ngân hàng hoặc tiền thật.'}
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
                  <Wallet size={18} /> Số dư khả dụng
                </span>
                <div className="wallet-card-icon-wrap">
                  <TNMIcon name="wallet_balance" size={38} />
                </div>
              </div>
              <div className="wallet-card-amount">
                {isApiMode() ? exactMoney(wallet.availableBalance) : (wallet.availableBalance || 0).toLocaleString('vi-VN')} đ
              </div>
              <p className="wallet-card-desc">
                {isApiMode() ? 'Số dư authoritative từ các bút toán posted; tiền thử nghiệm không có giá trị thật.' : 'Số dư local dùng mô phỏng đặt lịch và ký quỹ. Chưa kết nối dịch vụ thanh toán.'}
              </p>
            </div>
            <div className="wallet-card-actions">
              <button
                type="button"
                className="wallet-btn-deposit"
                disabled={isApiMode()&&!wallet.sandbox?.enabled}
                title={isApiMode() ? 'Nạp tiền thử nghiệm trên Staging' : undefined}
                onClick={() => isApiMode()?setApiAction('deposit'):setIsQrModalOpen(true)}
              >
                <TNMIcon name="wallet_deposit" size={18} /> {isApiMode()?'Nạp tiền sandbox':'Nạp tiền demo'}
              </button>
              {isApiMode() ? <Link className="wallet-btn-deposit" to="/requests">Xác nhận học phí trong yêu cầu học</Link> : <button type="button" className="wallet-btn-deposit" disabled={(wallet.availableBalance || 0) <= 0} onClick={() => setIsWithdrawModalOpen(true)}><ArrowUpRight size={18}/> Rút tiền demo</button>}
            </div>
          </div>

          {/* 2. Tiền đang tạm giữ Ký quỹ */}
          <div className="wallet-card wallet-card--escrow">
            <div>
              <div className="wallet-card-head">
                <span className="wallet-card-label">
                  <ShieldCheck size={18} /> Tiền đang tạm giữ Ký quỹ (Escrow)
                </span>
                <div className="wallet-card-icon-wrap">
                  <TNMIcon name="escrow_held" size={38} />
                </div>
              </div>
              <div className="wallet-card-amount">
                {isApiMode() ? `${exactMoney(wallet.escrowBalance)} đ` : `${(wallet.escrowBalance || 0).toLocaleString('vi-VN')} đ`}
              </div>
              <div className="escrow-shield-badge">
                <Lock size={14} /> {isApiMode()?'Khoản giữ sandbox theo buổi học':'Khoản ký quỹ local theo buổi học'}
              </div>
              <p className="wallet-card-desc" style={{ marginTop: '10px' }}>
                Khoản ký quỹ demo được xử lý theo trạng thái buổi học và chính sách hủy. Bạn có thể xem từng giao dịch ở bảng bên dưới.
              </p>
            </div>
          </div>
          <div className="wallet-card wallet-card--month"><div className="wallet-card-head"><span className="wallet-card-label"><CalendarDays size={18} /> Ký quỹ tạo trong tháng</span><div className="wallet-card-icon-wrap" style={{ background: '#fef3c7' }}><TNMIcon name="receipt_invoice" size={36} /></div></div><div className="wallet-card-amount">{isApiMode() ? 'Chưa được API hỗ trợ' : `${monthHeld.toLocaleString('vi-VN')} đ`}</div><p className="wallet-card-desc">Tổng khoản giữ chỗ phát sinh từ lịch sử demo tháng này; gồm cả khoản có thể đã hoàn hoặc giải ngân.</p><span className="stitch-status">Thống kê local</span></div>
        </div>

        <section className="stitch-panel stitch-wallet-policy"><TNMIcon name="secure_payment" size={52} /><div><h2>Chính sách tài chính minh bạch</h2><p>{isApiMode() ? 'Học phí được giữ cho toàn bộ yêu cầu trước khi chốt lớp. Xem khoản giữ và lịch sử từ máy chủ; xác nhận học phí trong yêu cầu học hoặc khi chọn gia sư.' : 'Người dùng chủ động nạp/rút số dư khả dụng không cần Admin duyệt; ký quỹ không được rút. Admin chỉ giải quyết tranh chấp. Tất cả giao dịch DEMO không có giá trị tiền thật.'}</p></div></section>
        <section className="stitch-panel stitch-wallet-chart"><h2>{isApiMode() ? 'Các khoản nạp posted theo tháng' : 'Nạp ví demo theo tháng'}</h2><p>{isApiMode() ? 'Chỉ tính giao dịch posted do API trả về; không tạo nạp tiền qua giao diện này.' : 'Thống kê từ lịch sử local của tài khoản này. Tháng không có giao dịch hiển thị 0đ.'}</p><div className="stitch-chart-bars">{depositMonths.map(month => <div key={month.label}><strong title={`${month.amount.toLocaleString('vi-VN')}đ`} aria-label={`${month.amount.toLocaleString('vi-VN')} đồng`}>{new Intl.NumberFormat('vi-VN', { notation: 'compact', maximumFractionDigits: 1 }).format(month.amount)}đ</strong><div className="stitch-chart-track"><span style={{ height: `${(isApiMode() ? incomeChartRatio(month.amount, maximumDeposit) : month.amount / maximumDeposit) * 100}%` }} /></div><small>{month.label}</small></div>)}</div>{isApiMode() && !wallet.incomeSummary && <p role="status">Chưa có thống kê từ máy chủ.</p>}</section>
        {/* Transaction History Ledger */}
        <section className="wallet-ledger-section">
          <div className="wallet-ledger-head">
            <h2 className="wallet-ledger-title">
              <RefreshCw size={20} /> Lịch sử biến động số dư
            </h2>
            <div className="wallet-tabs" aria-label="Lọc giao dịch">
              <button
                type="button"
                className={`wallet-tab-btn ${activeTab === 'all' ? 'is-active' : ''}`}
                onClick={() => setActiveTab('all')}
              >
                Tất cả
              </button>
              <button
                type="button"
                className={`wallet-tab-btn ${activeTab === 'deposits' ? 'is-active' : ''}`}
                onClick={() => setActiveTab('deposits')}
              >
                Nạp tiền
              </button>
              <button
                type="button"
                className={`wallet-tab-btn ${activeTab === 'escrows' ? 'is-active' : ''}`}
                onClick={() => setActiveTab('escrows')}
              >
                Tạm giữ Ký quỹ
              </button>
              <button
                type="button"
                className={`wallet-tab-btn ${activeTab === 'refunds' ? 'is-active' : ''}`}
                onClick={() => setActiveTab('refunds')}
              >
                Hoàn tiền
              </button>
              <button type="button" className={`wallet-tab-btn ${activeTab === 'withdrawals' ? 'is-active' : ''}`}
                onClick={() => setActiveTab('withdrawals')}>Rút tiền</button>
            </div>
          </div>

          {filteredLedger.length > 0 && <p className="stitch-table-scroll-hint" id="wallet-scroll-hint">Cuộn ngang để xem diễn giải, số tiền và trạng thái. Bạn cũng có thể dùng phím mũi tên khi chọn bảng.</p>}
          <div className="wallet-table-wrap" tabIndex={filteredLedger.length ? 0 : undefined} role={filteredLedger.length ? 'region' : undefined} aria-label={filteredLedger.length ? 'Lịch sử giao dịch demo, cuộn ngang' : undefined} aria-describedby={filteredLedger.length ? 'wallet-scroll-hint' : undefined}>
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
                  {filteredLedger.map((tx) => {
                    const isPositive = tx.amount > 0;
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
                            {isApiMode()?<button type="button" onClick={()=>setTransactionId(tx.transaction_id)}>Xem {tx.transaction_id.slice(0,8)}</button>:tx.id.slice(0,12)}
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
                            <span style={{ color: '#DC2626', fontWeight: 700 }}>
                              <ArrowUpRight size={14} style={{ display: 'inline', verticalAlign: 'middle' }}/> Rút tiền
                            </span>
                          )}
                          {tx.type.includes('refund') && (
                            <span style={{ color: 'var(--status-info)', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                              <TNMIcon name="tuition_refund" confirmed={true} size={16} /> Hoàn tiền
                            </span>
                          )}
                          {!tx.type.includes('deposit') && !tx.type.includes('escrow_hold') && !tx.type.includes('refund') && tx.type !== 'wallet_withdrawal' && tx.type !== 'payout_hold' && (
                            <span>{tx.type}</span>
                          )}
                        </td>
                        <td>{tx.description}</td>
                        <td style={{ textAlign: 'right' }}>
                          <span
                            className={`tx-amount ${isPositive ? 'tx-amount--positive' : 'tx-amount--negative'}`}
                          >
                            {isPositive ? `+${isApiMode() ? exactMoney(tx.amount) : tx.amount.toLocaleString('vi-VN')} đ` : `${isApiMode() ? exactMoney(tx.amount) : tx.amount.toLocaleString('vi-VN')} đ`}
                          </span>
                        </td>
                        <td>
                          <span className={`tx-badge tx-badge--${tx.status || 'completed'}`}>
                            {tx.status === 'completed' && <CheckCircle2 size={12} />}
                            {tx.status === 'held' && <Lock size={12} />}
                            {tx.status === 'completed' ? 'Hoàn tất' : tx.status === 'held' ? 'Đang tạm giữ' : tx.status}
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
        </section>

        {isApiMode()&&wallet.sandbox?.enabled&&<WalletSandboxPanel action={apiAction} onClose={()=>setApiAction(null)} transactionId={transactionId} onCloseTransaction={()=>setTransactionId(null)}/>}
        {/* VietQR Modal */}
        {isQrModalOpen && <DemoDepositDialog onClose={() => setIsQrModalOpen(false)} onSubmit={handleDeposit}/>}
        {isWithdrawModalOpen && <DemoWithdrawalDialog availableBalance={wallet.availableBalance || 0}
          initialBank={wallet.bankAccount} onClose={() => setIsWithdrawModalOpen(false)} onSubmit={handleWithdraw}/>}


        {/* Success Toast Notification */}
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
