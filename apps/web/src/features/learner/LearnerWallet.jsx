import { useState, useId } from 'react';
import { createPortal } from 'react-dom';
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
import LearnerHeader from './LearnerHeader.jsx';
import useDialogFocus from '../../hooks/useDialogFocus.js';
import { learnerWalletMetrics } from './workspaceMetrics.js';
import './wallet.css';
import './learner-stitch-workspace.css';

const PRESET_AMOUNTS = [200000, 500000, 1000000, 2000000, 5000000];

export default function LearnerWallet() {
  const { user } = useDemoAuth();
  const { wallets, depositFunds } = useDemoDomain();

  const accountId = user?.id || 'demo-learner';
  const wallet = wallets?.[accountId] || {
    accountId,
    availableBalance: 0,
    escrowBalance: 0,
    ledger: [],
  };

  const [isQrModalOpen, setIsQrModalOpen] = useState(false);
  const [depositAmount, setDepositAmount] = useState(500000);
  const [activeTab, setActiveTab] = useState('all');
  const [toastMessage, setToastMessage] = useState('');
  const showToast = msg => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(''), 4000);
  };

  // Filter ledger records
  const ledger = wallet.ledger || [];
  const { monthHeld, depositMonths, maximumDeposit } = learnerWalletMetrics(ledger);
  const filteredLedger = ledger.filter((item) => {
    if (activeTab === 'deposits') return item.type.includes('deposit');
    if (activeTab === 'escrows') return item.type.includes('escrow_hold') || item.type.includes('disbursed');
    if (activeTab === 'refunds') return item.type.includes('refund');
    return true;
  });

  const handleSimulateDeposit = () => {
    if (!Number.isFinite(Number(depositAmount)) || Number(depositAmount) < 50000) return;
    depositFunds(accountId, Number(depositAmount), 'demo');
    showToast(`Nạp demo thành công! Đã cộng ${Number(depositAmount).toLocaleString('vi-VN')} đ vào số dư demo local.`);
    setIsQrModalOpen(false);
  };

  return (
    <div className="public-page public-page--learner learner-search-page wallet-page learner-stitch density-comfortable">
      <LearnerHeader stitch />
      <main id="main-content" className="learner-container learner-dashboard-main">
        {/* Top Header */}
        <header className="wallet-header">
          <span className="wallet-kicker">HỆ THỐNG VÍ ĐIỆN TỬ & KÝ QUỸ</span>
          <h1 className="wallet-title">Ví của tôi</h1>
          <p className="wallet-subtitle">
            Theo dõi số dư và khoản ký quỹ trong bản demo. Không có giao dịch ngân hàng hoặc tiền thật.
          </p>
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
                  <Wallet size={24} />
                </div>
              </div>
              <div className="wallet-card-amount">
                {(wallet.availableBalance || 0).toLocaleString('vi-VN')} đ
              </div>
              <p className="wallet-card-desc">
                Số dư local dùng mô phỏng đặt lịch và ký quỹ. Chưa kết nối dịch vụ thanh toán.
              </p>
            </div>
            <div className="wallet-card-actions">
              <button
                type="button"
                className="wallet-btn-deposit"
                onClick={() => setIsQrModalOpen(true)}
              >
                <Wallet size={18} /> Nạp tiền demo
              </button>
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
                  <Lock size={24} />
                </div>
              </div>
              <div className="wallet-card-amount">
                {(wallet.escrowBalance || 0).toLocaleString('vi-VN')} đ
              </div>
              <div className="escrow-shield-badge">
                <Lock size={14} /> Khoản ký quỹ local theo buổi học
              </div>
              <p className="wallet-card-desc" style={{ marginTop: '10px' }}>
                Khoản ký quỹ demo được xử lý theo trạng thái buổi học và chính sách hủy. Bạn có thể xem từng giao dịch ở bảng bên dưới.
              </p>
            </div>
          </div>
          <div className="wallet-card wallet-card--month"><div className="wallet-card-label"><CalendarDays size={18} /> Ký quỹ tạo trong tháng</div><div className="wallet-card-amount">{monthHeld.toLocaleString('vi-VN')} đ</div><p className="wallet-card-desc">Tổng khoản giữ chỗ phát sinh từ lịch sử demo tháng này; gồm cả khoản có thể đã hoàn hoặc giải ngân.</p><span className="stitch-status">Thống kê local</span></div>
        </div>

        <section className="stitch-panel stitch-wallet-policy"><ShieldCheck size={28} /><div><h2>Chính sách tài chính minh bạch</h2><p>Ký quỹ, giải ngân và hoàn tiền được mô phỏng theo buổi học liên kết. Hãy xem lịch sử để đối chiếu từng khoản. Không có tiền thật được chuyển.</p></div></section>
        <section className="stitch-panel stitch-wallet-chart"><h2>Nạp ví demo theo tháng</h2><p>Thống kê từ lịch sử local của tài khoản này. Tháng không có giao dịch hiển thị 0đ.</p><div className="stitch-chart-bars">{depositMonths.map(month => <div key={month.label}><strong title={`${month.amount.toLocaleString('vi-VN')}đ`} aria-label={`${month.amount.toLocaleString('vi-VN')} đồng`}>{new Intl.NumberFormat('vi-VN', { notation: 'compact', maximumFractionDigits: 1 }).format(month.amount)}đ</strong><div className="stitch-chart-track"><span style={{ height: `${month.amount / maximumDeposit * 100}%` }} /></div><small>{month.label}</small></div>)}</div></section>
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
            </div>
          </div>

          {filteredLedger.length > 0 && <p className="stitch-table-scroll-hint" id="wallet-scroll-hint">Cuộn ngang để xem diễn giải, số tiền và trạng thái. Bạn cũng có thể dùng phím mũi tên khi chọn bảng.</p>}
          <div className="wallet-table-wrap" tabIndex={filteredLedger.length ? 0 : undefined} role={filteredLedger.length ? 'region' : undefined} aria-label={filteredLedger.length ? 'Lịch sử giao dịch demo, cuộn ngang' : undefined} aria-describedby={filteredLedger.length ? 'wallet-scroll-hint' : undefined}>
            {filteredLedger.length === 0 ? (
              <div className="wallet-empty-state">
                <Info size={32} />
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
                            {tx.id.slice(0, 12)}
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
                          {tx.type.includes('refund') && (
                            <span style={{ color: 'var(--status-info)', fontWeight: 700 }}>
                              <ArrowDownLeft size={14} style={{ display: 'inline', verticalAlign: 'middle' }} /> Hoàn tiền
                            </span>
                          )}
                          {!tx.type.includes('deposit') && !tx.type.includes('escrow_hold') && !tx.type.includes('refund') && (
                            <span>{tx.type}</span>
                          )}
                        </td>
                        <td>{tx.description}</td>
                        <td style={{ textAlign: 'right' }}>
                          <span
                            className={`tx-amount ${isPositive ? 'tx-amount--positive' : 'tx-amount--negative'}`}
                          >
                            {isPositive ? `+${tx.amount.toLocaleString('vi-VN')} đ` : `${tx.amount.toLocaleString('vi-VN')} đ`}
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
        </section>

        {/* VietQR Modal */}
        {isQrModalOpen && (
          <VietQrDepositModal
            amount={depositAmount}
            onAmountChange={setDepositAmount}
            onClose={() => setIsQrModalOpen(false)}
            onSimulateDeposit={handleSimulateDeposit}
          />
        )}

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

function VietQrDepositModal({ amount, onAmountChange, onClose, onSimulateDeposit }) {
  const dialogRef = useDialogFocus(onClose);
  const amountId = useId();
  const validAmount = Number.isFinite(Number(amount)) && Number(amount) >= 50000;
  return createPortal(<div className="wallet-modal-overlay learner-stitch stitch-workspace-modal" onClick={onClose}><div className="wallet-modal" ref={dialogRef} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="vietqr-modal-title" onClick={event => event.stopPropagation()}>
    <button type="button" className="wallet-modal-close" onClick={onClose} aria-label="Đóng cửa sổ"><X size={20} /></button>
    <header className="vietqr-modal-header"><h2 id="vietqr-modal-title"><Wallet size={24} /> Nạp tiền demo vào ví</h2><p>Chỉ cộng số dư local sau khi bạn xác nhận. Không chuyển tiền thật, không kết nối ngân hàng hoặc Napas.</p></header>
    <div className="amount-picker"><label htmlFor={amountId} className="amount-picker-label">Số tiền nạp demo</label><div className="amount-chips">{PRESET_AMOUNTS.map(value => <button key={value} type="button" className={`amount-chip ${amount === value ? 'is-selected' : ''}`} aria-pressed={amount === value} onClick={() => onAmountChange(value)}>{value.toLocaleString('vi-VN')} đ</button>)}</div><div className="amount-input-group"><input type="number" id={amountId} min="50000" step="50000" value={amount} onChange={event => onAmountChange(Number(event.target.value))} /><span>VNĐ · demo</span></div>{!validAmount && <p role="alert" className="wallet-amount-error">Số tiền nạp phải là số hợp lệ, tối thiểu 50.000 VNĐ.</p>}</div>
    <div className="stitch-demo-payment-notice"><Info size={24} /><p>QR và chuyển khoản thực tế chưa khả dụng. Không nhập thông tin ngân hàng vào bản demo này.</p></div>
    <button type="button" className="vietqr-simulate-btn" disabled={!validAmount} onClick={onSimulateDeposit}><Sparkles size={18} /> Xác nhận nạp tiền demo</button>
  </div></div>, document.body);
}
