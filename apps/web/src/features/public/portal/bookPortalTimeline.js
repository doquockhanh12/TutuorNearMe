import { parsePortalQualityOverride } from './portalQualityProfile.js';

export const PORTAL_INTRO_DURATION_MS = 8300;
export const PORTAL_REDUCED_MOTION_MS = 1200;
export const DOOR_FULL_EMERGE_MS = 4550;

export { parsePortalQualityOverride };

export function getPortalQualityOverride(search = '') {
  return parsePortalQualityOverride(search);
}

export function clamp01(value) {
  if (Number.isNaN(value)) return 0;
  return Math.max(0, Math.min(1, value));
}

export function lerp(start, end, t) {
  return start + (end - start) * clamp01(t);
}

export function easeOutCubic(t) {
  const c = clamp01(t);
  return 1 - Math.pow(1 - c, 3);
}

export function easeInOutCubic(t) {
  const c = clamp01(t);
  return c < 0.5 ? 4 * c * c * c : 1 - Math.pow(-2 * c + 2, 3) / 2;
}

export function easeOutQuart(t) {
  const c = clamp01(t);
  return 1 - Math.pow(1 - c, 4);
}

export function easeInOutSine(t) {
  const c = clamp01(t);
  return -(Math.cos(Math.PI * c) - 1) / 2;
}

export function segmentProgress(elapsedMs, startMs, endMs) {
  if (endMs <= startMs) return elapsedMs >= endMs ? 1 : 0;
  return clamp01((elapsedMs - startMs) / (endMs - startMs));
}

export const PORTAL_INTRO_SEEN_KEY = 'tnm_portal_intro_seen';

let memoryPortalIntroSeen = false;

function resolveSessionStorage() {
  if (typeof window !== 'undefined' && window.sessionStorage) {
    return window.sessionStorage;
  }
  return null;
}

export function hasSeenPortalIntro(explicitStorage) {
  if (explicitStorage) {
    try {
      return explicitStorage.getItem(PORTAL_INTRO_SEEN_KEY) === '1';
    } catch {
      return false;
    }
  }
  if (memoryPortalIntroSeen) return true;
  try {
    return resolveSessionStorage()?.getItem(PORTAL_INTRO_SEEN_KEY) === '1';
  } catch {
    return false;
  }
}

export function markPortalIntroSeen(explicitStorage) {
  if (explicitStorage) {
    try {
      explicitStorage.setItem(PORTAL_INTRO_SEEN_KEY, '1');
    } catch {
      // Ignore storage quota/security errors.
    }
    return;
  }
  memoryPortalIntroSeen = true;
  try {
    resolveSessionStorage()?.setItem(PORTAL_INTRO_SEEN_KEY, '1');
  } catch {
    // Ignore storage quota/security errors; memory flag still protects the tab.
  }
}

export function resetPortalIntroSeen(explicitStorage) {
  if (explicitStorage) {
    try {
      explicitStorage.removeItem(PORTAL_INTRO_SEEN_KEY);
    } catch {
      // Ignore storage errors.
    }
    return;
  }
  memoryPortalIntroSeen = false;
  try {
    resolveSessionStorage()?.removeItem(PORTAL_INTRO_SEEN_KEY);
  } catch {
    // Ignore storage errors.
  }
}

export function isExplicitIntroRequest(search = '') {
  if (getIntroSeekMs(search) !== null) return true;
  const params = new URLSearchParams(search);
  return params.get('replayIntro') === '1';
}

/**
 * Checks URL query parameters (?autostart=1 / ?skipIntro=1) or section hash (#...).
 * Explicit intro requests (?introAt=<ms> or ?replayIntro=1) always play.
 */
export function shouldAutoSkipIntro(search = '', hash = '') {
  if (isExplicitIntroRequest(search)) return false;
  const params = new URLSearchParams(search);
  if (params.get('autostart') === '1' || params.get('skipIntro') === '1') {
    return true;
  }
  if (typeof hash === 'string' && hash.trim().length > 0) {
    return true;
  }
  return false;
}

