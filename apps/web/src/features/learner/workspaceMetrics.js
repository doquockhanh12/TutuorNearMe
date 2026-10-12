export function learnerWalletMetrics(ledger = [], referenceDate = new Date()) {
  const monthStart = new Date(referenceDate.getFullYear(), referenceDate.getMonth(), 1);
  const nextMonth = new Date(referenceDate.getFullYear(), referenceDate.getMonth() + 1, 1);
  const records = ledger.filter(tx => typeof tx.type === 'string' && Number.isFinite(tx.amount) && tx.createdAt && Number.isFinite(new Date(tx.createdAt).getTime()));
  const monthHeld = records.filter(tx => tx.type.includes('escrow_hold') && new Date(tx.createdAt) >= monthStart && new Date(tx.createdAt) < nextMonth).reduce((total, tx) => total + Math.abs(tx.amount), 0);
  const depositMonths = Array.from({ length: 6 }, (_, index) => {
    const date = new Date(monthStart.getFullYear(), monthStart.getMonth() - 5 + index, 1);
    const end = new Date(date.getFullYear(), date.getMonth() + 1, 1);
    const amount = records.filter(tx => tx.type.includes('deposit') && tx.amount > 0 && new Date(tx.createdAt) >= date && new Date(tx.createdAt) < end).reduce((total, tx) => total + tx.amount, 0);
    return { label: date.toLocaleDateString('vi-VN', { month: 'short', year: 'numeric' }), amount };
  });
  return { monthHeld, depositMonths, maximumDeposit: Math.max(1, ...depositMonths.map(month => month.amount)) };
}
