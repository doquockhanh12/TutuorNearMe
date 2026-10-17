import { useId, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowDownLeft, ArrowUpRight, Info, X } from 'lucide-react';
import useDialogFocus from '../../hooks/useDialogFocus.js';

const banks = ['Vietcombank', 'MBBank', 'Techcombank', 'ACB', 'VPBank', 'BIDV', 'VietinBank', 'TPBank', 'HDBank', 'Sacombank'];
const money = value => Number(value || 0).toLocaleString('vi-VN');
const field = { display: 'grid', gap: 6, fontWeight: 600, fontSize: 14 };
const input = { width: '100%', borderRadius: 9, padding: '0.75rem', border: '1px solid #CBD5E1', font: 'inherit' };
const button = { padding: '0.7rem 1.2rem', borderRadius: 9, cursor: 'pointer', border: '1px solid #CBD5E1', fontWeight: 700 };
const primary = { ...button, background: '#2563EB', color: '#fff', border: '1px solid #2563EB' };

function DemoMoneyDialog({ title, children, onClose }) {
  const dialogRef = useDialogFocus(onClose);
  const id = useId();
  return createPortal(
    <div style={{ position: 'fixed', inset: 0, zIndex: 1600, background: 'rgba(15,23,42,.62)',
      display: 'grid', placeItems: 'center', padding: 16, overflow: 'auto' }}
      onClick={event => { if (event.target === event.currentTarget) onClose(); }}>
      <section ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby={id} tabIndex={-1}
        style={{ background: '#fff', color: '#0F172A', width: 'min(100%, 520px)', borderRadius: 14,
          padding: '1.5rem', boxShadow: '0 20px 45px rgba(15,23,42,.2)', display: 'grid', gap: 17 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, alignItems: 'start' }}>
          <h2 id={id} style={{ fontSize: '1.2rem', margin: 0 }}>{title}</h2>
          <button type="button" aria-label="Đóng" onClick={onClose}
            style={{ background: 'transparent', border: 0, cursor: 'pointer' }}><X size={21}/></button>
        </div>
        {children}
      </section>
    </div>, document.body,
  );
}

export function DemoDepositDialog({ onClose, onSubmit }) {
  const [amount, setAmount] = useState('500000');
  const [error, setError] = useState('');
  const submit = event => {
    event.preventDefault();
    const value = Number(amount);
    if (!Number.isSafeInteger(value) || value <= 0) {
      setError('Số tiền nạp phải là số nguyên VNĐ lớn hơn 0.');
      return;
    }
    const result = onSubmit(value);
    if (result?.error) setError(result.error);
  };
  return <DemoMoneyDialog title="Nạp tiền vào ví DEMO" onClose={onClose}>
    <p style={{ margin: 0, color: '#475569', lineHeight: 1.6 }}>
      Nạp trực tiếp vào số dư mô phỏng, không cần Admin duyệt. Không tạo mã QR thật
      và không thực hiện giao dịch ngân hàng.
    </p>
    <form onSubmit={submit} style={{ display: 'grid', gap: 16 }}>
      <label style={field}>Số tiền nạp (VNĐ)
        <input style={input} inputMode="numeric" type="number" min="1" step="1" required
          value={amount} onChange={event => { setAmount(event.target.value); setError(''); }}/>
      </label>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
        {[100000, 500000, 1000000].map(value => <button type="button" key={value}
          onClick={() => setAmount(String(value))} style={button}>{money(value)} đ</button>)}
      </div>
      {error && <p role="alert" style={{ margin: 0, color: '#B91C1C' }}>{error}</p>}
      <small style={{ display: 'flex', gap: 8, color: '#64748B', alignItems: 'start' }}>
        <Info size={18} /> Số dư cộng ngay chỉ trong môi trường DEMO. Không có tiền thật được nạp.
      </small>
      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
        <button type="button" style={button} onClick={onClose}>Hủy</button>
        <button type="submit" style={primary}><ArrowDownLeft size={16} style={{ display: 'inline', verticalAlign: 'middle' }}/> Nạp tiền DEMO</button>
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
  return <DemoMoneyDialog title="Rút tiền khỏi ví DEMO" onClose={onClose}>
    <p style={{ margin: 0, lineHeight: 1.6, color: '#475569' }}>
      Bạn tự rút từ số dư khả dụng, không cần Admin phê duyệt. Tiền đang ký quỹ Escrow
      không thể rút. Đây chỉ là ghi nhận mô phỏng, <strong>không chuyển khoản ngân hàng thật</strong>. Không nhập thông tin tài khoản ngân hàng thật vào môi trường DEMO.
    </p>
    <form onSubmit={submit} style={{ display: 'grid', gap: 15 }}>
      <label style={field}>Số tiền rút (VNĐ)
        <input style={input} type="number" inputMode="numeric" min="1" max={available} step="1"
          value={amount} required onChange={event => { setAmount(event.target.value); setError(''); }}/>
        <small style={{ color: '#64748B' }}>Có thể rút tối đa {money(available)} đ từ số dư khả dụng.</small>
      </label>
      <label style={field}>Ngân hàng
        <input style={input} list="demo-wallet-bank-options" value={bankName} required
          onChange={event => setBankName(event.target.value)} />
        <datalist id="demo-wallet-bank-options">{banks.map(name => <option key={name} value={name}/>)}</datalist>
      </label>
      <label style={field}>Số tài khoản
        <input style={input} inputMode="numeric" autoComplete="off" value={accountNumber} required
          placeholder="6–20 chữ số" onChange={event => { setAccountNumber(event.target.value); setError(''); }}/>
      </label>
      <label style={field}>Tên chủ tài khoản
        <input style={input} autoComplete="name" value={accountHolder} required
          placeholder="Họ tên trên tài khoản ngân hàng" onChange={event => setAccountHolder(event.target.value)}/>
      </label>
      {error && <p role="alert" style={{ margin: 0, color: '#B91C1C' }}>{error}</p>}
      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
        <button type="button" style={button} onClick={onClose}>Hủy</button>
        <button type="submit" style={primary} disabled={available <= 0}>
          <ArrowUpRight size={16} style={{ display: 'inline', verticalAlign: 'middle' }}/> Xác nhận rút DEMO
        </button>
      </div>
    </form>
  </DemoMoneyDialog>;
}