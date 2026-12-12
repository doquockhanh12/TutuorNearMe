/**
 * Adaptive Hardware Quality & FPS Watchdog for the 3D Book Portal Intro.
 * Zero DOM/WebGL side effects in pure selection helpers so all branches are unit-testable.
 */

const VALID_TIERS = new Set(['low', 'medium', 'high', 'ultra']);

const LOW_GPU_RE =
  /SwiftShader|llvmpipe|softpipe|Software|Basic Render|Intel.*(HD|UHD|Graphics 4|Graphics 5|Graphics 6)|Mali-4|Mali-T|Mali-G5|Adreno\s*\(TM\)\s*[345]|Adreno\s*\(TM\)\s*61/i;

const MEDIUM_GPU_RE =
  /Intel|Iris|AMD Radeon\(TM\) Graphics|Vega|Apple GPU|Mali|Adreno/i;

export function parsePortalQualityOverride(search = '') {
  if (!search || typeof search !== 'string') return null;
  const params = new URLSearchParams(search);
  const raw = params.get('portalQuality');
  if (!raw) return null;
  const normalized = raw.trim().toLowerCase();
  return VALID_TIERS.has(normalized) ? normalized : null;
}

export function detectPreContextLowPower({
  hardwareConcurrency = 8,
  deviceMemory = 8,
  viewportWidth = 1440,
  saveData = false,
  override = null,
} = {}) {
  if (override === 'high' || override === 'medium' || override === 'ultra') return false;
  if (override === 'low') return true;
  if (saveData) return true;
  if (Number.isFinite(hardwareConcurrency) && hardwareConcurrency > 0 && hardwareConcurrency <= 4) {
    return true;
  }
  if (Number.isFinite(deviceMemory) && deviceMemory > 0 && deviceMemory <= 4) {
    return true;
  }
  if (Number.isFinite(viewportWidth) && viewportWidth > 0 && viewportWidth <= 768) {
    return true;
  }
  return false;
}

export function resolvePortalQualityProfile({
  gpuRenderer = '',
  isSoftwareGl = false,
  hardwareConcurrency = 8,
  deviceMemory = 8,
  viewportWidth = 1440,
  devicePixelRatio = 1,
  saveData = false,
  override = null,
} = {}) {
  const safeDpr = Number.isFinite(devicePixelRatio) && devicePixelRatio > 0 ? devicePixelRatio : 1;
  const normalizedOverride =
    typeof override === 'string' && VALID_TIERS.has(override.trim().toLowerCase())
      ? override.trim().toLowerCase()
      : null;

  let tier = 'high';
  if (normalizedOverride) {
    tier = normalizedOverride;
  } else if (
    isSoftwareGl ||
    LOW_GPU_RE.test(String(gpuRenderer || '')) ||
    Boolean(saveData) ||
    (Number.isFinite(deviceMemory) && deviceMemory > 0 && deviceMemory <= 4) ||
    (Number.isFinite(hardwareConcurrency) && hardwareConcurrency > 0 && hardwareConcurrency <= 4) ||
    (Number.isFinite(viewportWidth) && viewportWidth > 0 && viewportWidth <= 640)
  ) {
    tier = 'low';
  } else if (
    MEDIUM_GPU_RE.test(String(gpuRenderer || '')) ||
    (Number.isFinite(viewportWidth) && viewportWidth > 0 && viewportWidth <= 1024) ||
    (Number.isFinite(hardwareConcurrency) && hardwareConcurrency > 0 && hardwareConcurrency <= 6)
  ) {
    tier = 'medium';
  }

  if (tier === 'ultra') {
    return Object.freeze({
      tier: 'ultra',
      maxPixelRatio: 1,
      antialias: true,
      useEnvironmentMap: true,
      useNormalMaps: true,
      useSimpleMaterials: false,
      photoTexSize: 1536,
      coverTexW: 2048,
      coverTexH: 2760,
      sobelSize: 1024,
      mandalaSize: 1536,
      moteCount: 128,
      archCurveSegments: 32,
      archBevelSegments: 4,
      doorBevelEnabled: true,
      mossIcoDetail: 2,
      leafRatio: 1,
      pageGridSegX: 24,
      useShaderMandala: true,
      useShaderVortex: true,
      maxAnisotropy: 16,
    });
  }

  if (tier === 'low') {
    return Object.freeze({
      tier: 'low',
      maxPixelRatio: isSoftwareGl ? 0.75 : Math.min(safeDpr, 0.9),
      antialias: false,
      useEnvironmentMap: false,
      useNormalMaps: false,
      useSimpleMaterials: true,
      photoTexSize: 384,
      coverTexW: 512,
      coverTexH: 684,
      sobelSize: 0,
      mandalaSize: 256,
      moteCount: 20,
      archCurveSegments: 10,
      archBevelSegments: 0,
      doorBevelEnabled: false,
      mossIcoDetail: 0,
      leafRatio: 0.55,
      pageGridSegX: 8,
      useShaderMandala: false,
      useShaderVortex: false,
      maxAnisotropy: 1,
    });
  }

  if (tier === 'medium') {
    return Object.freeze({
      tier: 'medium',
      maxPixelRatio: Math.min(safeDpr, 1.15),
      antialias: true,
      useEnvironmentMap: true,
      useNormalMaps: true,
      useSimpleMaterials: false,
      photoTexSize: 512,
      coverTexW: 640,
      coverTexH: 860,
      sobelSize: 192,
      mandalaSize: 384,
      moteCount: 36,
      archCurveSegments: 14,
      archBevelSegments: 1,
      doorBevelEnabled: true,
      mossIcoDetail: 1,
      leafRatio: 0.75,
      pageGridSegX: 10,
      useShaderMandala: true,
      useShaderVortex: true,
      maxAnisotropy: 2,
    });
  }

  return Object.freeze({
    tier: 'high',
    maxPixelRatio: Math.min(safeDpr, 1.5),
    antialias: true,
    useEnvironmentMap: true,
    useNormalMaps: true,
    useSimpleMaterials: false,
    photoTexSize: 512,
    coverTexW: 768,
    coverTexH: 1024,
    sobelSize: 256,
    mandalaSize: 512,
    moteCount: 56,
    archCurveSegments: 18,
    archBevelSegments: 2,
    doorBevelEnabled: true,
    mossIcoDetail: 1,
    leafRatio: 1,
    pageGridSegX: 12,
    useShaderMandala: true,
    useShaderVortex: true,
    maxAnisotropy: 4,
  });
}

export function createAdaptiveFrameWatchdog({
  slowFrameThresholdMs = 36,
  sampleWindow = 10,
  onDegrade,
} = {}) {
  const samples = [];
  let lastTs = null;
  let degraded = false;

  return {
    recordFrame(timestampMs) {
      if (degraded || !Number.isFinite(timestampMs)) return false;
      if (lastTs === null) {
        lastTs = timestampMs;
        return false;
      }
      const delta = timestampMs - lastTs;
      lastTs = timestampMs;

      // Ignore tab switches / background throttles or duplicate timestamps
      if (delta <= 0 || delta > 250) return false;

      samples.push(delta);
      if (samples.length > sampleWindow) {
        samples.shift();
      }
      if (samples.length < sampleWindow) return false;

      const avg = samples.reduce((acc, v) => acc + v, 0) / samples.length;
      if (avg > slowFrameThresholdMs) {
        degraded = true;
        onDegrade?.();
        return true;
      }
      return false;
    },
    isDegraded() {
      return degraded;
    },
    reset() {
      samples.length = 0;
      lastTs = null;
      degraded = false;
    },
  };
}