/**
 * Optional deterministic seek timestamp via ?introAt=<ms> for inspection.
 */
export function getIntroSeekMs(search = '') {
  const params = new URLSearchParams(search);
  const raw = params.get('introAt');
  if (raw === null || raw.trim() === '') return null;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed < 0) return null;
  return parsed;
}

/**
 * Optional deterministic quote selector via ?quoteId=<id>.
 */
export function getIntroQuoteId(search = '') {
  const params = new URLSearchParams(search);
  const raw = params.get('quoteId');
  return raw && raw.trim() ? raw.trim() : null;
}

/**
 * Deterministic 3D choreography calculator for the enchanted antique book & fairytale portal door intro.
 *
 * Pacing (8,300ms total — crisp & responsive while keeping ~2.9s comfortable quote-reading time):
 *  - cover        (0     - 1150ms) : Antique embossed leather cover & spine held in hand.
 *  - flip         (1150  - 2250ms) : Cover opens & 3 weathered aged-parchment pages turn smoothly.
 *  - door_rise    (2250  - 4550ms) : Celestial magic circle expands while the carved doorway levitates upright.
 *  - quote_reveal (4550  - 7450ms) : Double carved doors swing open revealing the golden vortex + famous quote above arch.
 *  - portal_enter (7450  - 8300ms) : Smooth glide through the glowing portal into the landing page.
 *  - complete     (>= 8300ms)      : Intro finished & unmounted.
 */
