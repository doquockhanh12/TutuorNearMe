import { useEffect, useId, useRef, useState } from 'react';
import './register-244.css';

const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

export function useRegistrationFeedback(labels, issues, fieldPrefix) {
  const generatedId = useId();
  const prefix = fieldPrefix ?? generatedId;
  const [attempted, setAttempted] = useState(false);
  const [listed, setListed] = useState([]);
  const motion = useRef({ timer: 0, frame: 0, shakes: new Map() });

  useEffect(() => {
    const current = motion.current;
    return () => {
      clearTimeout(current.timer);
      cancelAnimationFrame(current.frame);
      current.shakes.forEach(animation => animation.cancel());
    };
  }, []);

  const id = key => `${prefix}-${key}`;
  const errorId = key => `${id(key)}-error`;
  const goTo = (key, delay = 0) => {
    const current = motion.current;
    clearTimeout(current.timer);
    cancelAnimationFrame(current.frame);
    const input = document.getElementById(id(key));
    if (!input) return;
    if (reducedMotion()) {
      input.focus();
      return;
    }
    current.timer = setTimeout(() => {
      const y0 = window.scrollY;
      const y1 = Math.max(0, y0 + input.getBoundingClientRect().top - 160);
      const start = performance.now();
      const frame = now => {
        if (!input.isConnected) return;
        const t = Math.max(0, Math.min(1, (now - start) / 520));
        window.scrollTo({ top: y0 + (y1 - y0) * (1 - (1 - t) ** 3), behavior: 'instant' });
        if (t < 1) current.frame = requestAnimationFrame(frame);
        else input.focus({ preventScroll: true });
      };
      current.frame = requestAnimationFrame(frame);
    }, delay);
  };

  const validate = () => {
    setAttempted(true);
    const keys = Object.keys(labels).filter(key => issues[key]);
    setListed(keys);
    if (!keys.length) return true;
    if (!reducedMotion()) {
      for (const key of keys) {
        const box = document.getElementById(id(key))?.closest('.register244-box');
        if (!box?.animate) continue;
        motion.current.shakes.get(key)?.cancel();
        motion.current.shakes.set(key, box.animate(
          [0, -5, 5, -5, 5, 0].map(x => ({ transform: `translateX(${x}px)`, easing: 'ease' })),
          { duration: 400 },
        ));
      }
    }
    goTo(keys[0], 200);
    return false;
  };

  return {
    labels, listed: Object.keys(labels).filter(key => listed.includes(key) || attempted && issues[key]), id, errorId, goTo, validate,
    issues: attempted ? issues : {},
    state: key => attempted ? issues[key] ? 'bad' : 'good' : undefined,
    inputProps: key => ({
      id: id(key),
      'aria-invalid': attempted && Boolean(issues[key]) || undefined,
      'aria-describedby': attempted && issues[key] ? errorId(key) : undefined,
    }),
  };
}

export function RegistrationErrorSummary({ feedback }) {
  const { labels, listed, issues, id, goTo } = feedback;
  const count = Object.keys(issues).length;
  return (
    <section className="register244-summary" data-open={count > 0} aria-label="Các mục cần kiểm tra">
      <section>
        <section className="register244-panel" inert={!count}>
          <b role="status"><i aria-hidden="true">!</i>{count} mục cần kiểm tra</b>
          <ul>
            {listed.map(key => (
              <li key={key} data-fixed={!issues[key]}>
                <a href={`#${id(key)}`} onClick={event => { event.preventDefault(); goTo(key); }}>{labels[key]}</a>
              </li>
            ))}
          </ul>
        </section>
      </section>
    </section>
  );
}

export function RegistrationFieldMessage({ message, id }) {
  return (
    <span className="register244-message" aria-hidden={!message}>
      <span><span id={id}>{message || ''}</span></span>
    </span>
  );
}

export function RegistrationFieldTick() {
  return <i className="register244-check" aria-hidden="true" />;
}
