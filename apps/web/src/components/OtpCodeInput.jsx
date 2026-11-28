/* Lucian UX/UI Prompt #026 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#026 */
import { useEffect, useId, useRef, useState } from 'react';
import { sanitizeOtpDigits } from './otpInputUtils.js';
import './OtpCodeInput.css';

/**
 * Controlled 6-digit OTP verification input ported from Lucian UX/UI #026.
 * Renders 6 animated digit boxes over a single accessible numeric input so typing,
 * Backspace, and clipboard paste work seamlessly in Light and Dark themes.
 */
export default function OtpCodeInput({
  id,
  value = '',
  onChange,
  onComplete,
  status = 'idle',
  disabled = false,
  required = false,
  label = 'Mã OTP 6 chữ số',
  showHeader = false,
  title = 'Nhập mã xác minh',
  titleId,
  subtitle = null,
  statusMessage = '',
  ariaDescribedBy,
  inputRef,
}) {
  const autoId = useId();
  const resolvedId = id || `${autoId}-otp`;
  const [focused, setFocused] = useState(false);

  const normalized = sanitizeOtpDigits(value, 6);
  const prevDigitsRef = useRef(normalized);
  const cellAnimKeysRef = useRef([0, 0, 0, 0, 0, 0]);

  if (prevDigitsRef.current !== normalized) {
    for (let i = 0; i < 6; i += 1) {
      const nextCh = normalized[i] || '';
      const prevCh = prevDigitsRef.current[i] || '';
      if (nextCh !== prevCh) {
        cellAnimKeysRef.current[i] += 1;
      }
    }
    prevDigitsRef.current = normalized;
  }

  useEffect(() => {
    if (status === 'ok' && document.activeElement?.id === resolvedId) {
      document.activeElement.blur();
    }
  }, [status, resolvedId]);

  const handleInputChange = (event) => {
    const next = sanitizeOtpDigits(event.target.value, 6);
    const prevLength = normalized.length;
    onChange?.(next);
    if (next.length === 6 && prevLength < 6) {
      onComplete?.(next);
    }
  };

  const handlePaste = (event) => {
    if (disabled) return;
    const raw = event.clipboardData?.getData('text');
    if (typeof raw !== 'string') return;
    event.preventDefault();
    const digits = sanitizeOtpDigits(raw, 6);
    if (!digits) return;
    const prevLength = normalized.length;
    onChange?.(digits);
    if (digits.length === 6 && prevLength < 6) {
      onComplete?.(digits);
    }
  };

  const rootClass = [
    'u026',
    showHeader ? '' : 'u026--inline',
    status === 'checking' ? 'is-check' : '',
    status === 'ok' ? 'is-ok' : '',
    status === 'bad' ? 'is-bad' : '',
  ]
    .filter(Boolean)
    .join(' ');

  const activeIndex = Math.min(normalized.length, 5);
  const liveText = statusMessage || '';

  return (
    <div className={rootClass}>
      {showHeader && (
        <>
          <span className="u026-ic" aria-hidden="true">
            <svg viewBox="0 0 24 24">
              <rect x="6" y="2.5" width="12" height="19" rx="3" />
              <path d="M10.5 18.5h3" />
            </svg>
          </span>
          <p className="u026-t" id={titleId}>
            {title}
          </p>
          {subtitle && <p className="u026-s">{subtitle}</p>}
        </>
      )}

      <div className="u026-row">
        {[0, 1, 2, 3, 4, 5].map((index) => {
          const digit = normalized[index] || '';
          const isCurrent = focused && !disabled && index === activeIndex;
          const cellClass = [
            'u026-c',
            digit ? 'has' : '',
            isCurrent ? 'cur' : '',
          ]
            .filter(Boolean)
            .join(' ');

          return (
            <span key={`cell-wrap-${index}`} style={{ display: 'contents' }}>
              {index === 3 && <i className="sep" aria-hidden="true" />}
              <span className={cellClass} style={{ '--i': index }} aria-hidden="true">
                {digit ? <span key={`d-${index}-${cellAnimKeysRef.current[index]}`}>{digit}</span> : null}
              </span>
            </span>
          );
        })}

        <input
          ref={inputRef}
          id={resolvedId}
          className="u026-real"
          type="text"
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={6}
          value={normalized}
          disabled={disabled}
          required={required}
          aria-label={label}
          aria-invalid={status === 'bad' || undefined}
          aria-describedby={ariaDescribedBy}
          onChange={handleInputChange}
          onPaste={handlePaste}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
        />
      </div>

      {statusMessage ? <p className="u026-msg">{statusMessage}</p> : null}
      <span className="u026-live" aria-live="polite">
        {liveText}
      </span>
    </div>
  );
}