export function getBookPortalFrameState(elapsedMs, reducedMotion = false) {
  const clampedMs = Math.max(0, elapsedMs);

  if (reducedMotion) {
    const progress = clamp01(clampedMs / PORTAL_REDUCED_MOTION_MS);
    if (progress >= 1) {
      return {
        phase: 'complete',
        progress: 1,
        bookOpacity: 0,
        bookOffsetX: 0,
        bookTiltX: 0,
        bookSwayY: 0,
        coverOpenAngle: Math.PI,
        pageFlipProgress: [1, 1, 1],
        spineGlow: 0,
        magicCircleIntensity: 0,
        magicCircleScale: 1.2,
        lightBeamIntensity: 0,
        emergenceRingIntensity: 0,
        doorRiseProgress: 1,
        doorLeafAngle: 1.08,
        portalRadiance: 1,
        quoteOpacity: 0,
        quoteOffsetY: 0,
        cameraPos: { x: 0, y: 1.72, z: 0.55 },
        cameraTarget: { x: 0, y: 1.72, z: -1.5 },
        bloomOpacity: 0,
        overlayOpacity: 0,
        landingRevealProgress: 1,
      };
    }

    const fadeOut = easeInOutCubic(
      segmentProgress(clampedMs, 700, PORTAL_REDUCED_MOTION_MS)
    );
    return {
      phase: clampedMs < 700 ? 'quote_reveal' : 'portal_enter',
      progress,
      bookOpacity: 1 - fadeOut,
      bookOffsetX: 0,
      bookTiltX: 0,
      bookSwayY: 0,
      coverOpenAngle: Math.PI,
      pageFlipProgress: [1, 1, 1],
      spineGlow: 0.65,
      magicCircleIntensity: 0,
      magicCircleScale: 1.2,
      lightBeamIntensity: 0.72,
      emergenceRingIntensity: 0,
      doorRiseProgress: 1,
      doorLeafAngle: 1.06,
      portalRadiance: 1,
      quoteOpacity: 1 - fadeOut,
      quoteOffsetY: 0,
      cameraPos: { x: 0, y: 2.15, z: 7.75 },
      cameraTarget: { x: 0, y: 2.02, z: -0.05 },
      bloomOpacity: Math.sin(progress * Math.PI) * 0.75,
      overlayOpacity: 1 - fadeOut,
      landingRevealProgress: fadeOut,
    };
  }

  if (clampedMs >= PORTAL_INTRO_DURATION_MS) {
    return {
      phase: 'complete',
      progress: 1,
      bookOpacity: 0,
      bookOffsetX: 0,
      bookTiltX: 0,
      bookSwayY: 0,
      coverOpenAngle: Math.PI,
      pageFlipProgress: [1, 1, 1],
      spineGlow: 0.5,
      magicCircleIntensity: 0,
      magicCircleScale: 1.25,
      lightBeamIntensity: 1,
      emergenceRingIntensity: 0,
      doorRiseProgress: 1,
      doorLeafAngle: 1.08,
      portalRadiance: 1,
      quoteOpacity: 0,
      quoteOffsetY: 0,
      cameraPos: { x: 0, y: 1.72, z: 0.55 },
      cameraTarget: { x: 0, y: 1.72, z: -1.5 },
      bloomOpacity: 0,
      overlayOpacity: 0,
      landingRevealProgress: 1,
    };
  }

  const progress = clamp01(clampedMs / PORTAL_INTRO_DURATION_MS);

  let phase = 'cover';
  if (clampedMs >= 7450) {
    phase = 'portal_enter';
  } else if (clampedMs >= DOOR_FULL_EMERGE_MS) {
    phase = 'quote_reveal';
  } else if (clampedMs >= 2250) {
    phase = 'door_rise';
  } else if (clampedMs >= 1150) {
    phase = 'flip';
  }

  const bookOpacity = easeOutCubic(segmentProgress(clampedMs, 0, 320));
  const openCenterT = easeInOutCubic(segmentProgress(clampedMs, 1150, 1850));
  const bookOffsetX = lerp(-1.05, 0, openCenterT);

  const flattenT = easeInOutCubic(segmentProgress(clampedMs, 1150, 2450));
  const doorFrameT = easeInOutCubic(segmentProgress(clampedMs, 2300, 4450));
  const bookTiltX = lerp(0.3, 0, flattenT);
  const bookSwayY =
    lerp(0.18, 0, openCenterT) +
    Math.sin((clampedMs / 1000) * 0.85) * 0.018 * (1 - flattenT);

  const coverT = easeInOutCubic(segmentProgress(clampedMs, 1150, 1750));
  const coverOpenAngle = lerp(0, Math.PI, coverT);

  const page1 = easeInOutCubic(segmentProgress(clampedMs, 1350, 1820));
  const page2 = easeInOutCubic(segmentProgress(clampedMs, 1560, 2030));
  const page3 = easeInOutCubic(segmentProgress(clampedMs, 1760, 2240));

  const spineGlow = clamp01(
    easeOutCubic(segmentProgress(clampedMs, 2150, 2950)) * 0.72 +
      easeInOutSine(segmentProgress(clampedMs, 4400, 5300)) * 0.28
  );

  const magicExpandT = segmentProgress(clampedMs, 2200, DOOR_FULL_EMERGE_MS);
  const magicCircleScale = lerp(0.18, 1.32, easeInOutSine(magicExpandT));
  const magicFadeIn = easeOutCubic(segmentProgress(clampedMs, 2200, 2700));
  const magicFadeOut = easeInOutCubic(
    segmentProgress(clampedMs, 3900, DOOR_FULL_EMERGE_MS)
  );
  const magicCircleIntensity =
    clampedMs >= DOOR_FULL_EMERGE_MS
      ? 0
      : clamp01(magicFadeIn * (1 - magicFadeOut));

  const beamSurge = easeOutCubic(segmentProgress(clampedMs, 2350, 3400)) * 0.68;
  const beamOpenBoost =
    easeInOutSine(segmentProgress(clampedMs, 4450, 5400)) * 0.32;
  const lightBeamIntensity = clamp01(beamSurge + beamOpenBoost);

  const rawRise = segmentProgress(clampedMs, 2500, DOOR_FULL_EMERGE_MS);
  const doorRiseProgress = rawRise > 0 ? easeInOutSine(rawRise) : 0;

  const ringIgnite = easeOutCubic(segmentProgress(clampedMs, 2350, 2900));
  const ringVanish = easeInOutCubic(
    segmentProgress(clampedMs, 3900, DOOR_FULL_EMERGE_MS)
  );
  const emergenceRingIntensity =
    clampedMs >= DOOR_FULL_EMERGE_MS
      ? 0
      : clamp01(ringIgnite * (1 - ringVanish));

  const leafOpenT = easeInOutCubic(segmentProgress(clampedMs, 4450, 5350));
  const doorLeafAngle = lerp(0, 1.08, leafOpenT);
  const portalRadiance = easeOutCubic(segmentProgress(clampedMs, 4250, 5400));

  const quoteIn = easeOutCubic(segmentProgress(clampedMs, 4650, 5150));
  const quoteOut = easeInOutCubic(segmentProgress(clampedMs, 7150, 7600));
  const quoteOpacity = clamp01(quoteIn * (1 - quoteOut));
  const quoteOffsetY = lerp(14, 0, quoteIn);

  const coverDriftT = easeInOutCubic(segmentProgress(clampedMs, 0, 2250));
  const baseCamX = lerp(-0.78, 0.0, coverDriftT);
  const baseCamY = lerp(4.05, 4.45, coverDriftT);
  const baseCamZ = lerp(3.45, 3.85, coverDriftT);
  const baseTargetY = lerp(0.06, 0.0, coverDriftT);

  const orbitArc = Math.sin(doorFrameT * Math.PI) * 0.34;
  const breathDrift =
    Math.sin(segmentProgress(clampedMs, 4450, 7450) * Math.PI) * 0.16;

  const framedCamX = lerp(baseCamX, 0.0, doorFrameT) + orbitArc;
  const framedCamY = lerp(baseCamY, 2.15, doorFrameT) - breathDrift * 0.06;
  const framedCamZ = lerp(baseCamZ, 7.75, doorFrameT) - breathDrift * 0.28;
  const framedTargetY = lerp(baseTargetY, 2.02, doorFrameT);
  const framedTargetZ = lerp(0.0, -0.05, doorFrameT);

  const enterT = easeInOutCubic(segmentProgress(clampedMs, 7450, 8200));
  const cameraPos = {
    x: lerp(framedCamX, 0.0, enterT),
    y: lerp(framedCamY, 1.72, enterT),
    z: lerp(framedCamZ, 0.55, enterT),
  };
  const cameraTarget = {
    x: 0,
    y: lerp(framedTargetY, 1.72, enterT),
    z: lerp(framedTargetZ, -1.5, enterT),
  };

  const bloomOpacity = easeInOutCubic(segmentProgress(clampedMs, 7550, 8050));
  const overlayFade = easeInOutCubic(
    segmentProgress(clampedMs, 7880, PORTAL_INTRO_DURATION_MS)
  );
  const overlayOpacity = 1 - overlayFade;
  const landingRevealProgress = easeOutCubic(
    segmentProgress(clampedMs, 7800, PORTAL_INTRO_DURATION_MS)
  );

  return {
    phase,
    progress,
    bookOpacity,
    bookOffsetX,
    bookTiltX,
    bookSwayY,
    coverOpenAngle,
    pageFlipProgress: [page1, page2, page3],
    spineGlow,
    magicCircleIntensity,
    magicCircleScale,
    lightBeamIntensity,
    emergenceRingIntensity,
    doorRiseProgress,
    doorLeafAngle,
    portalRadiance,
    quoteOpacity,
    quoteOffsetY,
    cameraPos,
    cameraTarget,
    bloomOpacity,
    overlayOpacity,
    landingRevealProgress,
  };
}
