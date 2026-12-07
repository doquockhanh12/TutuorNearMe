// Lucian UX/UI Prompt #015 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#015
import { useEffect, useLayoutEffect, useRef } from 'react';
import './AuthLucianRadioCards.css';

/**
 * Ported Lucian #015 sliding radio cards adapted for TutorNearMe Auth role & entry pickers.
 * Preserves sliding selection frame, dot spring micro-interaction, and full arrow-key radio navigation.
 */
export default function AuthLucianRadioCards({
  ariaLabel,
  options,
  value,
  onChange,
}) {
  const groupRef = useRef(null);
  const frameRef = useRef(null);
  const optionRefs = useRef([]);
  const mountedRef = useRef(false);

  const syncFrame = (animate = true) => {
    const group = groupRef.current;
    const frame = frameRef.current;
    if (!group || !frame) return;
    const index = Math.max(0, options.findIndex((item) => item.id === value));
    const target = optionRefs.current[index];
    if (!target) {
      frame.style.opacity = '0';
      return;
    }
    if (!animate) frame.style.transition = 'none';
    frame.style.opacity = '1';
    frame.style.top = `${target.offsetTop}px`;
    frame.style.height = `${target.offsetHeight}px`;
    if (!animate) {
      requestAnimationFrame(() => {
        if (frameRef.current) frameRef.current.style.transition = '';
      });
    }
  };

  useLayoutEffect(() => {
    syncFrame(mountedRef.current);
    mountedRef.current = true;
  }, [value, options]);

  useEffect(() => {
    const group = groupRef.current;
    if (!group || typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(() => syncFrame(false));
    observer.observe(group);
    return () => observer.disconnect();
  }, [value, options]);

  const handleKeyDown = (event, index) => {
    const step =
      event.key === 'ArrowDown' || event.key === 'ArrowRight'
        ? 1
        : event.key === 'ArrowUp' || event.key === 'ArrowLeft'
          ? -1
          : 0;
    if (!step || !options.length) return;
    event.preventDefault();
    const nextIndex = (index + step + options.length) % options.length;
    const nextOption = options[nextIndex];
    onChange(nextOption.id);
    optionRefs.current[nextIndex]?.focus();
  };

  return (
    <div className="ux u015">
      <div ref={groupRef} className="u015-grp" role="radiogroup" aria-label={ariaLabel}>
        <span ref={frameRef} className="u015-frame" aria-hidden="true" />
        {options.map((option, index) => {
          const selected = option.id === value;
          const badgeTone = option.badgeTone || 'neutral';
          return (
            <button
              key={option.id}
              ref={(el) => {
                optionRefs.current[index] = el;
              }}
              type="button"
              role="radio"
              aria-checked={selected}
              tabIndex={selected ? 0 : -1}
              className={`u015-opt${option.locked ? ' is-locked' : ''}`}
              data-testid={option.testId}
              onClick={() => onChange(option.id)}
              onKeyDown={(event) => handleKeyDown(event, index)}
            >
              <span className="u015-dot" aria-hidden="true" />
              {option.icon && (
                <span className="u015-ic" aria-hidden="true">
                  {option.icon}
                </span>
              )}
              <span className="u015-txt">
                <span className="u015-title-row">
                  <b>{option.title}</b>
                  {option.badge && (
                    <span className={`u015-badge u015-badge--${badgeTone}`}>
                      {option.badge}
                    </span>
                  )}
                </span>
                <small>{option.description}</small>
              </span>
              {option.meta && <span className="u015-meta">{option.meta}</span>}
            </button>
          );
        })}
      </div>
    </div>
  );
}
