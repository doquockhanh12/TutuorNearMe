/* Lucian UX/UI Prompt #036 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#036 */
import { useId, useState } from 'react';
import { evaluatePasswordStrength } from './passwordStrengthUtils.js';
import './PasswordStrengthInput.css';

/**
 * Shared animated #036 eyelid/slash SVG toggle button for password inputs.
 */
export function PasswordEyeToggle({ visible, onToggle, disabled = false, className = '' }) {
  return (
    <button
      className={`u036-eye${visible ? ' is-show' : ''}${className ? ` ${className}` : ''}`}
      type="button"
      disabled={disabled}
      aria-label={visible ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
      aria-pressed={visible}
      onClick={onToggle}
    >
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <g className="u036-lid">
          <path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z" />
        </g>
        <circle className="u036-pupil" cx="12" cy="12" r="3" />
        <path className="u036-slash" d="M4 4l16 16" />
      </svg>
    </button>
  );
}

/**
 * Controlled password input with 4-segment strength meter, animated checklist circles,
 * and animated blinking/opening eye toggle ported from Lucian UX/UI #036.
 */
export default function PasswordStrengthInput({
  id,
  value = '',
  onChange,
  visible,
  onToggleVisible,
  minLength = 8,
  maxLength = 128,
  placeholder = '',
  autoComplete = 'new-password',
  required = false,
  disabled = false,
  ariaInvalid,
  ariaDescribedBy,
  ariaLabelledBy,
  boxClassName = '',
  trailingSlot = null,
}) {
  const autoId = useId();
  const resolvedId = id || `${autoId}-pwd`;
  const rulesId = `${resolvedId}-rules`;
  const [internalVisible, setInternalVisible] = useState(false);

  const isControlledVisibility = typeof visible === 'boolean';
  const isVisible = isControlledVisibility ? visible : internalVisible;
  const toggleVisibility = () => {
    if (disabled) return;
    if (onToggleVisible) onToggleVisible();
    if (!isControlledVisibility) setInternalVisible((prev) => !prev);
  };

  const strength = evaluatePasswordStrength(value, minLength);
  const describedBy = [ariaDescribedBy, rulesId].filter(Boolean).join(' ');

  return (
    <div
      className={`u036${isVisible ? ' is-show' : ''}`}
      style={{ '--lv': strength.color }}
    >
      <div className={`u036-box${boxClassName ? ` ${boxClassName}` : ''}`}>
        <input
          id={resolvedId}
          className="u036-in"
          type={isVisible ? 'text' : 'password'}
          autoComplete={autoComplete}
          minLength={minLength}
          maxLength={maxLength}
          value={value}
          disabled={disabled}
          required={required}
          placeholder={placeholder}
          aria-invalid={ariaInvalid}
          aria-describedby={describedBy}
          aria-labelledby={ariaLabelledBy}
          onChange={(event) => onChange?.(event.target.value)}
        />
        {trailingSlot}
        <PasswordEyeToggle visible={isVisible} onToggle={toggleVisibility} disabled={disabled} />
      </div>

      <div className="u036-meter" aria-hidden="true">
        {[0, 1, 2, 3].map((idx) => (
          <i key={idx} className={idx < strength.level ? 'on' : undefined} />
        ))}
      </div>

      <p className="u036-lv">
        <span>Độ mạnh mật khẩu</span>
        <b className="u036-word" aria-live="polite">
          {strength.label}
        </b>
      </p>

      <ul className="u036-rules" id={rulesId}>
        {strength.rules.map((rule) => (
          <li key={rule.key} className={`u036-r${rule.ok ? ' ok' : ''}`} data-r={rule.key}>
            <i aria-hidden="true">
              <svg viewBox="0 0 20 20">
                <path d="M5.5 10.5l3 3 6-6.5" />
              </svg>
            </i>
            <span>{rule.label}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
