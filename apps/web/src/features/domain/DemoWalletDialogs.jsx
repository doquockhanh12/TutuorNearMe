import { useId, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowDownLeft, ArrowUpRight, Info, Sparkles, Wallet, X } from 'lucide-react';
import useDialogFocus from '../../hooks/useDialogFocus.js';
import TNMIcon from '../../design-system/TNMIcon.jsx';

const banks = ['Vietcombank', 'MBBank', 'Techcombank', 'ACB', 'VPBank', 'BIDV', 'VietinBank', 'TPBank', 'HDBank', 'Sacombank'];
const money = value => Number(value || 0).toLocaleString('vi-VN');
const field = { display: 'grid', gap: 6, fontWeight: 600, fontSize: 14 };
const input = { width: '100%', borderRadius: 9, padding: '0.75rem', border: '1px solid var(--border-strong, #CBD5E1)', font: 'inherit', boxSizing: 'border-box', background: 'var(--surface-warm, #ffffff)', color: 'var(--text-primary, #0F172A)' };
const button = { padding: '0.7rem 1.2rem', borderRadius: 9, cursor: 'pointer', border: '1px solid var(--border-strong, #CBD5E1)', fontWeight: 700, background: 'var(--surface-pill-neutral, #fff)', color: 'var(--text-primary, #0F172A)' };
const primary = { ...button, background: 'var(--brand-primary, #d83d2e)', color: '#fff', border: '1px solid var(--brand-primary, #d83d2e)' };

function DemoMoneyDialog({ title, iconName, children, onClose }) {
  const dialogRef = useDialogFocus(onClose);
  const id = useId();
  return createPortal(
    <div style={{ position: 'fixed', inset: 0, zIndex: 1600, background: 'rgba(15,23,42,.62)',
      display: 'grid', placeItems: 'center', padding: 12, overflow: 'auto', boxSizing: 'border-box' }}
      onClick={event => { if (event.target === event.currentTarget) onClose(); }}>
      <section ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby={id} tabIndex={-1}
        style={{ background: 'var(--surface-card, #fff)', color: 'var(--text-primary, #0F172A)', border: '1px solid var(--border-default-color, #e8e4dc)', width: 'min(100%, 500px)', maxWidth: 'calc(100vw - 24px)', maxHeight: 'calc(100vh - 24px)', overflowY: 'auto', overflowX: 'hidden', boxSizing: 'border-box', borderRadius: 16,
          padding: '1.25rem', boxShadow: '0 20px 45px rgba(15,23,42,.35)', display: 'grid', gap: 14 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, alignItems: 'flex-start' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0, flex: '1 1 auto' }}>
            {iconName && <TNMIcon name={iconName} size={28} style={{ flexShrink: 0 }} />}
            <h2 id={id} style={{ fontSize: '1.15rem', margin: 0, lineHeight: 1.3 }}>{title}</h2>
          </div>
          <button type="button" aria-label="Đóng cửa sổ" onClick={onClose}
            style={{ background: 'transparent', border: 0, color: 'var(--text-primary, #0F172A)', cursor: 'pointer', padding: 4, flexShrink: 0, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}><X size={21}/></button>
        </div>
        {children}
      </section>
    </div>, document.body,
  );
}

export function DemoDepositDialog({ onClose, onSubmit }) {
  const [amount, setAmount] = useState('500000');
  const [error, setError] = useState('');
  const numericAmount = Number(amount);
  const isInvalidAmount = amount !== '' && (!Number.isSafeInteger(numericAmount) || numericAmount < 50000);
  const submit = event => {
    event.preventDefault();
    const value = Number(amount);
    if (!Number.isSafeInteger(value) || value < 50000) {
      setError('Số tiền nạp phải là số nguyên hợp lệ, tối thiểu 50.000 VNĐ.');
      return;
    }
    const result = onSubmit(value);
    if (result?.error) setError(result.error);
  };
  return <DemoMoneyDialog title="Nạp tiền vào ví DEMO" iconName="wallet_deposit" onClose={onClose}>
    <p style={{ margin: 0, color: 'var(--text-secondary, #475569)', lineHeight: 1.55, fontSize: '0.9rem' }}>
      Chỉ cộng số dư mô phỏng sau khi bạn xác nhận. <strong>Không chuyển tiền thật</strong>, không cần Admin duyệt, không kết nối ngân hàng hoặc Napas.
    </p>
    <form onSubmit={submit} noValidate style={{ display: 'grid', gap: 14 }}>
      <label style={field}>Số tiền nạp (VNĐ)
        <input style={input} inputMode="numeric" type="number" min="50000" step="50000" required
          value={amount} onChange={event => { setAmount(event.target.value); setError(''); }}/>
      </label>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
        {[100000, 200000, 500000, 1000000].map(value => <button type="button" key={value}
          onClick={() => { setAmount(String(value)); setError(''); }} style={button}>{money(value)} đ</button>)}
      </div>
      {(error || isInvalidAmount) && (
        <p role="alert" style={{ margin: 0, color: 'var(--status-danger, #B91C1C)', fontSize: '0.88rem', fontWeight: 600 }}>
          {error || 'Số tiền nạp phải là số hợp lệ, tối thiểu 50.000 VNĐ.'}
        </p>
      )}
      <small style={{ display: 'flex', gap: 8, color: 'var(--text-muted, #64748B)', alignItems: 'flex-start', lineHeight: 1.45 }}>
        <Info size={18} style={{ flexShrink: 0, marginTop: 2 }} /> Số dư cộng ngay chỉ trong môi trường DEMO. Không chuyển tiền thật và không nhập thông tin ngân hàng thật.
      </small>
      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, flexWrap: 'wrap' }}>
        <button type="button" style={button} onClick={onClose}>Hủy</button>
        <button type="submit" style={primary} disabled={isInvalidAmount || amount === ''}>
          <Sparkles size={16} style={{ display: 'inline', verticalAlign: 'middle', marginRight: 4 }}/> Xác nhận nạp tiền demo
        </button>
      </div>
    </form>
  </DemoMoneyDialog>;
}

