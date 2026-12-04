import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowRight } from 'lucide-react';
import {
  getBookPortalFrameState,
  PORTAL_INTRO_DURATION_MS,
} from './bookPortalTimeline.js';
import {
  computePortalQuoteAnchor,
  selectPortalMediaSpec,
} from './portalMediaConfig.js';
import { QUOTE_DOMAIN_LABELS } from './knowledgeQuotes.js';
import './book-portal-intro.css';

const LANDING_COPY = {
  home: {
    enterLabel: 'Bước vào TutorNearMe',
    finalCaption: 'Bước qua cánh cửa để khám phá TutorNearMe',
  },
  learner: {
    enterLabel: 'Bước vào Cổng Người học',
    finalCaption: 'Bước qua cánh cửa để tìm người thầy đồng hành gần bạn',
  },
  tutor: {
    enterLabel: 'Bước vào Cổng Gia sư',
    finalCaption: 'Bước qua cánh cửa để lan tỏa tri thức cùng TutorNearMe',
  },
};

function canBrowserPlayVp9() {
  if (typeof document === 'undefined') return true;
  const probe = document.createElement('video');
  if (!probe || typeof probe.canPlayType !== 'function') return false;
  return (
    probe.canPlayType('video/webm; codecs="vp9"') !== '' ||
    probe.canPlayType('video/webm') !== ''
  );
}

function getInitialReducedMotion() {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return Boolean(window.matchMedia('(prefers-reduced-motion: reduce)')?.matches);
}

