/**
 * Pure digit sanitizer for 6-digit OTP verification inputs.
 * @param {string} raw Raw user input or pasted text.
 * @param {number} length Maximum OTP digit count.
 * @returns {string} Sanitized numeric string up to `length` digits.
 */
export function sanitizeOtpDigits(raw, length = 6) {
  return String(raw ?? '').replace(/\D/g, '').slice(0, length);
}
