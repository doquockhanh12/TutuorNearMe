// Lucian UX/UI Prompt #444 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#444
import { useRef } from 'react';
import './AuthLucianStepper.css';

/**
 * Ported Lucian #444 horizontal step progress indicator adapted for CreateSecondRolePage.
 * Keeps animated connector fill, check pop on finished steps, ArrowLeft/ArrowRight navigation,
 * and replaces the idle pulse ring with a crisp static ring for accessibility.
 */
export default function AuthLucianStepper({
  ariaLabel = 'Tiến trình tạo vai trò mới',
  steps,
  currentStep,
  onSelectStep,
}) {
  const buttonRefs = useRef([]);

  const handleKeyDown = (event, index) => {
    const delta = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
    if (!delta) return;
    event.preventDefault();
    const nextIndex = Math.max(0, Math.min(steps.length - 1, index + delta));
    if (nextIndex !== currentStep && nextIndex <= currentStep + 1) {
      onSelectStep?.(nextIndex);
      buttonRefs.current[nextIndex]?.focus();
    }
  };

  return (
    <div className="ux u444">
      <ol className="u444-st" aria-label={ariaLabel}>
        {steps.map((label, index) => {
          const isDone = index < currentStep;
          const isCurrent = index === currentStep;
          const canJump = typeof onSelectStep === 'function' && index <= currentStep;
          return (
            <li
              key={label}
              className={`u444-s${isDone ? ' is-done' : ''}${isCurrent ? ' is-cur' : ''}`}
              aria-current={isCurrent ? 'step' : undefined}
            >
              {index > 0 && (
                <span className={`u444-ln${index <= currentStep ? ' is-on' : ''}`} aria-hidden="true">
                  <i />
                </span>
              )}
              <button
                ref={(el) => {
                  buttonRefs.current[index] = el;
                }}
                type="button"
                className="u444-dot"
                disabled={!canJump}
                tabIndex={isCurrent ? 0 : -1}
                aria-label={`${label}${isDone ? ', đã xong' : isCurrent ? ', bước hiện tại' : ''}`}
                onClick={() => canJump && onSelectStep(index)}
                onKeyDown={(event) => handleKeyDown(event, index)}
              >
                <b>{index + 1}</b>
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <path d="m5.5 12.5 4 4 9-9.5" />
                </svg>
              </button>
              <span className="u444-label" aria-hidden="true">
                {label}
              </span>
            </li>
          );
        })}
      </ol>
      <p className="u444-live" role="status">
        {steps[currentStep] || ''}
      </p>
    </div>
  );
}
