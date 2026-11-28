const STRENGTH_LEVELS = [
  { label: 'Nhập mật khẩu', color: 'var(--ux-line-2)' },
  { label: 'Yếu', color: '#E5484D' },
  { label: 'Trung bình', color: '#F07A3E' },
  { label: 'Khá', color: '#E8B417' },
  { label: 'Mạnh', color: 'var(--ux-mint)' },
];

/**
 * Evaluates password strength across 4 criteria tailored to Demo (>= 8 chars) or API (>= 12 chars).
 * @param {string} value Current password string.
 * @param {number} minLength Minimum required password length (default 8).
 * @returns {{ level: number, label: string, color: string, rules: Array<{ key: string, label: string, ok: boolean }> }}
 */
export function evaluatePasswordStrength(value, minLength = 8) {
  const password = String(value ?? '');
  const rules = [
    { key: 'len', label: `Tối thiểu ${minLength} ký tự`, ok: password.length >= minLength },
    { key: 'up', label: 'Chữ in hoa (A–Z)', ok: /[A-Z]/.test(password) },
    { key: 'num', label: 'Chữ số (0–9)', ok: /\d/.test(password) },
    { key: 'sym', label: 'Ký tự đặc biệt', ok: /[^A-Za-z0-9]/.test(password) },
  ];
  const passed = rules.filter((rule) => rule.ok).length;
  const level = password ? Math.max(1, passed) : 0;
  const meta = STRENGTH_LEVELS[level];
  return {
    level,
    label: meta.label,
    color: meta.color,
    rules,
  };
}