export function BookPortalIntro({
  active,
  quote,
  landingKind = 'home',
  seekMs = null,
  onComplete,
  onRevealChange,
}) {
  const [phase, setPhase] = useState('cover');
  const [prefersReducedMotion, setPrefersReducedMotion] = useState(
    getInitialReducedMotion
  );
  const [mediaFallback, setMediaFallback] = useState(() => !canBrowserPlayVp9());
  const [videoReady, setVideoReady] = useState(false);
  const [mediaSpec, setMediaSpec] = useState(() =>
    typeof window !== 'undefined'
      ? selectPortalMediaSpec(window.innerWidth, window.innerHeight)
      : selectPortalMediaSpec(1440, 900)
  );

  const overlayRef = useRef(null);
  const videoRef = useRef(null);
  const quoteBoxRef = useRef(null);
  const bloomRef = useRef(null);
  const scrimRef = useRef(null);
  const progressBarRef = useRef(null);
  const captionRef = useRef(null);

  const cachedViewportRef = useRef({
    w: typeof window !== 'undefined' ? window.innerWidth : 1440,
    h: typeof window !== 'undefined' ? window.innerHeight : 900,
  });
  const mediaSpecRef = useRef(mediaSpec);
  mediaSpecRef.current = mediaSpec;
  const cachedQuoteHeightRef = useRef(160);
  const lastQuoteVisibleRef = useRef(false);
  const lastBloomOpacityRef = useRef(0);
  const lastScrimOpacityRef = useRef(1);
  const lastCaptionOpacityRef = useRef(-1);
  const completedRef = useRef(false);

  const onCompleteRef = useRef(onComplete);
  const onRevealChangeRef = useRef(onRevealChange);
  onCompleteRef.current = onComplete;
  onRevealChangeRef.current = onRevealChange;

  const completeOnce = useCallback(() => {
    if (completedRef.current) return;
    completedRef.current = true;
    onCompleteRef.current?.();
  }, []);

  useEffect(() => {
    if (!active) return undefined;
    completedRef.current = false;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        completeOnce();
      }
    };
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [active, completeOnce]);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return undefined;
    }
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    setPrefersReducedMotion(Boolean(mq.matches));
    const handleChange = (event) => setPrefersReducedMotion(Boolean(event.matches));
    mq.addEventListener?.('change', handleChange);
    return () => mq.removeEventListener?.('change', handleChange);
  }, []);

  useEffect(() => {
    setVideoReady(false);
  }, [mediaSpec.src, active]);

  useEffect(() => {
    if (!active) return undefined;

    cachedViewportRef.current = {
      w: window.innerWidth || 1440,
      h: window.innerHeight || 900,
    };
    lastQuoteVisibleRef.current = false;
    lastBloomOpacityRef.current = 0;
    lastScrimOpacityRef.current = 1;
    lastCaptionOpacityRef.current = -1;

    let quoteObserver = null;
    if (quoteBoxRef.current) {
      cachedQuoteHeightRef.current = quoteBoxRef.current.offsetHeight || 160;
      if (typeof ResizeObserver === 'function') {
        quoteObserver = new ResizeObserver((entries) => {
          const entry = entries[0];
          if (entry?.contentRect?.height) {
            cachedQuoteHeightRef.current = entry.contentRect.height;
          }
        });
        quoteObserver.observe(quoteBoxRef.current);
      }
    }

    let lastPhase = 'cover';

    const applyDomOverlayState = (elapsedMs) => {
      const reduced = seekMs === null ? prefersReducedMotion : false;
      const frame = getBookPortalFrameState(elapsedMs, reduced);

      if (frame.phase !== lastPhase) {
        lastPhase = frame.phase;
        setPhase(frame.phase);
      }

      if (overlayRef.current) {
        overlayRef.current.style.opacity =
          frame.overlayOpacity < 0.999 ? String(frame.overlayOpacity) : '';
      }

      if (quoteBoxRef.current) {
        const quoteVisible = frame.quoteOpacity > 0.01;
        if (quoteVisible) {
          const { w, h } = cachedViewportRef.current;
          const anchor = computePortalQuoteAnchor(
            w,
            h,
            mediaSpecRef.current,
            cachedQuoteHeightRef.current || 160
          );
          quoteBoxRef.current.style.opacity = String(frame.quoteOpacity);
          quoteBoxRef.current.style.transform = `translate3d(${anchor.x.toFixed(
            1
          )}px, ${(anchor.y + frame.quoteOffsetY).toFixed(
            1
          )}px, 0) translate(-50%, -100%)`;
          if (!lastQuoteVisibleRef.current) {
            quoteBoxRef.current.style.pointerEvents = 'auto';
            lastQuoteVisibleRef.current = true;
          }
        } else if (lastQuoteVisibleRef.current) {
          quoteBoxRef.current.style.opacity = '0';
          quoteBoxRef.current.style.pointerEvents = 'none';
          lastQuoteVisibleRef.current = false;
        }
      }

      if (
        bloomRef.current &&
        (frame.bloomOpacity > 0 || lastBloomOpacityRef.current > 0)
      ) {
        lastBloomOpacityRef.current = frame.bloomOpacity;
        bloomRef.current.style.opacity = String(frame.bloomOpacity);
      }

      if (scrimRef.current) {
        const scrimOp =
          frame.phase === 'portal_enter' || frame.phase === 'complete'
            ? Number(Math.max(0, 1 - frame.bloomOpacity * 2.5).toFixed(3))
            : 1;
        if (scrimOp !== lastScrimOpacityRef.current) {
          lastScrimOpacityRef.current = scrimOp;
          scrimRef.current.style.opacity = String(scrimOp);
        }
      }

      if (progressBarRef.current) {
        progressBarRef.current.style.transform = `scaleX(${frame.progress.toFixed(
          4
        )})`;
      }

      if (captionRef.current) {
        const nextCapOp =
          frame.phase === 'portal_enter' || frame.phase === 'complete'
            ? 0
            : Number((frame.bookOpacity * 0.92).toFixed(3));
        if (nextCapOp !== lastCaptionOpacityRef.current) {
          lastCaptionOpacityRef.current = nextCapOp;
          captionRef.current.style.opacity = String(nextCapOp);
        }
      }

      onRevealChangeRef.current?.(frame.landingRevealProgress);
      return frame.phase;
    };

    const handleResize = () => {
      const nextW = window.innerWidth || 1440;
      const nextH = window.innerHeight || 900;
      cachedViewportRef.current = { w: nextW, h: nextH };
      const nextSpec = selectPortalMediaSpec(nextW, nextH);
      mediaSpecRef.current = nextSpec;
      setMediaSpec((prev) => (prev.id === nextSpec.id ? prev : nextSpec));
      if (seekMs !== null) {
        applyDomOverlayState(seekMs);
      }
    };

    window.addEventListener('resize', handleResize);

    // Deterministic seek preview (?introAt=<ms>)
    if (seekMs !== null) {
      applyDomOverlayState(seekMs);
      const video = videoRef.current;
      const cleanups = [];
      if (video && !mediaFallback) {
        const targetSec = Math.min(
          Math.max(0, seekMs / 1000),
          (PORTAL_INTRO_DURATION_MS - 40) / 1000
        );
        const seekNow = () => {
          try {
            video.pause();
            if (Math.abs(video.currentTime - targetSec) > 0.01) {
              video.currentTime = targetSec;
            }
          } catch {
            setMediaFallback(true);
          }
        };
        const onSeeked = () => setVideoReady(true);
        video.addEventListener('seeked', onSeeked);
        video.addEventListener('loadedmetadata', seekNow);
        video.addEventListener('canplay', seekNow);
        cleanups.push(() => {
          video.removeEventListener('seeked', onSeeked);
          video.removeEventListener('loadedmetadata', seekNow);
          video.removeEventListener('canplay', seekNow);
        });
        if (video.readyState >= 1) {
          seekNow();
        }
      }
      return () => {
        cleanups.forEach((fn) => fn());
        window.removeEventListener('resize', handleResize);
        quoteObserver?.disconnect();
      };
    }

    // Live playback: sync overlay timeline to hardware-decoded <video> time
    // with seamless fallback timer if reduced-motion or video playback is blocked.
    const video = !prefersReducedMotion && !mediaFallback ? videoRef.current : null;
    if (video) {
      const playPromise = video.play?.();
      if (playPromise && typeof playPromise.catch === 'function') {
        playPromise.catch(() => {
          setMediaFallback(true);
        });
      }
    }

    let rafId = 0;
    let startTime = 0;
    let maxElapsedMs = 0;

    const tick = (nowTs) => {
      const now = typeof nowTs === 'number' ? nowTs : performance.now();
      if (!startTime) startTime = now;

      let elapsedMs = now - startTime;
      const activeVideo =
        !prefersReducedMotion && !mediaFallback ? videoRef.current : null;

      if (activeVideo) {
        if (activeVideo.ended) {
          applyDomOverlayState(PORTAL_INTRO_DURATION_MS);
          completeOnce();
          return;
        }
        if (activeVideo.readyState >= 2 && !activeVideo.paused) {
          maxElapsedMs = Math.max(maxElapsedMs, activeVideo.currentTime * 1000);
          elapsedMs = maxElapsedMs;
        } else if (elapsedMs > 2500 && activeVideo.currentTime === 0 && activeVideo.paused) {
          setMediaFallback(true);
          return;
        } else {
          maxElapsedMs = Math.max(maxElapsedMs, Math.min(elapsedMs, 1100));
          elapsedMs = maxElapsedMs;
        }
      }

      const currentPhase = applyDomOverlayState(elapsedMs);
      if (currentPhase === 'complete') {
        completeOnce();
        return;
      }

      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);

    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', handleResize);
      quoteObserver?.disconnect();
    };
  }, [active, seekMs, prefersReducedMotion, mediaFallback, mediaSpec.src, completeOnce]);

  if (!active) return null;

  const copy = LANDING_COPY[landingKind] || LANDING_COPY.home;
  const domainLabel = QUOTE_DOMAIN_LABELS[quote?.domain] || '';
  const showVideo = !prefersReducedMotion && !mediaFallback;
  const portalMode = prefersReducedMotion
    ? 'reduced-motion'
    : mediaFallback
      ? 'poster-fallback'
      : 'cinema-video';

  const phaseCaption =
    phase === 'cover'
      ? 'Chào mừng bạn đến với TutorNearMe...'
      : phase === 'flip'
        ? 'Những trang giấy cổ khẽ lật mở...'
        : phase === 'door_rise'
          ? 'Cánh cửa tri thức huyền ảo đang hiện lên từ trang sách...'
          : copy.finalCaption;

  const canStepIn = phase === 'quote_reveal' || phase === 'portal_enter';
  const posterSrc = showVideo ? mediaSpec.poster : mediaSpec.doorPoster;

  return (
    <div
      ref={overlayRef}
      data-testid="book-intro-overlay"
      data-intro-phase={phase}
      data-quote-id={quote.id}
      data-landing-kind={landingKind}
      data-portal-mode={portalMode}
      data-media-variant={mediaSpec.id}
      role="region"
      aria-label="Hoạt ảnh 3D mở cuốn sách cổ kính và cánh cửa tri thức TutorNearMe"
      className="tnm-book-portal"
    >
      <div
        data-testid="book-portal-canvas-mount"
        className="tnm-book-portal__media-stage"
      >
        <img
          src={posterSrc}
          alt=""
          aria-hidden="true"
          decoding="async"
          className={`tnm-book-portal__poster${
            !showVideo ? ' tnm-book-portal__poster--fallback' : ''
          }`}
        />

        {showVideo && (
          <video
            ref={videoRef}
            key={mediaSpec.src}
            src={mediaSpec.src}
            poster={mediaSpec.poster}
            muted
            playsInline
            autoPlay={seekMs === null}
            preload="auto"
            disablePictureInPicture
            aria-hidden="true"
            onLoadedData={() => setVideoReady(true)}
            onPlaying={() => setVideoReady(true)}
            onEnded={seekMs === null ? completeOnce : undefined}
            onError={() => setMediaFallback(true)}
            className={`tnm-book-portal__video${
              videoReady ? ' tnm-book-portal__video--ready' : ''
            }`}
          />
        )}
      </div>

      <div
        ref={quoteBoxRef}
        data-testid="portal-quote"
        className="tnm-book-portal__quote-anchor"
        style={{
          opacity: 0,
          transform: 'translate3d(50vw, 170px, 0) translate(-50%, -100%)',
        }}
      >
        <div className="tnm-book-portal__quote-card">
          <div aria-hidden="true" className="tnm-book-portal__ornament">
            <span className="tnm-book-portal__ornament-line tnm-book-portal__ornament-line--left" />
            <span className="tnm-book-portal__ornament-diamond" />
            <span className="tnm-book-portal__ornament-line tnm-book-portal__ornament-line--right" />
          </div>

          <blockquote className="tnm-book-portal__quote-text">
            “{quote.text}”
          </blockquote>

          <p className="tnm-book-portal__quote-meta">
            <span>— {quote.author}</span>
            {domainLabel && (
              <>
                <span aria-hidden="true" className="tnm-book-portal__quote-dot">
                  ·
                </span>
                <span className="tnm-book-portal__quote-domain">{domainLabel}</span>
              </>
            )}
          </p>
        </div>
      </div>

      <div ref={scrimRef} aria-hidden="true" className="tnm-book-portal__scrim" />

      <div className="tnm-book-portal__bottom-dock">
        {canStepIn && (
          <button
            type="button"
            onClick={completeOnce}
            className="tnm-book-portal__btn-enter"
          >
            <span>{copy.enterLabel}</span>
            <ArrowRight size={16} aria-hidden="true" />
          </button>
        )}

        <p
          ref={captionRef}
          className="tnm-book-portal__caption"
          style={{ opacity: 0 }}
        >
          {phaseCaption}
        </p>
      </div>

      <div
        ref={bloomRef}
        aria-hidden="true"
        className="tnm-book-portal__bloom"
      />

      <div className="tnm-book-portal__skip-wrap">
        <button
          type="button"
          onClick={completeOnce}
          className="tnm-book-portal__btn-skip"
        >
          Bỏ qua phần mở đầu
        </button>
      </div>

      <div aria-hidden="true" className="tnm-book-portal__progress-track">
        <div ref={progressBarRef} className="tnm-book-portal__progress-fill" />
      </div>
    </div>
  );
}

export default BookPortalIntro;
