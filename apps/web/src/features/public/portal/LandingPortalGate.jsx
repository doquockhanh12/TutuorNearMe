import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { BookPortalIntro } from './BookPortalIntro.jsx';
import {
  getIntroQuoteId,
  getIntroSeekMs,
  hasSeenPortalIntro,
  isExplicitIntroRequest,
  markPortalIntroSeen,
  shouldAutoSkipIntro,
} from './bookPortalTimeline.js';
import { pickNextLandingQuote } from './knowledgeQuotes.js';

/**
 * Wraps each of the 3 public landing pages (/, /learner, /tutor) so the 3D antique
 * book & fairytale portal doorway intro opens seamlessly before revealing the page.
 */
export default function LandingPortalGate({ kind = 'home', children }) {
  const { search, hash, state } = useLocation();
  const explicitIntro = isExplicitIntroRequest(search);
  const initialSkip =
    !explicitIntro &&
    (shouldAutoSkipIntro(search, hash) ||
      Boolean(state?.skipPortalIntro) ||
      hasSeenPortalIntro());
  const initialSeekMs = getIntroSeekMs(search);
  const initialQuoteId = getIntroQuoteId(search);

  const [introActive, setIntroActive] = useState(!initialSkip);
  const [introRunId, setIntroRunId] = useState(0);
  const [introSeekMs, setIntroSeekMs] = useState(initialSeekMs);
  const [activeQuote, setActiveQuote] = useState(() =>
    pickNextLandingQuote({ preferredId: initialQuoteId })
  );

  const shellRef = useRef(null);
  const lastRevealRef = useRef(initialSkip ? 1 : 0);

  useEffect(() => {
    if (introActive || !hash) return undefined;
    const targetId = hash.replace(/^#/, '');
    const timer = window.setTimeout(() => {
      document.getElementById(targetId)?.scrollIntoView({
        behavior: 'smooth',
        block: 'start',
      });
    }, 60);
    return () => window.clearTimeout(timer);
  }, [introActive, hash]);

  useEffect(() => {
    const wantsExplicitIntro = isExplicitIntroRequest(search);
    if (
      !wantsExplicitIntro &&
      (shouldAutoSkipIntro(search, hash) ||
        Boolean(state?.skipPortalIntro) ||
        hasSeenPortalIntro())
    ) {
      setIntroActive(false);
      setIntroSeekMs(null);
      return;
    }
    const nextSeek = getIntroSeekMs(search);
    if (nextSeek !== null) {
      setIntroSeekMs(nextSeek);
      setIntroActive(true);
    }
    const nextQuoteId = getIntroQuoteId(search);
    if (nextQuoteId) {
      setActiveQuote(pickNextLandingQuote({ preferredId: nextQuoteId }));
    }
  }, [search, hash, state]);

  const handleIntroComplete = useCallback(() => {
    markPortalIntroSeen();
    setIntroActive(false);
    setIntroSeekMs(null);
    lastRevealRef.current = 1;
    const el = shellRef.current;
    if (el) {
      el.classList.remove('tnm-portal-shell-hidden');
      el.style.transform = '';
      el.style.opacity = '';
      el.style.willChange = '';
    }
  }, []);

  const handleRevealChange = useCallback((progress) => {
    const el = shellRef.current;
    if (!el) return;
    const clamped = Math.max(0, Math.min(1, Number(progress) || 0));
    if (Math.abs(clamped - lastRevealRef.current) < 0.001) return;
    lastRevealRef.current = clamped;

    if (clamped <= 0.001) {
      el.classList.add('tnm-portal-shell-hidden');
      el.style.willChange = '';
      el.style.transform = '';
      el.style.opacity = '';
      return;
    }

    if (clamped >= 0.999) {
      el.classList.remove('tnm-portal-shell-hidden');
      el.style.transform = '';
      el.style.opacity = '';
      el.style.willChange = '';
      return;
    }

    el.classList.remove('tnm-portal-shell-hidden');
    const scale = 1.02 - clamped * 0.02;
    el.style.willChange = 'transform, opacity';
    el.style.transform = `scale(${scale.toFixed(4)})`;
    el.style.opacity = String(Math.max(0.12, clamped));
  }, []);

  const handleReplayIntro = useCallback(() => {
    lastRevealRef.current = 0;
    setIntroSeekMs(null);
    setActiveQuote((prev) =>
      pickNextLandingQuote({ excludeId: prev?.id || null })
    );
    window.scrollTo({ top: 0, behavior: 'auto' });
    setIntroRunId((count) => count + 1);
    setIntroActive(true);
  }, []);

  return (
    <div
      data-intro-state={introActive ? 'playing' : 'complete'}
      data-portal-landing={kind}
    >
      <BookPortalIntro
        key={`${kind}-${introRunId}`}
        active={introActive}
        quote={activeQuote}
        landingKind={kind}
        seekMs={introSeekMs}
        onComplete={handleIntroComplete}
        onRevealChange={handleRevealChange}
      />

      <div
        ref={shellRef}
        className={introActive ? 'tnm-portal-shell-hidden' : undefined}
        inert={introActive}
      >
        {typeof children === 'function'
          ? children({ introActive, replayIntro: handleReplayIntro })
          : children}
      </div>
    </div>
  );
}