export function DemoWithdrawalDialog({ availableBalance = 0, onClose, onSubmit, initialBank = {} }) {
  const [amount, setAmount] = useState(String(Math.max(0, Number(availableBalance) || 0)));
  const [bankName, setBankName] = useState(initialBank.bankName || banks[0]);
  const [accountNumber, setAccountNumber] = useState(initialBank.accountNumber || '');
  const [accountHolder, setAccountHolder] = useState(initialBank.accountHolder || '');
  const [error, setError] = useState('');
  const available = Number(availableBalance) || 0;
  const bankOptions = Array.from(new Set([...banks, initialBank.bankName].filter(Boolean)));
  const submit = event => {
    event.preventDefault();
    const value = Number(amount);
    if (!Number.isSafeInteger(value) || value <= 0 || value > available) {
      setError('Số tiền rút phải là số nguyên VNĐ, không vượt quá số dư khả dụng.');
      return;
    }
    if (!bankName.trim() || !/^\d{6,20}$/.test(accountNumber.trim()) || !accountHolder.trim()) {
      setError('Vui lòng nhập tên ngân hàng, số tài khoản 6–20 chữ số và tên chủ tài khoản.');
      return;
    }
    const result = onSubmit({ amount: value, bankName: bankName.trim(),
      accountNumber: accountNumber.trim(), accountHolder: accountHolder.trim() });
    if (result?.error) setError(result.error);
  };
  return <DemoMoneyDialog title="Rút tiền khỏi ví DEMO" iconName="wallet_withdraw" onClose={onClose}>
    <p style={{ margin: 0, lineHeight: 1.55, color: 'var(--text-secondary, #475569)', fontSize: '0.9rem' }}>
      Bạn tự rút từ số dư khả dụng, không cần Admin phê duyệt. Tiền đang ký quỹ Escrow
      không thể rút. Đây chỉ là ghi nhận mô phỏng, <strong>không chuyển tiền thật</strong>.
    </p>
    <form onSubmit={submit} noValidate style={{ display: 'grid', gap: 13 }}>
      <label style={field}>Ngân hàng nhận tiền:
        <select style={input} value={bankName} required onChange={event => setBankName(event.target.value)}>
          {bankOptions.map(name => <option key={name} value={name}>{name}</option>)}
        </select>
      </label>
      <label style={field}>Số tài khoản ngân hàng *:
        <input style={input} inputMode="numeric" autoComplete="off" value={accountNumber} required
          placeholder="6–20 chữ số" onChange={event => { setAccountNumber(event.target.value); setError(''); }}/>
      </label>
      <label style={field}>Tên chủ tài khoản (in hoa không dấu) *:
        <input style={input} autoComplete="name" value={accountHolder} required
          placeholder="Họ tên trên tài khoản ngân hàng" onChange={event => setAccountHolder(event.target.value)}/>
      </label>
      <label style={field}>Số tiền muốn rút (VNĐ) *:
        <input style={input} type="number" inputMode="numeric" min="1" max={available} step="1"
          value={amount} required onChange={event => { setAmount(event.target.value); setError(''); }}/>
        <small style={{ color: 'var(--text-muted, #64748B)', fontWeight: 400 }}>Có thể rút tối đa {money(available)} đ từ số dư khả dụng.</small>
      </label>
      {error && <p role="alert" style={{ margin: 0, color: 'var(--status-danger, #B91C1C)', fontSize: '0.88rem', fontWeight: 600 }}>{error}</p>}
      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, flexWrap: 'wrap' }}>
        <button type="button" style={button} onClick={onClose}>Hủy</button>
        <button type="submit" style={primary} disabled={available <= 0}>
          <ArrowUpRight size={16} style={{ display: 'inline', verticalAlign: 'middle', marginRight: 4 }}/> Xác nhận rút tiền demo
        </button>
      </div>
    </form>
  </DemoMoneyDialog>;
}
