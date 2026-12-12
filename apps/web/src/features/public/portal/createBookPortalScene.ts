import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import antiqueCoverUrl from './assets/antique_book_cover_1795475694244.jpg';
import antiqueParchmentUrl from './assets/antique_parchment_vellum_1795567178110.jpg';
import mossyWoodPlanksUrl from './assets/mossy_ancient_wood_planks_1795722458036.jpg';
import carvedWoodReliefUrl from './assets/carved_antique_wood_relief_1795722458972.jpg';
import mossyStoneArchUrl from './assets/mossy_ancient_stone_arch_1795722459253.jpg';
import {
  detectPreContextLowPower,
  resolvePortalQualityProfile,
} from './portalQualityProfile.js';

export interface Vec3Tuple {
  x: number;
  y: number;
  z: number;
}

export interface BookPortalFrameState {
  phase: string;
  progress: number;
  bookOpacity: number;
  bookOffsetX: number;
  bookTiltX: number;
  bookSwayY: number;
  coverOpenAngle: number;
  pageFlipProgress: [number, number, number];
  spineGlow: number;
  magicCircleIntensity: number;
  magicCircleScale: number;
  lightBeamIntensity: number;
  emergenceRingIntensity: number;
  doorRiseProgress: number;
  doorLeafAngle: number;
  portalRadiance: number;
  quoteOpacity: number;
  quoteOffsetY: number;
  cameraPos: Vec3Tuple;
  cameraTarget: Vec3Tuple;
  bloomOpacity: number;
  overlayOpacity: number;
  landingRevealProgress: number;
}

export interface QuoteAnchorPosition {
  x: number;
  y: number;
  visible: boolean;
}

export type PortalQualityTier = 'low' | 'medium' | 'high' | 'ultra';

export interface BookPortalSceneOptions {
  qualityOverride?: PortalQualityTier | null;
  onTextureUpdated?: () => void;
  preserveDrawingBuffer?: boolean;
  fov?: number;
}

export interface BookPortalSceneStats {
  tier: PortalQualityTier;
  drawCalls: number;
  triangles: number;
  pixelRatio: number;
  activeMotes: number;
}

export interface BookPortalSceneController {
  renderFrame: (
    frame: BookPortalFrameState,
    elapsedSec: number
  ) => QuoteAnchorPosition;
  resize: (width: number, height: number) => void;
  /** Resolves right after the cover cartouche & initial scene shaders are ready */
  coverReady: Promise<void>;
  /** Resolves once all doorway/parchment textures have finished decoding & upgrading */
  ready: Promise<void>;
  isSoftwareGl: boolean;
  qualityTier: PortalQualityTier;
  stepDownQuality: () => void;
  getStats: () => BookPortalSceneStats;
  dispose: () => void;
}

const PAGE_W = 2.02;
const PAGE_H = 2.74;
const COVER_W = 2.16;
const COVER_H = 2.9;
const COVER_T = 0.06;
const STACK_H = 0.22;

const DOOR_INNER_HALF_W = 0.8;
const DOOR_STRAIGHT_H = 1.92;
const DOOR_APEX_H = 2.92;
const DOOR_TOTAL_H = DOOR_APEX_H + 0.56;

// ============================================================================
// SESSION-LEVEL CPU ASSET CACHES (Zero redundant decode / Sobel across replays)
// ============================================================================
const decodedImageCache = new Map<string, Promise<HTMLImageElement | null>>();
const photoSetCache = new Map<
  string,
  {
    diffCanvas: HTMLCanvasElement;
    normalCanvas: HTMLCanvasElement | null;
    roughCanvas: HTMLCanvasElement | null;
    upgraded: boolean;
    promise: Promise<void> | null;
  }
>();
const coverCanvasCache = new Map<
  string,
  {
    diffCanvas: HTMLCanvasElement;
    normalCanvas: HTMLCanvasElement | null;
    roughCanvas: HTMLCanvasElement | null;
    upgraded: boolean;
    promise: Promise<void> | null;
  }
>();
const proceduralCanvasCache = new Map<string, unknown>();

function nextFrameYield(): Promise<void> {
  if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
    return new Promise((resolve) => window.requestAnimationFrame(() => resolve()));
  }
  return new Promise((resolve) => setTimeout(resolve, 16));
}

function loadDecodedImage(src: string): Promise<HTMLImageElement | null> {
  const existing = decodedImageCache.get(src);
  if (existing) return existing;

  const promise = new Promise<HTMLImageElement | null>((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      if (typeof img.decode === 'function') {
        img
          .decode()
          .then(() => resolve(img))
          .catch(() => resolve(img));
      } else {
        resolve(img);
      }
    };
    img.onerror = () => resolve(null);
    img.src = src;
  });
  decodedImageCache.set(src, promise);
  return promise;
}

function hash2(x: number, y: number): number {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

function valueNoise2D(x: number, y: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const a = hash2(ix, iy);
  const b = hash2(ix + 1, iy);
  const c = hash2(ix, iy + 1);
  const d = hash2(ix + 1, iy + 1);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}

function fbm2D(x: number, y: number, octaves = 3): number {
  let value = 0;
  let amp = 0.5;
  let freq = 1;
  for (let i = 0; i < octaves; i += 1) {
    value += amp * valueNoise2D(x * freq, y * freq);
    freq *= 2.02;
    amp *= 0.5;
  }
  return value;
}

function createNormalMapCanvasFromHeightfield(
  heights: Float32Array,
  w: number,
  h: number,
  strength: number,
  wrap = true
): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  const out = ctx.createImageData(w, h);
  const data = out.data;

  const sample = (x: number, y: number): number => {
    const sx = wrap ? ((x % w) + w) % w : Math.max(0, Math.min(w - 1, x));
    const sy = wrap ? ((y % h) + h) % h : Math.max(0, Math.min(h - 1, y));
    return heights[sy * w + sx];
  };

  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const tl = sample(x - 1, y - 1);
      const t = sample(x, y - 1);
      const tr = sample(x + 1, y - 1);
      const l = sample(x - 1, y);
      const r = sample(x + 1, y);
      const bl = sample(x - 1, y + 1);
      const b = sample(x, y + 1);
      const br = sample(x + 1, y + 1);

      const dX = tr + 2 * r + br - (tl + 2 * l + bl);
      const dY = bl + 2 * b + br - (tl + 2 * t + tr);

      let nx = -dX * strength;
      let ny = -dY * strength;
      let nz = 1.0;
      const len = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1;
      nx /= len;
      ny /= len;
      nz /= len;

      const idx = (y * w + x) * 4;
      data[idx] = Math.round((nx * 0.5 + 0.5) * 255);
      data[idx + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      data[idx + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      data[idx + 3] = 255;
    }
  }

  ctx.putImageData(out, 0, 0);
  return canvas;
}

function populateSobelNormalAndRoughness(
  sourceCanvas: HTMLCanvasElement,
  normalCanvas: HTMLCanvasElement,
  roughCanvas: HTMLCanvasElement,
  strength: number,
  mode: 'parchment' | 'leather' | 'mossy_wood' | 'mossy_stone'
): void {
  const w = normalCanvas.width;
  const h = normalCanvas.height;
  const nCtx = normalCanvas.getContext('2d', { willReadFrequently: true })!;
  const rCtx = roughCanvas.getContext('2d')!;

  nCtx.drawImage(sourceCanvas, 0, 0, w, h);
  const src = nCtx.getImageData(0, 0, w, h).data;
  const heights = new Float32Array(w * h);
  const roughImg = rCtx.createImageData(w, h);
  const rOut = roughImg.data;

  for (let i = 0; i < w * h; i += 1) {
    const idx = i * 4;
    const red = src[idx];
    const green = src[idx + 1];
    const blue = src[idx + 2];
    const lum = (0.299 * red + 0.587 * green + 0.114 * blue) / 255;
    heights[i] = lum;

    const warmth = (red - blue) / 255;
    const isGold = lum > 0.36 && warmth > 0.16;
    const isMoss = green > red * 1.07 && green > blue * 1.12;
    let rVal = 215;

    if (mode === 'parchment') {
      rVal = isGold ? 168 : Math.round(216 + (1 - lum) * 34);
    } else if (mode === 'leather') {
      rVal = isGold ? 96 : Math.round(188 + (1 - lum) * 55);
    } else if (mode === 'mossy_wood') {
      rVal = isMoss ? 244 : isGold ? 162 : Math.round(202 + (1 - lum) * 44);
    } else {
      rVal = isMoss ? 246 : Math.round(210 + (1 - lum) * 40);
    }

    const clamped = Math.max(70, Math.min(252, rVal));
    rOut[idx] = clamped;
    rOut[idx + 1] = clamped;
    rOut[idx + 2] = clamped;
    rOut[idx + 3] = 255;
  }

  rCtx.putImageData(roughImg, 0, 0);

  const normImg = nCtx.createImageData(w, h);
  const nOut = normImg.data;
  const sample = (x: number, y: number) =>
    heights[Math.max(0, Math.min(h - 1, y)) * w + Math.max(0, Math.min(w - 1, x))];

  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const tl = sample(x - 1, y - 1);
      const t = sample(x, y - 1);
      const tr = sample(x + 1, y - 1);
      const l = sample(x - 1, y);
      const r = sample(x + 1, y);
      const bl = sample(x - 1, y + 1);
      const b = sample(x, y + 1);
      const br = sample(x + 1, y + 1);

      const dX = tr + 2 * r + br - (tl + 2 * l + bl);
      const dY = bl + 2 * b + br - (tl + 2 * t + tr);
      let nx = -dX * strength;
      let ny = -dY * strength;
      let nz = 1.0;
      const len = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1;
      nx /= len;
      ny /= len;
      nz /= len;

      const idx = (y * w + x) * 4;
      nOut[idx] = Math.round((nx * 0.5 + 0.5) * 255);
      nOut[idx + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      nOut[idx + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      nOut[idx + 3] = 255;
    }
  }
  nCtx.putImageData(normImg, 0, 0);
}

function wrapCanvasAsTexture(
  canvas: HTMLCanvasElement,
  isColor: boolean,
  maxAnisotropy: number,
  wrap = false,
  repeatX = 1,
  repeatY = 1
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  if (wrap) {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
  }
  if (repeatX !== 1 || repeatY !== 1) {
    tex.repeat.set(repeatX, repeatY);
  }
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}

interface PBRTextureBundle {
  map: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture | null;
  roughnessMap: THREE.CanvasTexture | null;
  ready: Promise<void>;
}

/**
 * Loads an antique doorway texture once, caches its resized Canvas2D + optional Sobel normal/roughness
 * at module scope, and staggers Sobel generation across animation frames to keep FPS smooth.
 */
function createPhotoBackedPBRTextureSet(
  imgUrl: string,
  fallbackHex: string,
  texSize: number,
  sobelSize: number,
  maxAnisotropy: number,
  normalStrength: number,
  mode: 'mossy_wood' | 'mossy_stone',
  staggerFrames: number,
  isDisposed: () => boolean
): PBRTextureBundle {
  const key = `${imgUrl}|${texSize}|${sobelSize}|${mode}`;
  let cached = photoSetCache.get(key);

  if (!cached) {
    const diffCanvas = document.createElement('canvas');
    diffCanvas.width = texSize;
    diffCanvas.height = texSize;
    const ctx = diffCanvas.getContext('2d')!;
    ctx.fillStyle = fallbackHex;
    ctx.fillRect(0, 0, texSize, texSize);

    const normalCanvas =
      sobelSize > 0 ? document.createElement('canvas') : null;
    if (normalCanvas) {
      normalCanvas.width = sobelSize;
      normalCanvas.height = sobelSize;
      const nCtx = normalCanvas.getContext('2d')!;
      nCtx.fillStyle = 'rgb(128,128,255)';
      nCtx.fillRect(0, 0, sobelSize, sobelSize);
    }

    const roughCanvas =
      sobelSize > 0 ? document.createElement('canvas') : null;
    if (roughCanvas) {
      roughCanvas.width = sobelSize;
      roughCanvas.height = sobelSize;
      const rCtx = roughCanvas.getContext('2d')!;
      rCtx.fillStyle = 'rgb(218,218,218)';
      rCtx.fillRect(0, 0, sobelSize, sobelSize);
    }

    cached = {
      diffCanvas,
      normalCanvas,
      roughCanvas,
      upgraded: false,
      promise: null,
    };
    photoSetCache.set(key, cached);
  }

  const map = wrapCanvasAsTexture(cached.diffCanvas, true, maxAnisotropy, true);
  const normalMap = cached.normalCanvas
    ? wrapCanvasAsTexture(cached.normalCanvas, false, maxAnisotropy, true)
    : null;
  const roughnessMap = cached.roughCanvas
    ? wrapCanvasAsTexture(cached.roughCanvas, false, maxAnisotropy, true)
    : null;

  if (cached.upgraded) {
    return { map, normalMap, roughnessMap, ready: Promise.resolve() };
  }

  if (!cached.promise) {
    const entry = cached;
    entry.promise = loadDecodedImage(imgUrl).then(async (img) => {
      if (!img) {
        entry.upgraded = true;
        return;
      }
      for (let f = 0; f < staggerFrames; f += 1) {
        await nextFrameYield();
      }
      const ctx = entry.diffCanvas.getContext('2d')!;
      ctx.clearRect(0, 0, entry.diffCanvas.width, entry.diffCanvas.height);
      ctx.drawImage(img, 0, 0, entry.diffCanvas.width, entry.diffCanvas.height);

      if (entry.normalCanvas && entry.roughCanvas) {
        await nextFrameYield();
        populateSobelNormalAndRoughness(
          entry.diffCanvas,
          entry.normalCanvas,
          entry.roughCanvas,
          normalStrength,
          mode
        );
      }
      entry.upgraded = true;
    });
  }

  const ready = cached.promise.then(() => {
    if (isDisposed()) return;
    map.needsUpdate = true;
    if (normalMap) normalMap.needsUpdate = true;
    if (roughnessMap) roughnessMap.needsUpdate = true;
  });

  return { map, normalMap, roughnessMap, ready };
}

function getOrCreateCachedEntry<T>(key: string, factory: () => T): T {
  if (proceduralCanvasCache.has(key)) {
    return proceduralCanvasCache.get(key) as T;
  }
  const built = factory();
  proceduralCanvasCache.set(key, built);
  return built;
}

/**
 * Lightweight Hammered Metal normal & roughness maps (128x128 cached at module scope).
 */
function createHammeredMetalPBR(maxAnisotropy: number): {
  normalMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
} {
  const cached = getOrCreateCachedEntry('metal-pbr-128', () => {
    const size = 128;
    const heights = new Float32Array(size * size);
    const rCanvas = document.createElement('canvas');
    rCanvas.width = size;
    rCanvas.height = size;
    const rCtx = rCanvas.getContext('2d')!;
    const roughImg = rCtx.createImageData(size, size);
    const rData = roughImg.data;

    for (let y = 0; y < size; y += 1) {
      const ny = y / size;
      for (let x = 0; x < size; x += 1) {
        const nx = x / size;
        const hammer = fbm2D(nx * 12, ny * 12, 3);
        const micro = hash2(x, y) * 0.22;
        const h = hammer * 0.78 + micro;
        heights[y * size + x] = h;

        const rVal = Math.round(78 + (1 - h) * 84);
        const idx = (y * size + x) * 4;
        rData[idx] = rVal;
        rData[idx + 1] = rVal;
        rData[idx + 2] = rVal;
        rData[idx + 3] = 255;
      }
    }
    rCtx.putImageData(roughImg, 0, 0);
    const nCanvas = createNormalMapCanvasFromHeightfield(heights, size, size, 2.9, true);
    return { nCanvas, rCanvas };
  });

  return {
    normalMap: wrapCanvasAsTexture(cached.nCanvas, false, maxAnisotropy, true, 3, 3),
    roughnessMap: wrapCanvasAsTexture(cached.rCanvas, false, maxAnisotropy, true, 3, 3),
  };
}

/**
 * Fast Canvas2D-pattern Pebbled Leather Spine PBR (256x512, cached at module scope).
 * Eliminates the old 1.05M-pixel synchronous JS fBm loops at startup.
 */
function createAntiqueLeatherSpinePBR(
  maxAnisotropy: number,
  includeGoldPanels: boolean,
  withNormalMaps: boolean
): {
  map: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture | null;
  roughnessMap: THREE.CanvasTexture | null;
} {
  const key = `spine-leather-256-${includeGoldPanels}-${withNormalMaps}`;
  const cached = getOrCreateCachedEntry(key, () => {
    const width = 256;
    const height = 512;

    // Tiny 64x64 procedural leather grain tile tiled cleanly with CanvasPattern
    const tile = getOrCreateCachedEntry('leather-pebble-tile-64', () => {
      const tCanvas = document.createElement('canvas');
      tCanvas.width = 64;
      tCanvas.height = 64;
      const tCtx = tCanvas.getContext('2d')!;
      const imgData = tCtx.createImageData(64, 64);
      const d = imgData.data;
      for (let y = 0; y < 64; y += 1) {
        for (let x = 0; x < 64; x += 1) {
          const pebble = fbm2D((x / 64) * 14, (y / 64) * 14, 3);
          const crack = pebble < 0.25 ? 0.65 : 1.0;
          const idx = (y * 64 + x) * 4;
          d[idx] = Math.min(255, Math.round((30 + pebble * 42) * crack));
          d[idx + 1] = Math.min(255, Math.round((18 + pebble * 26) * crack));
          d[idx + 2] = Math.min(255, Math.round((11 + pebble * 15) * crack));
          d[idx + 3] = 255;
        }
      }
      tCtx.putImageData(imgData, 0, 0);
      return tCanvas;
    });

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d')!;
    const pattern = ctx.createPattern(tile, 'repeat');
    if (pattern) {
      ctx.fillStyle = pattern;
      ctx.fillRect(0, 0, width, height);
    } else {
      ctx.fillStyle = '#28180F';
      ctx.fillRect(0, 0, width, height);
    }

    // Subtle vertical hinge-rub shading
    const rub = ctx.createLinearGradient(0, 0, width, 0);
    rub.addColorStop(0, 'rgba(218, 174, 92, 0.08)');
    rub.addColorStop(0.5, 'rgba(0, 0, 0, 0.14)');
    rub.addColorStop(1, 'rgba(218, 174, 92, 0.08)');
    ctx.fillStyle = rub;
    ctx.fillRect(0, 0, width, height);

    if (includeGoldPanels) {
      ctx.save();
      const goldGrad = ctx.createLinearGradient(0, 0, width, height);
      goldGrad.addColorStop(0, '#E9C46C');
      goldGrad.addColorStop(0.35, '#B6832E');
      goldGrad.addColorStop(0.7, '#F0D082');
      goldGrad.addColorStop(1, '#996A22');

      const compartmentCount = 5;
      const marginY = 22;
      const usableH = height - marginY * 2;
      const panelStep = usableH / compartmentCount;

      for (let c = 0; c < compartmentCount; c += 1) {
        const py = marginY + c * panelStep + 11;
        const ph = panelStep - 22;
        const px = 32;
        const pw = width - 64;
        const cx = width * 0.5;
        const cy = py + ph * 0.5;

        ctx.strokeStyle = 'rgba(8, 4, 2, 0.72)';
        ctx.lineWidth = 3.5;
        ctx.strokeRect(px, py, pw, ph);

        ctx.strokeStyle = goldGrad;
        ctx.lineWidth = 2;
        ctx.strokeRect(px, py, pw, ph);

        ctx.strokeStyle = 'rgba(226, 184, 96, 0.65)';
        ctx.lineWidth = 1;
        ctx.strokeRect(px + 6, py + 6, pw - 12, ph - 12);

        ctx.strokeStyle = goldGrad;
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(cx, cy - 18);
        ctx.quadraticCurveTo(cx + 11, cy - 6, cx + 22, cy);
        ctx.quadraticCurveTo(cx + 11, cy + 6, cx, cy + 18);
        ctx.quadraticCurveTo(cx - 11, cy + 6, cx - 22, cy);
        ctx.quadraticCurveTo(cx - 11, cy - 6, cx, cy - 18);
        ctx.closePath();
        ctx.stroke();

        ctx.fillStyle = goldGrad;
        ctx.beginPath();
        ctx.moveTo(cx, cy - 7.5);
        ctx.lineTo(cx + 7.5, cy);
        ctx.lineTo(cx, cy + 7.5);
        ctx.lineTo(cx - 7.5, cy);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
    }

    let normalCanvas: HTMLCanvasElement | null = null;
    let roughCanvas: HTMLCanvasElement | null = null;
    if (withNormalMaps) {
      normalCanvas = document.createElement('canvas');
      normalCanvas.width = 128;
      normalCanvas.height = 256;
      roughCanvas = document.createElement('canvas');
      roughCanvas.width = 128;
      roughCanvas.height = 256;
      populateSobelNormalAndRoughness(
        canvas,
        normalCanvas,
        roughCanvas,
        3.4,
        'leather'
      );
    }

    return { canvas, normalCanvas, roughCanvas };
  });

  return {
    map: wrapCanvasAsTexture(cached.canvas, true, maxAnisotropy),
    normalMap: cached.normalCanvas
      ? wrapCanvasAsTexture(cached.normalCanvas, false, maxAnisotropy)
      : null,
    roughnessMap: cached.roughCanvas
      ? wrapCanvasAsTexture(cached.roughCanvas, false, maxAnisotropy)
      : null,
  };
}

function createWovenHeadbandTexture(): THREE.CanvasTexture {
  const canvas = getOrCreateCachedEntry('headband-128', () => {
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 32;
    const ctx = c.getContext('2d')!;
    for (let x = 0; x < 128; x += 8) {
      ctx.fillStyle = (x / 8) % 2 === 0 ? '#C9963D' : '#5E1F1A';
      ctx.fillRect(x, 0, 8, 32);
      ctx.fillStyle = 'rgba(0,0,0,0.22)';
      ctx.fillRect(x, 0, 2, 32);
    }
    return c;
  });
  return wrapCanvasAsTexture(canvas, true, 1, true, 3, 1);
}

function paintAntiqueTitleCartouche(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  hasPhotoBase: boolean
): void {
  const scale = width / 1024;
  ctx.save();
  ctx.scale(scale, scale);

  const w = 1024;
  const h = height / scale;
  const cx = w * 0.51;
  const plaqueY = hasPhotoBase ? h * 0.725 : h * 0.58;
  const plaqueW = w * 0.68;
  const plaqueH = hasPhotoBase ? 210 : 250;
  const px = cx - plaqueW * 0.5;
  const py = plaqueY - plaqueH * 0.5;

  const shadowGrad = ctx.createRadialGradient(
    cx,
    plaqueY,
    plaqueW * 0.15,
    cx,
    plaqueY,
    plaqueW * 0.62
  );
  shadowGrad.addColorStop(0, 'rgba(14, 8, 5, 0.92)');
  shadowGrad.addColorStop(0.75, 'rgba(18, 10, 6, 0.76)');
  shadowGrad.addColorStop(1, 'rgba(18, 10, 6, 0)');
  ctx.fillStyle = shadowGrad;
  ctx.fillRect(px - 45, py - 35, plaqueW + 90, plaqueH + 70);

  const leatherGrad = ctx.createLinearGradient(px, py, px + plaqueW, py + plaqueH);
  leatherGrad.addColorStop(0, 'rgba(34, 20, 12, 0.96)');
  leatherGrad.addColorStop(0.5, 'rgba(20, 11, 7, 0.98)');
  leatherGrad.addColorStop(1, 'rgba(36, 21, 13, 0.96)');

  const r = 14;
  ctx.beginPath();
  ctx.moveTo(px + r, py);
  ctx.lineTo(px + plaqueW - r, py);
  ctx.quadraticCurveTo(px + plaqueW, py, px + plaqueW, py + r);
  ctx.lineTo(px + plaqueW, py + plaqueH - r);
  ctx.quadraticCurveTo(px + plaqueW, py + plaqueH, px + plaqueW - r, py + plaqueH);
  ctx.lineTo(px + r, py + plaqueH);
  ctx.quadraticCurveTo(px, py + plaqueH, px, py + plaqueH - r);
  ctx.lineTo(px, py + r);
  ctx.quadraticCurveTo(px, py, px + r, py);
  ctx.closePath();
  ctx.fillStyle = leatherGrad;
  ctx.fill();

  const goldGrad = ctx.createLinearGradient(px, py, px + plaqueW, py + plaqueH);
  goldGrad.addColorStop(0, '#FAE3A2');
  goldGrad.addColorStop(0.28, '#D7A348');
  goldGrad.addColorStop(0.52, '#FFF1BE');
  goldGrad.addColorStop(0.76, '#CE953B');
  goldGrad.addColorStop(1, '#AE7A2A');

  ctx.strokeStyle = goldGrad;
  ctx.lineWidth = 3.8;
  ctx.stroke();

  ctx.strokeStyle = 'rgba(244, 212, 136, 0.65)';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(px + 10, py + 10, plaqueW - 20, plaqueH - 20);

  ctx.strokeStyle = 'rgba(255, 244, 208, 0.22)';
  ctx.lineWidth = 1;
  ctx.strokeRect(px + 14, py + 14, plaqueW - 28, plaqueH - 28);

  const rivets = [
    [px + 19, py + 19],
    [px + plaqueW - 19, py + 19],
    [px + 19, py + plaqueH - 19],
    [px + plaqueW - 19, py + plaqueH - 19],
  ];
  ctx.fillStyle = '#F5D482';
  for (const [rx, ry] of rivets) {
    ctx.beginPath();
    ctx.arc(rx, ry, 3.6, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  const welcomeY = plaqueY - (hasPhotoBase ? 44 : 52);
  ctx.fillStyle = 'rgba(5, 2, 1, 0.9)';
  ctx.font = 'italic 600 40px "Cormorant Garamond", "Nunito Sans", Georgia, serif';
  ctx.fillText('Chào mừng bạn đến với', cx + 2, welcomeY + 2);
  ctx.fillStyle = '#F8E7B9';
  ctx.fillText('Chào mừng bạn đến với', cx, welcomeY);

  const divY = plaqueY - 6;
  ctx.strokeStyle = 'rgba(238, 200, 118, 0.8)';
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.moveTo(cx - 178, divY);
  ctx.lineTo(cx - 18, divY);
  ctx.moveTo(cx + 18, divY);
  ctx.lineTo(cx + 178, divY);
  ctx.stroke();

  ctx.fillStyle = '#FCE6AE';
  ctx.beginPath();
  ctx.moveTo(cx, divY - 6);
  ctx.lineTo(cx + 5, divY);
  ctx.lineTo(cx, divY + 6);
  ctx.lineTo(cx - 5, divY);
  ctx.closePath();
  ctx.fill();

  const brandY = plaqueY + (hasPhotoBase ? 48 : 54);
  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.72)';
  ctx.shadowBlur = 8;
  ctx.shadowOffsetX = 2;
  ctx.shadowOffsetY = 3;
  ctx.font = '700 94px "Cormorant Garamond", Georgia, serif';
  ctx.fillStyle = goldGrad;
  ctx.fillText('TutorNearMe', cx, brandY);
  ctx.restore();

  ctx.restore();
}

function createAntiqueBookCoverTexture(
  width: number,
  height: number,
  sobelSize: number,
  maxAnisotropy: number,
  isDisposed: () => boolean
): PBRTextureBundle {
  const key = `cover|${width}x${height}|${sobelSize}`;
  let cached = coverCanvasCache.get(key);

  if (!cached) {
    const diffCanvas = document.createElement('canvas');
    diffCanvas.width = width;
    diffCanvas.height = height;
    const ctx = diffCanvas.getContext('2d')!;

    const bg = ctx.createLinearGradient(0, 0, width, height);
    bg.addColorStop(0, '#2B1A11');
    bg.addColorStop(0.5, '#1E120B');
    bg.addColorStop(1, '#140B07');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, width, height);
    paintAntiqueTitleCartouche(ctx, width, height, false);

    const sobelH = Math.round((sobelSize * height) / width);
    const normalCanvas =
      sobelSize > 0 ? document.createElement('canvas') : null;
    if (normalCanvas) {
      normalCanvas.width = sobelSize;
      normalCanvas.height = sobelH;
      const nCtx = normalCanvas.getContext('2d')!;
      nCtx.fillStyle = 'rgb(128,128,255)';
      nCtx.fillRect(0, 0, sobelSize, sobelH);
    }

    const roughCanvas =
      sobelSize > 0 ? document.createElement('canvas') : null;
    if (roughCanvas) {
      roughCanvas.width = sobelSize;
      roughCanvas.height = sobelH;
      const rCtx = roughCanvas.getContext('2d')!;
      rCtx.fillStyle = 'rgb(198,198,198)';
      rCtx.fillRect(0, 0, sobelSize, sobelH);
    }

    cached = {
      diffCanvas,
      normalCanvas,
      roughCanvas,
      upgraded: false,
      promise: null,
    };
    coverCanvasCache.set(key, cached);
  }

  const map = wrapCanvasAsTexture(cached.diffCanvas, true, maxAnisotropy);
  const normalMap = cached.normalCanvas
    ? wrapCanvasAsTexture(cached.normalCanvas, false, maxAnisotropy)
    : null;
  const roughnessMap = cached.roughCanvas
    ? wrapCanvasAsTexture(cached.roughCanvas, false, maxAnisotropy)
    : null;

  if (cached.upgraded) {
    return { map, normalMap, roughnessMap, ready: Promise.resolve() };
  }

  if (!cached.promise) {
    const entry = cached;
    entry.promise = loadDecodedImage(antiqueCoverUrl).then(async (img) => {
      if (!img) {
        entry.upgraded = true;
        return;
      }
      const w = entry.diffCanvas.width;
      const h = entry.diffCanvas.height;
      const ctx = entry.diffCanvas.getContext('2d')!;
      const sx = img.naturalWidth * 0.115;
      const sy = img.naturalHeight * 0.045;
      const sw = img.naturalWidth * 0.84;
      const sh = img.naturalHeight * 0.91;

      ctx.clearRect(0, 0, w, h);
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(img, sx, sy, sw, sh, 0, 0, w, h);

      const spineShadow = ctx.createLinearGradient(0, 0, w * 0.115, 0);
      spineShadow.addColorStop(0, 'rgba(6, 3, 2, 0.8)');
      spineShadow.addColorStop(0.5, 'rgba(10, 5, 3, 0.28)');
      spineShadow.addColorStop(0.65, 'rgba(218, 175, 92, 0.16)');
      spineShadow.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = spineShadow;
      ctx.fillRect(0, 0, w * 0.115, h);

      paintAntiqueTitleCartouche(ctx, w, h, true);

      if (entry.normalCanvas && entry.roughCanvas) {
        await nextFrameYield();
        populateSobelNormalAndRoughness(
          entry.diffCanvas,
          entry.normalCanvas,
          entry.roughCanvas,
          2.6,
          'leather'
        );
      }
      entry.upgraded = true;
    });
  }

  const ready = cached.promise.then(() => {
    if (isDisposed()) return;
    map.needsUpdate = true;
    if (normalMap) normalMap.needsUpdate = true;
    if (roughnessMap) roughnessMap.needsUpdate = true;
  });

  return { map, normalMap, roughnessMap, ready };
}

function createMarbledEndpaperTexture(): THREE.CanvasTexture {
  const canvas = getOrCreateCachedEntry('marbled-endpaper-384', () => {
    const c = document.createElement('canvas');
    c.width = 384;
    c.height = 512;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#24170F';
    ctx.fillRect(0, 0, 384, 512);

    for (let i = 0; i < 14; i += 1) {
      ctx.strokeStyle =
        i % 2 === 0 ? 'rgba(218, 174, 88, 0.14)' : 'rgba(130, 78, 36, 0.2)';
      ctx.lineWidth = 3 + (i % 3) * 2;
      ctx.beginPath();
      for (let x = 0; x <= 384; x += 24) {
        const y = (i / 14) * 512 + Math.sin(x * 0.025 + i * 0.9) * 22;
        if (x === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(212, 168, 84, 0.42)';
    ctx.lineWidth = 2.5;
    ctx.strokeRect(20, 20, 344, 472);
    return c;
  });
  return wrapCanvasAsTexture(canvas, true, 1);
}

/**
 * Single Shared Weathered Parchment Set reused across Right Page, Left Page (via mirrored UVs),
 * and the 3 turning pages — cuts parchment texture VRAM & Sobel work by 66%!
 */
function createSharedParchmentTextureSet(
  texSize: number,
  sobelSize: number,
  maxAnisotropy: number,
  isDisposed: () => boolean
): PBRTextureBundle {
  const width = texSize;
  const height = Math.round((texSize * 4) / 3);
  const key = `parchment-shared|${width}x${height}|${sobelSize}`;
  let cached = photoSetCache.get(key);

  if (!cached) {
    const diffCanvas = document.createElement('canvas');
    diffCanvas.width = width;
    diffCanvas.height = height;
    const ctx = diffCanvas.getContext('2d')!;
    ctx.fillStyle = '#D9C097';
    ctx.fillRect(0, 0, width, height);

    const normalCanvas =
      sobelSize > 0 ? document.createElement('canvas') : null;
    if (normalCanvas) {
      normalCanvas.width = sobelSize;
      normalCanvas.height = Math.round((sobelSize * 4) / 3);
      const nCtx = normalCanvas.getContext('2d')!;
      nCtx.fillStyle = 'rgb(128,128,255)';
      nCtx.fillRect(0, 0, normalCanvas.width, normalCanvas.height);
    }

    const roughCanvas =
      sobelSize > 0 ? document.createElement('canvas') : null;
    if (roughCanvas) {
      roughCanvas.width = sobelSize;
      roughCanvas.height = Math.round((sobelSize * 4) / 3);
      const rCtx = roughCanvas.getContext('2d')!;
      rCtx.fillStyle = 'rgb(228,228,228)';
      rCtx.fillRect(0, 0, roughCanvas.width, roughCanvas.height);
    }

    cached = {
      diffCanvas,
      normalCanvas,
      roughCanvas,
      upgraded: false,
      promise: null,
    };
    photoSetCache.set(key, cached);
  }

  const map = wrapCanvasAsTexture(cached.diffCanvas, true, maxAnisotropy);
  const normalMap = cached.normalCanvas
    ? wrapCanvasAsTexture(cached.normalCanvas, false, maxAnisotropy)
    : null;
  const roughnessMap = cached.roughCanvas
    ? wrapCanvasAsTexture(cached.roughCanvas, false, maxAnisotropy)
    : null;

  if (cached.upgraded) {
    return { map, normalMap, roughnessMap, ready: Promise.resolve() };
  }

  if (!cached.promise) {
    const entry = cached;
    entry.promise = loadDecodedImage(antiqueParchmentUrl).then(async (img) => {
      await nextFrameYield();
      const w = entry.diffCanvas.width;
      const h = entry.diffCanvas.height;
      const ctx = entry.diffCanvas.getContext('2d')!;
      ctx.clearRect(0, 0, w, h);

      if (img) {
        const sx = img.naturalWidth * 0.052;
        const sy = img.naturalHeight * 0.042;
        const sw = img.naturalWidth * 0.896;
        const sh = img.naturalHeight * 0.916;
        ctx.drawImage(img, sx, sy, sw, sh, 0, 0, w, h);
      } else {
        ctx.fillStyle = '#D9C097';
        ctx.fillRect(0, 0, w, h);
      }

      const edgeVig = ctx.createRadialGradient(
        w * 0.5,
        h * 0.5,
        w * 0.25,
        w * 0.5,
        h * 0.5,
        h * 0.65
      );
      edgeVig.addColorStop(0, 'rgba(255, 244, 218, 0)');
      edgeVig.addColorStop(0.75, 'rgba(130, 88, 42, 0.14)');
      edgeVig.addColorStop(1, 'rgba(72, 42, 18, 0.34)');
      ctx.fillStyle = edgeVig;
      ctx.fillRect(0, 0, w, h);

      const gutter = ctx.createLinearGradient(0, 0, w * 0.22, 0);
      gutter.addColorStop(0, 'rgba(42, 24, 10, 0.52)');
      gutter.addColorStop(0.28, 'rgba(58, 34, 14, 0.18)');
      gutter.addColorStop(1, 'rgba(58, 34, 14, 0)');
      ctx.fillStyle = gutter;
      ctx.fillRect(0, 0, w * 0.22, h);

      if (entry.normalCanvas && entry.roughCanvas) {
        await nextFrameYield();
        populateSobelNormalAndRoughness(
          entry.diffCanvas,
          entry.normalCanvas,
          entry.roughCanvas,
          3.0,
          'parchment'
        );
      }
      entry.upgraded = true;
    });
  }

  const ready = cached.promise.then(() => {
    if (isDisposed()) return;
    map.needsUpdate = true;
    if (normalMap) normalMap.needsUpdate = true;
    if (roughnessMap) roughnessMap.needsUpdate = true;
  });

  return { map, normalMap, roughnessMap, ready };
}

function createGildedPageEdgeTexture(): THREE.CanvasTexture {
  const canvas = getOrCreateCachedEntry('page-edge-256', () => {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 128;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#BFA072';
    ctx.fillRect(0, 0, 256, 128);
    for (let y = 0; y < 128; y += 3) {
      ctx.fillStyle =
        y % 6 === 0 ? 'rgba(68, 42, 16, 0.45)' : 'rgba(235, 198, 128, 0.42)';
      ctx.fillRect(0, y, 256, 1.5);
    }
    return c;
  });
  return wrapCanvasAsTexture(canvas, true, 1, true);
}

/**
 * Ornate Celestial Mandala texture with ZERO slow ctx.shadowBlur:
 * uses an additive underlay stroke + crisp golden core stroke for instant Canvas2D paint.
 */
function createOrnateMagicMandalaTexture(
  variant: 'outer' | 'inner',
  mandalaSize: number
): THREE.CanvasTexture {
  const canvas = getOrCreateCachedEntry(`mandala-${variant}-${mandalaSize}`, () => {
    const size = mandalaSize;
    const s = size / 1024;
    const c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    const ctx = c.getContext('2d')!;
    ctx.clearRect(0, 0, size, size);

    ctx.save();
    ctx.translate(size * 0.5, size * 0.5);
    ctx.scale(s, s);
    ctx.shadowBlur = 0;

    const strokeGlow = (drawPath: () => void, lw: number) => {
      ctx.beginPath();
      drawPath();
      ctx.strokeStyle = 'rgba(246, 174, 48, 0.34)';
      ctx.lineWidth = lw * 2.5;
      ctx.stroke();

      ctx.strokeStyle = 'rgba(255, 228, 144, 0.98)';
      ctx.lineWidth = lw;
      ctx.stroke();
    };

    const drawFourPointStar = (
      x: number,
      y: number,
      rOuter: number,
      rInner: number
    ) => {
      ctx.beginPath();
      for (let k = 0; k < 8; k += 1) {
        const a = (k / 8) * Math.PI * 2;
        const r = k % 2 === 0 ? rOuter : rInner;
        const px = x + Math.cos(a) * r;
        const py = y + Math.sin(a) * r;
        if (k === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fill();
    };

    if (variant === 'outer') {
      const halo = ctx.createRadialGradient(0, 0, 60, 0, 0, 490);
      halo.addColorStop(0, 'rgba(255, 212, 108, 0.28)');
      halo.addColorStop(0.65, 'rgba(224, 152, 36, 0.14)');
      halo.addColorStop(1, 'rgba(224, 152, 36, 0)');
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(0, 0, 490, 0, Math.PI * 2);
      ctx.fill();

      for (const [rad, lw] of [
        [474, 4.5],
        [454, 2.2],
        [392, 3.4],
        [372, 1.8],
        [304, 2.2],
      ]) {
        strokeGlow(() => ctx.arc(0, 0, rad, 0, Math.PI * 2), lw);
      }

      ctx.fillStyle = 'rgba(255, 240, 190, 0.95)';
      for (let i = 0; i < 48; i += 1) {
        const a = (i / 48) * Math.PI * 2;
        ctx.beginPath();
        ctx.arc(Math.cos(a) * 464, Math.sin(a) * 464, 3, 0, Math.PI * 2);
        ctx.fill();
      }

      for (let i = 0; i < 12; i += 1) {
        const a = (i / 12) * Math.PI * 2;
        ctx.save();
        ctx.rotate(a);

        strokeGlow(() => {
          ctx.moveTo(392, -32);
          ctx.quadraticCurveTo(432, -26, 452, 0);
          ctx.quadraticCurveTo(432, 26, 392, 32);
        }, 2.6);

        ctx.fillStyle = 'rgba(255, 248, 214, 0.98)';
        drawFourPointStar(423, 0, 12, 3.8);

        ctx.rotate(Math.PI / 12);
        strokeGlow(() => ctx.arc(423, 0, 14, Math.PI * 0.25, Math.PI * 1.75), 2.4);
        ctx.restore();
      }

      for (let offset = 0; offset < 3; offset += 1) {
        strokeGlow(() => {
          for (let i = 0; i <= 4; i += 1) {
            const a = ((i * 3 + offset) / 12) * Math.PI * 2;
            const px = Math.cos(a) * 372;
            const py = Math.sin(a) * 372;
            if (i === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
          }
        }, 2.3);
      }

      strokeGlow(() => {
        for (let i = 0; i < 12; i += 1) {
          const a1 = (i / 12) * Math.PI * 2;
          const a2 = ((i + 1) / 12) * Math.PI * 2;
          const am = (a1 + a2) * 0.5;
          ctx.moveTo(Math.cos(a1) * 304, Math.sin(a1) * 304);
          ctx.quadraticCurveTo(
            Math.cos(am) * 392,
            Math.sin(am) * 392,
            Math.cos(a2) * 304,
            Math.sin(a2) * 304
          );
        }
      }, 2.2);
    } else {
      for (const [rad, lw] of [
        [338, 3.8],
        [318, 1.8],
        [252, 3.0],
        [182, 2.2],
        [112, 2.6],
      ]) {
        strokeGlow(() => ctx.arc(0, 0, rad, 0, Math.PI * 2), lw);
      }

      for (let rot = 0; rot < 2; rot += 1) {
        strokeGlow(() => {
          for (let i = 0; i <= 4; i += 1) {
            const a = (i / 4) * Math.PI * 2 + (rot * Math.PI) / 4;
            const px = Math.cos(a) * 316;
            const py = Math.sin(a) * 316;
            if (i === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
          }
        }, 2.6);
      }

      for (let i = 0; i < 8; i += 1) {
        const a = (i / 8) * Math.PI * 2;
        ctx.save();
        ctx.rotate(a);
        strokeGlow(() => {
          ctx.moveTo(112, 0);
          ctx.bezierCurveTo(155, -52, 215, 52, 252, 0);
        }, 2.4);
        strokeGlow(() => ctx.arc(285, 0, 24, Math.PI * 0.28, Math.PI * 1.72), 2.5);
        ctx.fillStyle = 'rgba(255, 250, 224, 0.98)';
        drawFourPointStar(285, 0, 14, 4.2);
        drawFourPointStar(182, 0, 11, 3.5);
        ctx.restore();
      }
    }

    ctx.restore();
    return c;
  });

  return wrapCanvasAsTexture(canvas, true, 1);
}

function createSimpleVortexTexture(): THREE.CanvasTexture {
  const canvas = getOrCreateCachedEntry('simple-vortex-256', () => {
    const size = 256;
    const c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    const ctx = c.getContext('2d')!;
    const cx = size * 0.5;
    const cy = size * 0.5;

    const grad = ctx.createRadialGradient(cx, cy, 4, cx, cy, cx);
    grad.addColorStop(0, '#FFF8DF');
    grad.addColorStop(0.28, '#F8C45B');
    grad.addColorStop(0.62, '#94571E');
    grad.addColorStop(1, '#33294D');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);

    ctx.save();
    ctx.translate(cx, cy);
    for (let arm = 0; arm < 5; arm += 1) {
      ctx.rotate((Math.PI * 2) / 5);
      ctx.strokeStyle = 'rgba(255, 242, 198, 0.26)';
      ctx.lineWidth = 6;
      ctx.beginPath();
      for (let t = 0; t <= 1; t += 0.08) {
        const ang = t * 2.4;
        const rad = 10 + t * 108;
        const x = Math.cos(ang) * rad;
        const y = Math.sin(ang) * rad;
        if (t === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
    ctx.restore();
    return c;
  });
  const tex = wrapCanvasAsTexture(canvas, true, 1);
  tex.center.set(0.5, 0.5);
  return tex;
}

function createEmergenceAuraTexture(): THREE.CanvasTexture {
  const canvas = getOrCreateCachedEntry('emergence-aura-256', () => {
    const size = 256;
    const c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    const ctx = c.getContext('2d')!;
    const cx = size * 0.5;
    const g = ctx.createRadialGradient(cx, cx, 8, cx, cx, cx);
    g.addColorStop(0, 'rgba(255, 232, 160, 0.42)');
    g.addColorStop(0.45, 'rgba(246, 184, 64, 0.65)');
    g.addColorStop(0.72, 'rgba(255, 224, 128, 0.52)');
    g.addColorStop(1, 'rgba(246, 174, 48, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
    return c;
  });
  return wrapCanvasAsTexture(canvas, true, 1);
}

function createMagicCircleShaderMaterial(
  mandalaTex: THREE.CanvasTexture,
  spinSign: number
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uMap: { value: mandalaTex },
      uTime: { value: 0 },
      uOpacity: { value: 0 },
      uSpinSign: { value: spinSign },
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform sampler2D uMap;
      uniform float uTime;
      uniform float uOpacity;
      uniform float uSpinSign;
      varying vec2 vUv;

      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
      }

      float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash(i + vec2(0.0, 0.0)), hash(i + vec2(1.0, 0.0)), u.x),
          mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
          u.y
        );
      }

      void main() {
        vec4 texel = texture2D(uMap, vUv);
        if (texel.a < 0.015 || uOpacity <= 0.002) discard;

        vec2 centered = (vUv - 0.5) * 2.0;
        float r = length(centered);
        float ang = atan(centered.y, centered.x);

        float wave = 0.78 + 0.28 * sin(r * 18.0 - uTime * 3.8);
        float glint = 0.82 + 0.32 * pow(0.5 + 0.5 * sin(ang * 4.0 + uTime * 2.4 * uSpinSign), 3.0);

        float n = noise(vUv * 16.0 + vec2(uTime * 0.35, -uTime * 0.35));
        float dissolveMask = smoothstep(0.0, 0.45, uOpacity - (1.0 - uOpacity) * (n * 0.75));
        float sparkleEdge = smoothstep(0.08, 0.32, dissolveMask) * (1.0 - smoothstep(0.32, 0.65, dissolveMask)) * (1.0 - uOpacity);

        vec3 baseGold = mix(vec3(0.84, 0.56, 0.14), vec3(1.0, 0.90, 0.56), clamp(texel.a * 0.85, 0.0, 1.0));
        vec3 finalCol = baseGold * wave * glint + vec3(1.0, 0.97, 0.84) * sparkleEdge * 1.4;

        float alpha = texel.a * dissolveMask * clamp(uOpacity * 1.18, 0.0, 1.0);
        if (alpha < 0.01) discard;
        gl_FragColor = vec4(finalCol, alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
}

function createSoftEmergenceAuraMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uOpacity: { value: 0 },
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform float uOpacity;
      varying vec2 vUv;

      void main() {
        if (uOpacity <= 0.002) discard;
        vec2 p = (vUv - 0.5) * 2.0;
        float r = length(p);
        float ang = atan(p.y, p.x);

        float outerBand = exp(-pow((r - 0.72) * 8.5, 2.0));
        float innerBand = exp(-pow((r - 0.46) * 7.0, 2.0)) * 0.65;
        float centerWarmth = exp(-r * r * 3.8) * 0.35;

        float shimmer = 0.72 + 0.28 * sin(ang * 12.0 - uTime * 3.4) * sin(r * 16.0 - uTime * 4.2);
        float sparkles = pow(max(0.0, sin(ang * 24.0 + uTime * 2.8) * sin(r * 28.0 - uTime * 5.0)), 4.0) * 0.55;

        vec3 amber = vec3(0.95, 0.66, 0.18);
        vec3 ivoryGold = vec3(1.0, 0.92, 0.64);
        vec3 col = mix(amber, ivoryGold, clamp(outerBand + sparkles, 0.0, 1.0));

        float alpha = (outerBand * 0.62 + innerBand * 0.48 + centerWarmth + sparkles * outerBand) * shimmer * uOpacity * 0.72;
        if (alpha < 0.005) discard;
        gl_FragColor = vec4(col, alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
}

function createRadialGlowTexture(
  cacheKey: string,
  innerRgba: string,
  midRgba: string,
  outerRgba: string
): THREE.CanvasTexture {
  const canvas = getOrCreateCachedEntry(`glow-${cacheKey}`, () => {
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 128;
    const ctx = c.getContext('2d')!;
    const grad = ctx.createRadialGradient(64, 64, 2, 64, 64, 64);
    grad.addColorStop(0, innerRgba);
    grad.addColorStop(0.45, midRgba);
    grad.addColorStop(1, outerRgba);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 128, 128);
    return c;
  });
  return wrapCanvasAsTexture(canvas, true, 1);
}

function mirrorGeometryU(geo: THREE.BufferGeometry): void {
  const uv = geo.attributes.uv;
  for (let i = 0; i < uv.count; i += 1) {
    uv.setX(i, 1 - uv.getX(i));
  }
  uv.needsUpdate = true;
}

function mirrorTopFaceU(geo: THREE.BufferGeometry): void {
  const uv = geo.attributes.uv;
  const norm = geo.attributes.normal;
  for (let i = 0; i < uv.count; i += 1) {
    if (norm.getY(i) > 0.5) {
      uv.setX(i, 1 - uv.getX(i));
    }
  }
  uv.needsUpdate = true;
}

function createCurvedOpenPageGeometry(
  direction: 1 | -1,
  archHeight: number,
  segX: number
): THREE.BufferGeometry {
  const geo = new THREE.PlaneGeometry(PAGE_W, PAGE_H, segX, 2);
  geo.rotateX(-Math.PI / 2);

  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i += 1) {
    const rawX = pos.getX(i);
    const u = (rawX + PAGE_W * 0.5) / PAGE_W;
    const distFromSpine = direction === 1 ? u : 1 - u;
    const x = direction * distFromSpine * PAGE_W;
    const y = Math.sin(Math.pow(distFromSpine, 0.72) * Math.PI) * archHeight;
    pos.setXYZ(i, x, y, pos.getZ(i));
  }
  pos.needsUpdate = true;
  if (direction === -1) {
    mirrorGeometryU(geo);
  }
  geo.computeVertexNormals();
  return geo;
}

function updateTurningPageGeometry(
  geo: THREE.BufferGeometry,
  flipProgress: number
): void {
  const pos = geo.attributes.position;
  const curlStrength = 0.08 + Math.sin(flipProgress * Math.PI) * 0.34;
  for (let i = 0; i < pos.count; i += 1) {
    const x = pos.getX(i);
    const u = Math.min(1, Math.max(0, x / PAGE_W));
    const y = Math.sin(Math.pow(u, 0.8) * Math.PI) * curlStrength;
    pos.setY(i, y);
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();
}

function createFairytaleVortexMaterial(
  clipPlane: THREE.Plane
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uRadiance: { value: 0 },
    },
    vertexShader: `
      varying vec2 vUv;
      #include <clipping_planes_pars_vertex>
      void main() {
        vUv = uv;
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        #include <clipping_planes_vertex>
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform float uRadiance;
      varying vec2 vUv;
      #include <clipping_planes_pars_fragment>

      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
      }

      float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash(i + vec2(0.0, 0.0)), hash(i + vec2(1.0, 0.0)), u.x),
          mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
          u.y
        );
      }

      void main() {
        #include <clipping_planes_fragment>
        vec2 centered = (vUv - vec2(0.5, 0.46)) * vec2(1.15, 1.35);
        float dist = length(centered);
        float angle = atan(centered.y, centered.x);

        float swirl = angle + dist * 3.4 - uTime * 0.72;
        float n1 = noise(vec2(cos(swirl), sin(swirl)) * 2.4 + vec2(0.0, -uTime * 0.45));
        float n2 = noise(vUv * 6.0 + vec2(sin(uTime * 0.35), -uTime * 0.55));
        float mist = n1 * 0.58 + n2 * 0.42;

        float ripple = 0.5 + 0.5 * sin(dist * 14.0 - uTime * 2.4 + mist * 3.0);

        vec2 starGrid = vUv * vec2(16.0, 24.0) + vec2(0.0, -uTime * 0.75);
        vec2 cell = floor(starGrid);
        vec2 rndOffset = vec2(hash(cell + 3.1) - 0.5, hash(cell + 7.7) - 0.5) * 0.45;
        vec2 local = fract(starGrid) - 0.5 - rndOffset;
        float rnd = hash(cell);
        float starCore = pow(max(0.0, 1.0 - length(local) * 4.4), 3.0);
        float sparkle = step(0.76, rnd) * starCore * (0.45 + 0.55 * sin(uTime * 4.2 + rnd * 24.0));

        vec3 deepTwilight = vec3(0.20, 0.16, 0.30);
        vec3 deepAmber = vec3(0.58, 0.34, 0.12);
        vec3 warmGold = vec3(0.97, 0.76, 0.36);
        vec3 coreIvory = vec3(1.0, 0.97, 0.86);

        float coreMask = smoothstep(0.92, 0.04, dist);
        vec3 col = mix(deepTwilight, deepAmber, clamp(coreMask * 0.68 + mist * 0.52, 0.0, 1.0));
        col = mix(col, warmGold, smoothstep(0.78, 0.16, dist) * (0.55 + 0.45 * mist));
        col = mix(col, coreIvory, smoothstep(0.46, 0.0, dist) * (0.55 + 0.24 * ripple));
        col += vec3(1.0, 0.95, 0.76) * sparkle * 1.15;

        float edgeGlow = smoothstep(0.45, 0.88, dist) * 0.26;
        col += warmGold * edgeGlow * mist;

        float brightness = 0.64 + uRadiance * 0.46;
        gl_FragColor = vec4(col * brightness, 1.0);
      }
    `,
    side: THREE.DoubleSide,
    clipping: true,
    clippingPlanes: [clipPlane],
  });
}

function createLightBeamMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uIntensity: { value: 0 },
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform float uIntensity;
      varying vec2 vUv;

      void main() {
        float xDist = abs(vUv.x - 0.5) * 2.0;
        float horizFade = pow(max(0.0, 1.0 - xDist), 2.3);
        float vertFade = smoothstep(0.0, 0.16, vUv.y) * pow(max(0.0, 1.0 - vUv.y), 1.45);
        float streak = 0.72 + 0.28 * sin(vUv.x * 16.0 + uTime * 1.4) * sin(vUv.y * 6.0 - uTime * 1.1);

        vec3 beamColor = mix(vec3(0.95, 0.72, 0.30), vec3(1.0, 0.95, 0.78), 1.0 - vUv.y * 0.65);
        float alpha = horizFade * vertFade * streak * uIntensity * 0.34;
        gl_FragColor = vec4(beamColor, alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
}

function evalQuadBezier2D(
  p0x: number,
  p0y: number,
  p1x: number,
  p1y: number,
  p2x: number,
  p2y: number,
  t: number
): { x: number; y: number; tx: number; ty: number } {
  const mt = 1 - t;
  const x = mt * mt * p0x + 2 * mt * t * p1x + t * t * p2x;
  const y = mt * mt * p0y + 2 * mt * t * p1y + t * t * p2y;
  const tx = 2 * mt * (p1x - p0x) + 2 * t * (p2x - p1x);
  const ty = 2 * mt * (p1y - p0y) + 2 * t * (p2y - p1y);
  return { x, y, tx, ty };
}

function createVelvetMossPBR(withNormalMaps: boolean): {
  map: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture | null;
} {
  const cached = getOrCreateCachedEntry(`velvet-moss-96-${withNormalMaps}`, () => {
    const size = 96;
    const diffCanvas = document.createElement('canvas');
    diffCanvas.width = size;
    diffCanvas.height = size;
    const dCtx = diffCanvas.getContext('2d')!;
    const dImg = dCtx.createImageData(size, size);
    const dData = dImg.data;
    const heights = withNormalMaps ? new Float32Array(size * size) : null;

    for (let y = 0; y < size; y += 1) {
      for (let x = 0; x < size; x += 1) {
        const u = x / size;
        const v = y / size;
        const macro = fbm2D(u * 10 + 1.7, v * 10 + 3.1, 2);
        const tuft = fbm2D(u * 22 + 5.3, v * 22 + 2.9, 2);
        const fuzz = hash2(x, y);
        const h = macro * 0.42 + tuft * 0.36 + fuzz * 0.22;
        if (heights) heights[y * size + x] = h;

        const idx = (y * size + x) * 4;
        dData[idx] = Math.min(255, Math.max(0, Math.round(24 + h * 46 + tuft * 12)));
        dData[idx + 1] = Math.min(255, Math.max(0, Math.round(41 + h * 64 + macro * 14)));
        dData[idx + 2] = Math.min(255, Math.max(0, Math.round(16 + h * 26)));
        dData[idx + 3] = 255;
      }
    }
    dCtx.putImageData(dImg, 0, 0);

    const nCanvas =
      heights ? createNormalMapCanvasFromHeightfield(heights, size, size, 4.2, true) : null;
    return { diffCanvas, nCanvas };
  });

  return {
    map: wrapCanvasAsTexture(cached.diffCanvas, true, 1, true, 2.2, 2.2),
    normalMap: cached.nCanvas
      ? wrapCanvasAsTexture(cached.nCanvas, false, 1, true, 2.2, 2.2)
      : null,
  };
}

function createVeinedLeafPBR(withNormalMaps: boolean): {
  map: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture | null;
} {
  const cached = getOrCreateCachedEntry(`veined-leaf-96-${withNormalMaps}`, () => {
    const size = 96;
    const diffCanvas = document.createElement('canvas');
    diffCanvas.width = size;
    diffCanvas.height = size;
    const dCtx = diffCanvas.getContext('2d')!;
    const dImg = dCtx.createImageData(size, size);
    const dData = dImg.data;
    const heights = withNormalMaps ? new Float32Array(size * size) : null;

    for (let y = 0; y < size; y += 1) {
      for (let x = 0; x < size; x += 1) {
        const u = x / size;
        const v = y / size;
        const cx = Math.abs(u - 0.5) * 2.0;
        const midrib = Math.exp(-Math.pow(cx * 14.0, 2));
        const ribWave = Math.pow(
          Math.max(0, Math.sin((v * 8.5 - cx * 2.6) * Math.PI)),
          6
        );
        const lateralVein = ribWave * Math.max(0, 1 - cx * 1.08) * 0.55;
        const micro = hash2(x, y) * 0.1;
        const h = Math.min(1, midrib * 0.85 + lateralVein + micro);
        if (heights) heights[y * size + x] = h;

        const edgeShade = 1.0 - cx * 0.38 - (1 - v) * 0.15;
        const veinLift = midrib * 0.34 + lateralVein * 0.24;
        const idx = (y * size + x) * 4;
        dData[idx] = Math.min(255, Math.max(0, Math.round((24 + veinLift * 48) * edgeShade + micro * 16)));
        dData[idx + 1] = Math.min(255, Math.max(0, Math.round((48 + veinLift * 68) * edgeShade + micro * 22)));
        dData[idx + 2] = Math.min(255, Math.max(0, Math.round((20 + veinLift * 26) * edgeShade + micro * 10)));
        dData[idx + 3] = 255;
      }
    }
    dCtx.putImageData(dImg, 0, 0);

    const nCanvas =
      heights ? createNormalMapCanvasFromHeightfield(heights, size, size, 3.2, false) : null;
    return { diffCanvas, nCanvas };
  });

  return {
    map: wrapCanvasAsTexture(cached.diffCanvas, true, 1),
    normalMap: cached.nCanvas
      ? wrapCanvasAsTexture(cached.nCanvas, false, 1)
      : null,
  };
}

function createOrganicMossMoundGeometry(detail: number): THREE.BufferGeometry {
  const geo = new THREE.IcosahedronGeometry(0.048, detail);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i += 1) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const n1 = fbm2D(x * 28 + z * 15 + 4.1, y * 28 - z * 13 + 2.3, 2);
    const bump = 0.68 + n1 * 0.68;
    const yAdj = y < 0 ? y * 0.36 : y * 0.72;
    pos.setXYZ(i, x * bump, yAdj * bump, z * bump);
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();
  return geo;
}

/** Lightweight sculpted 3-lobed ShapeGeometry (zero heavy bevel extrusion; ~10x fewer tris!) */
function createWoodlandIvyLeafGeometry(): THREE.BufferGeometry {
  const sh = new THREE.Shape();
  sh.moveTo(0, 0);
  sh.bezierCurveTo(0.028, 0.008, 0.045, 0.03, 0.032, 0.056);
  sh.bezierCurveTo(0.019, 0.066, 0.01, 0.077, 0, 0.088);
  sh.bezierCurveTo(-0.01, 0.077, -0.019, 0.066, -0.032, 0.056);
  sh.bezierCurveTo(-0.045, 0.03, -0.028, 0.008, 0, 0);
  const geo = new THREE.ShapeGeometry(sh, 5);
  const pos = geo.attributes.position;
  const uv = geo.attributes.uv;
  for (let i = 0; i < pos.count; i += 1) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const bend = -Math.pow(y / 0.09, 2) * 0.015 + Math.abs(x) * 0.14;
    pos.setZ(i, bend);
    uv.setXY(i, (x + 0.045) / 0.09, Math.min(1, Math.max(0, y / 0.088)));
  }
  pos.needsUpdate = true;
  uv.needsUpdate = true;
  geo.computeVertexNormals();
  return geo;
}

function createWoodlandFernFrondGeometry(): THREE.BufferGeometry {
  const sh = new THREE.Shape();
  sh.moveTo(0, 0);
  const steps = 6;
  for (let i = 1; i <= steps; i += 1) {
    const t = i / steps;
    const yBase = t * 0.42;
    const spread = Math.sin(t * Math.PI) * 0.11 + 0.016;
    sh.lineTo(spread, yBase - 0.012);
    sh.lineTo(spread * 0.3, yBase + 0.012);
  }
  sh.lineTo(0, 0.46);
  for (let i = steps; i >= 1; i -= 1) {
    const t = i / steps;
    const yBase = t * 0.42;
    const spread = Math.sin(t * Math.PI) * 0.11 + 0.016;
    sh.lineTo(-spread * 0.3, yBase + 0.012);
    sh.lineTo(-spread, yBase - 0.012);
  }
  sh.closePath();

  const geo = new THREE.ShapeGeometry(sh, 3);
  const pos = geo.attributes.position;
  const uv = geo.attributes.uv;
  for (let i = 0; i < pos.count; i += 1) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const t = Math.min(1, Math.max(0, y / 0.46));
    const archZ = Math.pow(t, 1.85) * 0.21;
    const droopY = y - Math.pow(t, 2.3) * 0.085;
    pos.setXYZ(i, x, droopY, archZ);
    uv.setXY(i, (x + 0.13) / 0.26, t);
  }
  pos.needsUpdate = true;
  uv.needsUpdate = true;
  geo.computeVertexNormals();
  return geo;
}

/**
 * Converts mixed indexed/non-indexed BufferGeometries to a strict {position, normal, uv} schema
 * and merges them into a single BufferGeometry (1 GPU draw call!).
 */
function normalizeAndMergeGeometries(
  geometries: THREE.BufferGeometry[]
): THREE.BufferGeometry | null {
  if (!geometries.length) return null;
  const prepared: THREE.BufferGeometry[] = [];

  for (const src of geometries) {
    const nonIdx = src.index ? src.toNonIndexed() : src.clone();
    src.dispose();

    const posAttr = nonIdx.getAttribute('position');
    if (!posAttr || posAttr.count === 0) {
      nonIdx.dispose();
      continue;
    }
    if (!nonIdx.getAttribute('normal')) {
      nonIdx.computeVertexNormals();
    }
    if (!nonIdx.getAttribute('uv')) {
      const zeros = new Float32Array(posAttr.count * 2);
      nonIdx.setAttribute('uv', new THREE.BufferAttribute(zeros, 2));
    }

    for (const attrName of Object.keys(nonIdx.attributes)) {
      if (attrName !== 'position' && attrName !== 'normal' && attrName !== 'uv') {
        nonIdx.deleteAttribute(attrName);
      }
    }
    prepared.push(nonIdx);
  }

  if (!prepared.length) return null;
  const merged = mergeGeometries(prepared, false);
  for (const g of prepared) g.dispose();
  return merged;
}

const _bucketDummy = new THREE.Object3D();

function pushToMaterialBucket(
  buckets: Map<THREE.Material, THREE.BufferGeometry[]>,
  mat: THREE.Material,
  sourceGeo: THREE.BufferGeometry,
  pos?: [number, number, number],
  rot?: [number, number, number],
  scale?: [number, number, number]
): void {
  const clone = sourceGeo.clone();
  _bucketDummy.position.set(...(pos || [0, 0, 0]));
  _bucketDummy.rotation.set(...(rot || [0, 0, 0]));
  _bucketDummy.scale.set(...(scale || [1, 1, 1]));
  _bucketDummy.updateMatrix();
  clone.applyMatrix4(_bucketDummy.matrix);
  let list = buckets.get(mat);
  if (!list) {
    list = [];
    buckets.set(mat, list);
  }
  list.push(clone);
}

function flushMaterialBuckets(
  buckets: Map<THREE.Material, THREE.BufferGeometry[]>,
  targetGroup: THREE.Group,
  disposables: Array<{ dispose: () => void }>
): void {
  for (const [mat, list] of buckets.entries()) {
    const merged = normalizeAndMergeGeometries(list);
    if (!merged) continue;
    targetGroup.add(new THREE.Mesh(merged, mat));
    disposables.push(merged);
  }
  buckets.clear();
}

function buildSurfaceMaterial(
  profile: ReturnType<typeof resolvePortalQualityProfile>,
  opts: {
    color?: number;
    map?: THREE.Texture | null;
    normalMap?: THREE.Texture | null;
    normalScale?: [number, number];
    roughness?: number;
    roughnessMap?: THREE.Texture | null;
    metalness?: number;
    emissive?: number;
    emissiveIntensity?: number;
    side?: THREE.Side;
    clippingPlanes?: THREE.Plane[];
  }
): THREE.Material {
  if (profile.useSimpleMaterials) {
    const params: THREE.MeshLambertMaterialParameters = {
      color: opts.color ?? 0xffffff,
      ...(opts.map ? { map: opts.map } : {}),
      ...(opts.emissive !== undefined ? { emissive: new THREE.Color(opts.emissive) } : {}),
      ...(opts.emissiveIntensity !== undefined
        ? { emissiveIntensity: opts.emissiveIntensity }
        : {}),
      ...(opts.side !== undefined ? { side: opts.side } : {}),
      ...(opts.clippingPlanes ? { clippingPlanes: opts.clippingPlanes } : {}),
    };
    return new THREE.MeshLambertMaterial(params);
  }

  const useNorm = profile.useNormalMaps && Boolean(opts.normalMap);
  const useRough = profile.useNormalMaps && Boolean(opts.roughnessMap);
  return new THREE.MeshStandardMaterial({
    color: opts.color ?? 0xffffff,
    ...(opts.map ? { map: opts.map } : {}),
    ...(useNorm && opts.normalMap ? { normalMap: opts.normalMap } : {}),
    ...(useNorm && opts.normalScale
      ? { normalScale: new THREE.Vector2(opts.normalScale[0], opts.normalScale[1]) }
      : {}),
    roughness: opts.roughness ?? 0.85,
    ...(useRough && opts.roughnessMap ? { roughnessMap: opts.roughnessMap } : {}),
    metalness: opts.metalness ?? 0.05,
    ...(opts.emissive !== undefined ? { emissive: new THREE.Color(opts.emissive) } : {}),
    ...(opts.emissiveIntensity !== undefined
      ? { emissiveIntensity: opts.emissiveIntensity }
      : {}),
    ...(opts.side !== undefined ? { side: opts.side } : {}),
    ...(opts.clippingPlanes ? { clippingPlanes: opts.clippingPlanes } : {}),
  });
}

function buildFairytaleWonderlandPortal(
  profile: ReturnType<typeof resolvePortalQualityProfile>,
  clipPlane: THREE.Plane,
  oakPlankPBR: PBRTextureBundle,
  carvedArchWoodPBR: PBRTextureBundle,
  mossyStonePBR: PBRTextureBundle,
  metalPBR: { normalMap: THREE.CanvasTexture; roughnessMap: THREE.CanvasTexture }
): {
  doorGroup: THREE.Group;
  leftLeafPivot: THREE.Group;
  rightLeafPivot: THREE.Group;
  vortexMat: THREE.Material;
  vortexTex: THREE.CanvasTexture | null;
  lanternMat: THREE.Material;
  portalPointLight: THREE.PointLight;
  disposables: Array<{ dispose: () => void }>;
} {
  const disposables: Array<{ dispose: () => void }> = [];
  const doorGroup = new THREE.Group();
  const clipPlanes = [clipPlane];

  const velvetMossPBR = createVelvetMossPBR(profile.useNormalMaps);
  const veinedLeafPBR = createVeinedLeafPBR(profile.useNormalMaps);
  disposables.push(velvetMossPBR.map, veinedLeafPBR.map);
  if (velvetMossPBR.normalMap) disposables.push(velvetMossPBR.normalMap);
  if (veinedLeafPBR.normalMap) disposables.push(veinedLeafPBR.normalMap);

  const agedOakPlankMat = buildSurfaceMaterial(profile, {
    color: 0x897c6d,
    map: oakPlankPBR.map,
    normalMap: oakPlankPBR.normalMap,
    normalScale: [2.45, 2.45],
    roughness: 1.0,
    roughnessMap: oakPlankPBR.roughnessMap,
    metalness: 0.03,
    clippingPlanes: clipPlanes,
  });
  const carvedAntiqueWalnutMat = buildSurfaceMaterial(profile, {
    color: 0x8f7c69,
    map: carvedArchWoodPBR.map,
    normalMap: carvedArchWoodPBR.normalMap,
    normalScale: [2.6, 2.6],
    roughness: 1.0,
    roughnessMap: carvedArchWoodPBR.roughnessMap,
    metalness: 0.07,
    clippingPlanes: clipPlanes,
  });
  const mossyAncientStoneMat = buildSurfaceMaterial(profile, {
    color: 0x858278,
    map: mossyStonePBR.map,
    normalMap: mossyStonePBR.normalMap,
    normalScale: [2.3, 2.3],
    roughness: 1.0,
    roughnessMap: mossyStonePBR.roughnessMap,
    metalness: 0.02,
    clippingPlanes: clipPlanes,
  });
  const antiqueGoldMat = buildSurfaceMaterial(profile, {
    color: profile.useSimpleMaterials ? 0xb88b44 : 0x7b5f32,
    normalMap: metalPBR.normalMap,
    normalScale: [1.3, 1.3],
    roughness: 0.64,
    roughnessMap: metalPBR.roughnessMap,
    metalness: 0.66,
    clippingPlanes: clipPlanes,
  });
  const oxidizedBronzeMat = buildSurfaceMaterial(profile, {
    color: profile.useSimpleMaterials ? 0x6b5235 : 0x4b3a24,
    normalMap: metalPBR.normalMap,
    normalScale: [1.38, 1.38],
    roughness: 0.72,
    roughnessMap: metalPBR.roughnessMap,
    metalness: 0.58,
    clippingPlanes: clipPlanes,
  });
  const lanternMat = buildSurfaceMaterial(profile, {
    color: 0xffecc0,
    emissive: 0xf2b554,
    emissiveIntensity: 1.65,
    roughness: 0.22,
    metalness: 0.04,
    clippingPlanes: clipPlanes,
  });
  const mossInstancedMat = buildSurfaceMaterial(profile, {
    color: 0xffffff,
    map: velvetMossPBR.map,
    normalMap: velvetMossPBR.normalMap,
    normalScale: [2.4, 2.4],
    roughness: 0.96,
    metalness: 0.01,
    clippingPlanes: clipPlanes,
  });
  const ivyLeafInstancedMat = buildSurfaceMaterial(profile, {
    color: 0xffffff,
    map: veinedLeafPBR.map,
    normalMap: veinedLeafPBR.normalMap,
    normalScale: [1.55, 1.55],
    roughness: 0.74,
    metalness: 0.03,
    side: THREE.DoubleSide,
    clippingPlanes: clipPlanes,
  });
  const fernInstancedMat = buildSurfaceMaterial(profile, {
    color: 0xffffff,
    map: veinedLeafPBR.map,
    normalMap: veinedLeafPBR.normalMap,
    normalScale: [1.4, 1.4],
    roughness: 0.84,
    metalness: 0.02,
    side: THREE.DoubleSide,
    clippingPlanes: clipPlanes,
  });
  const woodyVineMat = buildSurfaceMaterial(profile, {
    color: 0x2c2116,
    normalMap: oakPlankPBR.normalMap,
    normalScale: [1.45, 1.45],
    roughness: 0.93,
    metalness: 0.02,
    clippingPlanes: clipPlanes,
  });
  const hangingMossMat = buildSurfaceMaterial(profile, {
    color: 0x2c431b,
    map: velvetMossPBR.map,
    normalMap: velvetMossPBR.normalMap,
    normalScale: [1.6, 1.6],
    roughness: 0.96,
    metalness: 0.01,
    clippingPlanes: clipPlanes,
  });
  const mushroomCapMat = buildSurfaceMaterial(profile, {
    color: 0x866746,
    roughness: 0.8,
    metalness: 0.02,
    clippingPlanes: clipPlanes,
  });
  const mushroomStemMat = buildSurfaceMaterial(profile, {
    color: 0xa99679,
    roughness: 0.88,
    metalness: 0.01,
    clippingPlanes: clipPlanes,
  });

  let vortexTex: THREE.CanvasTexture | null = null;
  let vortexMat: THREE.Material;
  if (profile.useShaderVortex) {
    vortexMat = createFairytaleVortexMaterial(clipPlane);
  } else {
    vortexTex = createSimpleVortexTexture();
    disposables.push(vortexTex);
    vortexMat = new THREE.MeshBasicMaterial({
      map: vortexTex,
      side: THREE.DoubleSide,
      clippingPlanes: clipPlanes,
    });
  }

  disposables.push(
    agedOakPlankMat,
    carvedAntiqueWalnutMat,
    mossyAncientStoneMat,
    antiqueGoldMat,
    oxidizedBronzeMat,
    lanternMat,
    mossInstancedMat,
    ivyLeafInstancedMat,
    fernInstancedMat,
    woodyVineMat,
    hangingMossMat,
    mushroomCapMat,
    mushroomStemMat,
    vortexMat
  );

  // Batch static doorway sub-meshes by material so the entire portal renders in ~10 merged draw calls!
  const doorBuckets = new Map<THREE.Material, THREE.BufferGeometry[]>();

  // 1. Stone Threshold Dais & Flagstones
  const baseW = DOOR_INNER_HALF_W * 2 + 1.18;
  const plinthCoreGeo = new THREE.BoxGeometry(baseW, 0.16, 0.74);
  pushToMaterialBucket(doorBuckets, mossyAncientStoneMat, plinthCoreGeo, [0, 0.08, 0]);

  const paverCount = 8;
  const paverW = (baseW - 0.12) / paverCount;
  const paverGeo = new THREE.CylinderGeometry(paverW * 0.48, paverW * 0.53, 0.14, 8);
  for (let i = 0; i < paverCount; i += 1) {
    const px = -baseW * 0.5 + 0.06 + (i + 0.5) * paverW;
    pushToMaterialBucket(doorBuckets, mossyAncientStoneMat, paverGeo, [px, 0.072, 0.3], undefined, [1.0, 1.0, 0.48]);
  }

  const upperStepGeo = new THREE.BoxGeometry(baseW - 0.3, 0.11, 0.54);
  pushToMaterialBucket(doorBuckets, mossyAncientStoneMat, upperStepGeo, [0, 0.21, 0]);

  const sillTrimGeo = new THREE.BoxGeometry(baseW - 0.24, 0.036, 0.58);
  pushToMaterialBucket(doorBuckets, oxidizedBronzeMat, sillTrimGeo, [0, 0.275, 0]);
  plinthCoreGeo.dispose();
  paverGeo.dispose();
  upperStepGeo.dispose();
  sillTrimGeo.dispose();

  // 2. Fluted Woodland Columns + Hanging Lanterns
  const pillarBaseY = 0.28;
  const coreShaftGeo = new THREE.CylinderGeometry(0.14, 0.16, DOOR_STRAIGHT_H, 12);
  const fluteRibGeo = new THREE.CylinderGeometry(0.032, 0.037, DOOR_STRAIGHT_H - 0.22, 6);
  const roundBase1Geo = new THREE.CylinderGeometry(0.24, 0.275, 0.1, 12);
  const roundBase2Geo = new THREE.CylinderGeometry(0.2, 0.23, 0.1, 12);
  const collarTorusGeo = new THREE.TorusGeometry(0.178, 0.026, 8, 16);
  collarTorusGeo.rotateX(Math.PI / 2);
  const lotusCapGeo = new THREE.CylinderGeometry(0.26, 0.17, 0.19, 12);
  const capScrollGeo = new THREE.TorusGeometry(0.056, 0.017, 6, 12);
  const abacusGeo = new THREE.BoxGeometry(0.48, 0.065, 0.48);

  const globeGeo = new THREE.SphereGeometry(0.102, 12, 10);
  const globeBandGeo = new THREE.TorusGeometry(0.108, 0.013, 6, 14);
  const globeCapGeo = new THREE.SphereGeometry(0.098, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.55);
  const globeDropGeo = new THREE.SphereGeometry(0.03, 8, 6);

  for (const side of [-1, 1] as const) {
    const px = side * (DOOR_INNER_HALF_W + 0.2);
    pushToMaterialBucket(doorBuckets, agedOakPlankMat, coreShaftGeo, [px, pillarBaseY + DOOR_STRAIGHT_H * 0.5, 0]);

    for (let rIdx = 0; rIdx < 8; rIdx += 1) {
      const a = (rIdx / 8) * Math.PI * 2;
      pushToMaterialBucket(doorBuckets, carvedAntiqueWalnutMat, fluteRibGeo, [
        px + Math.cos(a) * 0.138,
        pillarBaseY + DOOR_STRAIGHT_H * 0.5,
        Math.sin(a) * 0.138,
      ]);
    }

    pushToMaterialBucket(doorBuckets, mossyAncientStoneMat, roundBase1Geo, [px, pillarBaseY + 0.05, 0]);
    pushToMaterialBucket(doorBuckets, carvedAntiqueWalnutMat, roundBase2Geo, [px, pillarBaseY + 0.14, 0]);
    pushToMaterialBucket(doorBuckets, oxidizedBronzeMat, collarTorusGeo, [px, pillarBaseY + 0.2, 0]);
    pushToMaterialBucket(doorBuckets, oxidizedBronzeMat, collarTorusGeo, [px, pillarBaseY + DOOR_STRAIGHT_H * 0.52, 0]);
    pushToMaterialBucket(doorBuckets, carvedAntiqueWalnutMat, lotusCapGeo, [px, pillarBaseY + DOOR_STRAIGHT_H - 0.07, 0]);

    for (const scrollSide of [-1, 1] as const) {
      pushToMaterialBucket(doorBuckets, antiqueGoldMat, capScrollGeo, [
        px + scrollSide * 0.205,
        pillarBaseY + DOOR_STRAIGHT_H - 0.018,
        0.14,
      ]);
    }

    pushToMaterialBucket(doorBuckets, mossyAncientStoneMat, abacusGeo, [px, pillarBaseY + DOOR_STRAIGHT_H + 0.032, 0]);

    const bracketY = pillarBaseY + DOOR_STRAIGHT_H + 0.06;
    const armCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(px + side * 0.1, bracketY - 0.1, 0.05),
      new THREE.Vector3(px + side * 0.22, bracketY + 0.03, 0.05),
      new THREE.Vector3(px + side * 0.34, bracketY + 0.17, 0.05),
      new THREE.Vector3(px + side * 0.32, bracketY + 0.1, 0.05),
    ]);
    const armGeo = new THREE.TubeGeometry(armCurve, 14, 0.018, 5, false);
    pushToMaterialBucket(doorBuckets, oxidizedBronzeMat, armGeo);
    armGeo.dispose();

    const lx = px + side * 0.32;
    const ly = bracketY - 0.025;
    pushToMaterialBucket(doorBuckets, lanternMat, globeGeo, [lx, ly, 0.05]);
    pushToMaterialBucket(doorBuckets, oxidizedBronzeMat, globeBandGeo, [lx, ly, 0.05], [Math.PI / 2, 0, 0]);
    pushToMaterialBucket(doorBuckets, oxidizedBronzeMat, globeBandGeo, [lx, ly, 0.05]);
    pushToMaterialBucket(doorBuckets, antiqueGoldMat, globeCapGeo, [lx, ly + 0.05, 0.05]);
    pushToMaterialBucket(doorBuckets, oxidizedBronzeMat, globeDropGeo, [lx, ly - 0.115, 0.05]);
  }

  coreShaftGeo.dispose();
  fluteRibGeo.dispose();
  roundBase1Geo.dispose();
  roundBase2Geo.dispose();
  collarTorusGeo.dispose();
  lotusCapGeo.dispose();
  capScrollGeo.dispose();
  abacusGeo.dispose();
  globeGeo.dispose();
  globeBandGeo.dispose();
  globeCapGeo.dispose();
  globeDropGeo.dispose();

  // 3. Fairytale Archway Bands (Multi-material — kept intact cleanly)
  const springY = pillarBaseY + DOOR_STRAIGHT_H + 0.05;
  const innerW = DOOR_INNER_HALF_W;
  const midW = DOOR_INNER_HALF_W + 0.2;
  const outerW = DOOR_INNER_HALF_W + 0.39;
  const innerApexY = DOOR_APEX_H - springY;
  const midApexY = innerApexY + 0.21;
  const outerApexY = innerApexY + 0.41;

  const makeFairytaleArchBand = (
    wOut: number,
    yOut: number,
    wIn: number,
    yIn: number,
    depth: number,
    bevel: number
  ) => {
    const sh = new THREE.Shape();
    sh.moveTo(-wOut, 0);
    sh.quadraticCurveTo(-wOut * 1.01, yOut * 0.84, 0, yOut);
    sh.quadraticCurveTo(wOut * 1.01, yOut * 0.84, wOut, 0);
    sh.lineTo(wIn, 0);
    sh.quadraticCurveTo(wIn * 0.98, yIn * 0.82, 0, yIn);
    sh.quadraticCurveTo(-wIn * 0.98, yIn * 0.82, -wIn, 0);
    sh.closePath();

    const useBevel = profile.doorBevelEnabled && bevel > 0;
    const geo = new THREE.ExtrudeGeometry(sh, {
      depth,
      bevelEnabled: useBevel,
      bevelThickness: useBevel ? bevel : 0,
      bevelSize: useBevel ? bevel * 0.9 : 0,
      bevelSegments: profile.archBevelSegments,
      curveSegments: profile.archCurveSegments,
    });
    geo.translate(0, 0, -depth * 0.5);
    geo.computeVertexNormals();
    const pos = geo.attributes.position;
    const norm = geo.attributes.normal;
    const uv = geo.attributes.uv;
    for (let i = 0; i < pos.count; i += 1) {
      if (Math.abs(norm.getZ(i)) > 0.45) {
        uv.setXY(
          i,
          ((pos.getX(i) + wOut) / (wOut * 2)) * 2.1,
          (pos.getY(i) / yOut) * 1.35
        );
      } else {
        const arcParam = Math.atan2(pos.getY(i), pos.getX(i)) / Math.PI;
        uv.setXY(i, arcParam * 2.4, (pos.getZ(i) + depth * 0.5) * 3.0);
      }
    }
    uv.needsUpdate = true;
    return geo;
  };

  const outerArchGeo = makeFairytaleArchBand(outerW, outerApexY, midW, midApexY, 0.34, 0.03);
  const outerArchMesh = new THREE.Mesh(
    outerArchGeo,
    profile.doorBevelEnabled ? [carvedAntiqueWalnutMat, oxidizedBronzeMat] : carvedAntiqueWalnutMat
  );
  outerArchMesh.position.set(0, springY, 0);
  doorGroup.add(outerArchMesh);

  const midArchGeo = makeFairytaleArchBand(
    midW + 0.018,
    midApexY + 0.018,
    innerW + 0.075,
    innerApexY + 0.075,
    0.26,
    0.022
  );
  const midArchMesh = new THREE.Mesh(
    midArchGeo,
    profile.doorBevelEnabled ? [agedOakPlankMat, oxidizedBronzeMat] : agedOakPlankMat
  );
  midArchMesh.position.set(0, springY, 0);
  doorGroup.add(midArchMesh);

  const innerBronzeGeo = makeFairytaleArchBand(
    innerW + 0.078,
    innerApexY + 0.08,
    innerW,
    innerApexY,
    0.29,
    0.014
  );
  const innerBronzeMesh = new THREE.Mesh(innerBronzeGeo, antiqueGoldMat);
  innerBronzeMesh.position.set(0, springY, 0.006);
  doorGroup.add(innerBronzeMesh);
  disposables.push(outerArchGeo, midArchGeo, innerBronzeGeo);

  // Arch Pearl Beads, Curls, Keystone Medallion & Apex Crown (all merged!)
  const pearlBeadGeo = new THREE.SphereGeometry(0.026, 8, 6);
  const scrollCurlGeo = new THREE.TorusGeometry(0.056, 0.015, 6, 12, Math.PI * 1.45);
  for (const side of [-1, 1] as const) {
    const beadW = (midW + innerW + 0.075) * 0.5;
    const beadY = (midApexY + innerApexY + 0.075) * 0.5;
    for (let b = 0; b < 7; b += 1) {
      const t = 0.08 + (b / 7) * 0.82;
      const pt = evalQuadBezier2D(
        side * beadW,
        0,
        side * beadW * 0.99,
        beadY * 0.83,
        0,
        beadY,
        t
      );
      pushToMaterialBucket(doorBuckets, antiqueGoldMat, pearlBeadGeo, [pt.x, springY + pt.y, 0.145]);
    }
    for (let sc = 0; sc < 4; sc += 1) {
      const t = 0.16 + (sc / 4) * 0.68;
      const pt = evalQuadBezier2D(
        side * outerW,
        0,
        side * outerW * 1.01,
        outerApexY * 0.84,
        0,
        outerApexY,
        t
      );
      const len = Math.hypot(pt.tx, pt.ty) || 1;
      const nx = side === 1 ? pt.ty / len : -pt.ty / len;
      const ny = side === 1 ? -pt.tx / len : pt.tx / len;
      pushToMaterialBucket(
        doorBuckets,
        oxidizedBronzeMat,
        scrollCurlGeo,
        [pt.x + nx * 0.022, springY + pt.y + ny * 0.022, 0.045],
        [0, 0, Math.atan2(ny, nx) + (side === 1 ? -0.9 : 0.9)]
      );
    }
  }

  const medallionGeo = new THREE.CylinderGeometry(0.165, 0.175, 0.1, 18);
  medallionGeo.rotateX(Math.PI / 2);
  pushToMaterialBucket(doorBuckets, mossyAncientStoneMat, medallionGeo, [0, springY + outerApexY - 0.15, 0.175]);

  const medallionRingGeo = new THREE.TorusGeometry(0.165, 0.022, 8, 18);
  pushToMaterialBucket(doorBuckets, antiqueGoldMat, medallionRingGeo, [0, springY + outerApexY - 0.15, 0.215]);

  const crescentGeo = new THREE.TorusGeometry(0.074, 0.019, 6, 14, Math.PI * 1.3);
  pushToMaterialBucket(doorBuckets, antiqueGoldMat, crescentGeo, [-0.012, springY + outerApexY - 0.15, 0.23], [0, 0, Math.PI * 0.35]);

  const starOrbGeo = new THREE.SphereGeometry(0.032, 10, 8);
  pushToMaterialBucket(doorBuckets, lanternMat, starOrbGeo, [0.03, springY + outerApexY - 0.145, 0.232]);

  const crownOuterGeo = new THREE.TorusGeometry(0.18, 0.024, 8, 20);
  pushToMaterialBucket(doorBuckets, antiqueGoldMat, crownOuterGeo, [0, springY + outerApexY + 0.145, 0.02]);

  const crownInnerGeo = new THREE.TorusGeometry(0.122, 0.015, 6, 16, Math.PI * 1.35);
  pushToMaterialBucket(doorBuckets, oxidizedBronzeMat, crownInnerGeo, [0, springY + outerApexY + 0.145, 0.028], [0, 0, Math.PI * 0.82]);

  const crownOrbGeo = new THREE.SphereGeometry(0.074, 12, 10);
  pushToMaterialBucket(doorBuckets, lanternMat, crownOrbGeo, [0, springY + outerApexY + 0.145, 0.02]);

  for (const s of [-1, 1] as const) {
    pushToMaterialBucket(
      doorBuckets,
      oxidizedBronzeMat,
      scrollCurlGeo,
      [s * 0.225, springY + outerApexY + 0.09, 0.02],
      [0, 0, s === 1 ? -0.5 : 2.3]
    );
  }

  pearlBeadGeo.dispose();
  scrollCurlGeo.dispose();
  medallionGeo.dispose();
  medallionRingGeo.dispose();
  crescentGeo.dispose();
  starOrbGeo.dispose();
  crownOuterGeo.dispose();
  crownInnerGeo.dispose();
  crownOrbGeo.dispose();

  // 4. Portal Vortex Arch Interior
  const totalPortalH = DOOR_STRAIGHT_H + 0.05 + innerApexY;
  const portalShape = new THREE.Shape();
  portalShape.moveTo(-innerW, 0);
  portalShape.lineTo(-innerW, DOOR_STRAIGHT_H + 0.05);
  portalShape.quadraticCurveTo(
    -innerW * 0.98,
    DOOR_STRAIGHT_H + 0.05 + innerApexY * 0.82,
    0,
    totalPortalH
  );
  portalShape.quadraticCurveTo(
    innerW * 0.98,
    DOOR_STRAIGHT_H + 0.05 + innerApexY * 0.82,
    innerW,
    DOOR_STRAIGHT_H + 0.05
  );
  portalShape.lineTo(innerW, 0);
  portalShape.closePath();

  const portalPlaneGeo = new THREE.ShapeGeometry(portalShape, profile.archCurveSegments);
  const pUv = portalPlaneGeo.attributes.uv;
  const pPos = portalPlaneGeo.attributes.position;
  for (let i = 0; i < pPos.count; i += 1) {
    pUv.setXY(i, (pPos.getX(i) + innerW) / (innerW * 2), pPos.getY(i) / totalPortalH);
  }
  pUv.needsUpdate = true;
  const portalPlane = new THREE.Mesh(portalPlaneGeo, vortexMat);
  portalPlane.position.set(0, pillarBaseY, -0.07);
  doorGroup.add(portalPlane);
  disposables.push(portalPlaneGeo);

  // 5. Swinging Double Wooden Doors (Each leaf merges static trim/rivets/hinges into 3 batched draw calls!)
  const leafW = innerW - 0.014;
  const leafArchStart = DOOR_STRAIGHT_H + 0.05;

  const studButtonGeo = new THREE.SphereGeometry(0.018, 6, 5);
  const hingeStrapGeo = new THREE.BoxGeometry(0.3, 0.056, 0.135);
  const hingeCurlGeo = new THREE.TorusGeometry(0.044, 0.013, 6, 12, Math.PI * 1.35);
  const rosettePlateGeo = new THREE.CylinderGeometry(0.076, 0.084, 0.026, 12);
  rosettePlateGeo.rotateX(Math.PI / 2);
  const knockerRingGeo = new THREE.TorusGeometry(0.07, 0.018, 8, 16);
  const blossomCenterGeo = new THREE.SphereGeometry(0.036, 8, 6);
  const mossMoundGeo = createOrganicMossMoundGeometry(profile.mossIcoDetail);
  const ivyLeafGeo = createWoodlandIvyLeafGeometry();
  const fernFrondGeo = createWoodlandFernFrondGeometry();

  disposables.push(mossMoundGeo, ivyLeafGeo, fernFrondGeo);

  const mossPalette = [
    new THREE.Color(0x7e946c),
    new THREE.Color(0x96ad7d),
    new THREE.Color(0xb0c28e),
    new THREE.Color(0x889e74),
    new THREE.Color(0xc4d09d),
    new THREE.Color(0x738a63),
  ];
  const ivyPalette = [
    new THREE.Color(0x7d9772),
    new THREE.Color(0x98b285),
    new THREE.Color(0xb0c697),
    new THREE.Color(0x8aa379),
    new THREE.Color(0xc2d2a6),
    new THREE.Color(0x708a66),
  ];

  const makeFairytaleWoodenLeaf = (side: 'left' | 'right') => {
    const dir = side === 'left' ? 1 : -1;
    const pivot = new THREE.Group();
    pivot.position.set(side === 'left' ? -innerW : innerW, pillarBaseY, 0.05);
    const leafBuckets = new Map<THREE.Material, THREE.BufferGeometry[]>();

    const buildLeafOutline = () => {
      const sh = new THREE.Shape();
      const xCenter = dir * leafW;
      const yApex = totalPortalH - 0.016;
      if (side === 'left') {
        sh.moveTo(0, 0);
        sh.lineTo(xCenter, 0);
        sh.lineTo(xCenter, yApex);
        sh.quadraticCurveTo(
          xCenter * 0.06,
          leafArchStart + (yApex - leafArchStart) * 0.82,
          0,
          leafArchStart
        );
        sh.lineTo(0, 0);
      } else {
        sh.moveTo(0, 0);
        sh.lineTo(0, leafArchStart);
        sh.quadraticCurveTo(
          xCenter * 0.06,
          leafArchStart + (yApex - leafArchStart) * 0.82,
          xCenter,
          yApex
        );
        sh.lineTo(xCenter, 0);
        sh.closePath();
      }
      return sh;
    };

    // Layer 1: Oak plank core
    const coreShape = buildLeafOutline();
    const coreGeo = new THREE.ExtrudeGeometry(coreShape, {
      depth: 0.052,
      bevelEnabled: false,
      curveSegments: profile.archCurveSegments,
    });
    coreGeo.translate(0, 0, -0.026);
    const cPos = coreGeo.attributes.position;
    const cUv = coreGeo.attributes.uv;
    for (let i = 0; i < cPos.count; i += 1) {
      cUv.setXY(i, Math.abs(cPos.getX(i)) * 1.4, cPos.getY(i) * 0.62);
    }
    cUv.needsUpdate = true;
    pivot.add(new THREE.Mesh(coreGeo, agedOakPlankMat));
    disposables.push(coreGeo);

    // Layer 2: Carved walnut perimeter frame
    const frameShape = buildLeafOutline();
    const uX0 = dir * 0.125;
    const uX1 = dir * (leafW - 0.1);
    const uY0 = 1.3;
    const uYSpring = leafArchStart - 0.05;
    const uYApex = totalPortalH - 0.18;

    const upperHole = new THREE.Path();
    if (side === 'left') {
      upperHole.moveTo(uX0, uY0);
      upperHole.lineTo(uX0, uYSpring);
      upperHole.quadraticCurveTo(uX0 + (uX1 - uX0) * 0.08, uYSpring + (uYApex - uYSpring) * 0.82, uX1, uYApex);
      upperHole.lineTo(uX1, uY0);
      upperHole.closePath();
    } else {
      upperHole.moveTo(uX0, uY0);
      upperHole.lineTo(uX1, uY0);
      upperHole.lineTo(uX1, uYApex);
      upperHole.quadraticCurveTo(uX0 + (uX1 - uX0) * 0.08, uYSpring + (uYApex - uYSpring) * 0.82, uX0, uYSpring);
      upperHole.closePath();
    }
    frameShape.holes.push(upperHole);

    const lowerHole = new THREE.Path();
    const lY0 = 0.2;
    const lY1 = 1.08;
    if (side === 'left') {
      lowerHole.moveTo(uX0, lY0);
      lowerHole.lineTo(uX0, lY1);
      lowerHole.lineTo(uX1, lY1);
      lowerHole.lineTo(uX1, lY0);
      lowerHole.closePath();
    } else {
      lowerHole.moveTo(uX0, lY0);
      lowerHole.lineTo(uX1, lY0);
      lowerHole.lineTo(uX1, lY1);
      lowerHole.lineTo(uX0, lY1);
      lowerHole.closePath();
    }
    frameShape.holes.push(lowerHole);

    const frameGeo = new THREE.ExtrudeGeometry(frameShape, {
      depth: 0.1,
      bevelEnabled: profile.doorBevelEnabled,
      bevelSize: profile.doorBevelEnabled ? 0.016 : 0,
      bevelThickness: profile.doorBevelEnabled ? 0.016 : 0,
      bevelSegments: profile.doorBevelEnabled ? 1 : 0,
      curveSegments: profile.archCurveSegments,
    });
    frameGeo.translate(0, 0, -0.05);
    frameGeo.computeVertexNormals();
    const fPos = frameGeo.attributes.position;
    const fNorm = frameGeo.attributes.normal;
    const fUv = frameGeo.attributes.uv;
    for (let i = 0; i < fPos.count; i += 1) {
      if (Math.abs(fNorm.getZ(i)) > 0.45) {
        fUv.setXY(i, Math.abs(fPos.getX(i)) * 1.45, fPos.getY(i) * 0.65);
      } else {
        fUv.setXY(i, (fPos.getX(i) + fPos.getY(i)) * 1.25, (fPos.getZ(i) + 0.06) * 4.0);
      }
    }
    fUv.needsUpdate = true;
    pivot.add(
      new THREE.Mesh(
        frameGeo,
        profile.doorBevelEnabled ? [carvedAntiqueWalnutMat, oxidizedBronzeMat] : carvedAntiqueWalnutMat
      )
    );
    disposables.push(frameGeo);

    // Layer 3 & 4: Batched coffers, filigree arches, rivets, ring pulls & strap hinges
    const panelMidX = dir * (0.125 + (leafW - 0.225) * 0.5);
    const panelW = leafW - 0.225;
    const lowerTrimW = panelW - 0.036;
    const lowerTrimH = lY1 - lY0 - 0.036;
    const lowerTrimShape = new THREE.Shape();
    lowerTrimShape.moveTo(-lowerTrimW * 0.5, -lowerTrimH * 0.5);
    lowerTrimShape.lineTo(lowerTrimW * 0.5, -lowerTrimH * 0.5);
    lowerTrimShape.lineTo(lowerTrimW * 0.5, lowerTrimH * 0.5);
    lowerTrimShape.lineTo(-lowerTrimW * 0.5, lowerTrimH * 0.5);
    lowerTrimShape.closePath();
    const lowerTrimHole = new THREE.Path();
    lowerTrimHole.moveTo(-lowerTrimW * 0.5 + 0.03, -lowerTrimH * 0.5 + 0.03);
    lowerTrimHole.lineTo(-lowerTrimW * 0.5 + 0.03, lowerTrimH * 0.5 - 0.03);
    lowerTrimHole.lineTo(lowerTrimW * 0.5 - 0.03, lowerTrimH * 0.5 - 0.03);
    lowerTrimHole.lineTo(lowerTrimW * 0.5 - 0.03, -lowerTrimH * 0.5 + 0.03);
    lowerTrimHole.closePath();
    lowerTrimShape.holes.push(lowerTrimHole);

    const lowerTrimGeo = new THREE.ExtrudeGeometry(lowerTrimShape, {
      depth: 0.026,
      bevelEnabled: false,
    });
    lowerTrimGeo.translate(0, 0, -0.013);
    const cofferGeo = new THREE.BoxGeometry(lowerTrimW * 0.76, lowerTrimH * 0.78, 0.032);
    const cofferRingGeo = new THREE.TorusGeometry(0.068, 0.012, 6, 14);
    const upperPlaqueGeo = new THREE.BoxGeometry(panelW * 0.68, 0.78, 0.028);
    const upperDiamondGeo = new THREE.BoxGeometry(0.11, 0.11, 0.036);

    const archW = panelW * 0.39;
    const fairyArchGeo = new THREE.TubeGeometry(
      new THREE.CatmullRomCurve3([
        new THREE.Vector3(panelMidX - dir * archW, uY0 + 0.05, 0),
        new THREE.Vector3(panelMidX - dir * archW, uY0 + 0.56, 0),
        new THREE.Vector3(panelMidX - dir * archW * 0.45, uY0 + 0.87, 0),
        new THREE.Vector3(panelMidX + dir * archW * 0.45, uY0 + 0.87, 0),
        new THREE.Vector3(panelMidX + dir * archW, uY0 + 0.56, 0),
        new THREE.Vector3(panelMidX + dir * archW, uY0 + 0.05, 0),
      ]),
      18,
      0.015,
      5,
      false
    );
    const branchGeo = new THREE.TubeGeometry(
      new THREE.CatmullRomCurve3([
        new THREE.Vector3(panelMidX, uY0 + 0.07, 0),
        new THREE.Vector3(panelMidX - dir * 0.065, uY0 + 0.3, 0),
        new THREE.Vector3(panelMidX + dir * 0.062, uY0 + 0.55, 0),
        new THREE.Vector3(panelMidX - dir * 0.03, uY0 + 0.78, 0),
        new THREE.Vector3(panelMidX + dir * 0.035, uY0 + 0.96, 0),
      ]),
      16,
      0.011,
      5,
      false
    );

    for (const faceZ of [1, -1] as const) {
      const zRecess = faceZ * 0.031;
      pushToMaterialBucket(leafBuckets, oxidizedBronzeMat, lowerTrimGeo, [panelMidX, (lY0 + lY1) * 0.5, zRecess + faceZ * 0.008]);
      pushToMaterialBucket(leafBuckets, carvedAntiqueWalnutMat, cofferGeo, [panelMidX, (lY0 + lY1) * 0.5, zRecess + faceZ * 0.006]);
      pushToMaterialBucket(leafBuckets, oxidizedBronzeMat, cofferRingGeo, [panelMidX, (lY0 + lY1) * 0.5, zRecess + faceZ * 0.024]);
      pushToMaterialBucket(leafBuckets, antiqueGoldMat, blossomCenterGeo, [panelMidX, (lY0 + lY1) * 0.5, zRecess + faceZ * 0.024], undefined, [0.82, 0.82, 0.45]);

      pushToMaterialBucket(leafBuckets, carvedAntiqueWalnutMat, upperPlaqueGeo, [panelMidX, uY0 + 0.48, zRecess + faceZ * 0.004]);
      pushToMaterialBucket(leafBuckets, oxidizedBronzeMat, fairyArchGeo, [0, 0, zRecess + faceZ * 0.015]);
      pushToMaterialBucket(leafBuckets, antiqueGoldMat, branchGeo, [0, 0, zRecess + faceZ * 0.018]);
      pushToMaterialBucket(leafBuckets, carvedAntiqueWalnutMat, upperDiamondGeo, [panelMidX, uY0 + 0.52, zRecess + faceZ * 0.016], [0, 0, Math.PI / 4]);
      pushToMaterialBucket(leafBuckets, oxidizedBronzeMat, blossomCenterGeo, [panelMidX, uY0 + 0.52, zRecess + faceZ * 0.032], undefined, [0.75, 0.75, 0.42]);

      for (let st = 0; st < 8; st += 1) {
        pushToMaterialBucket(leafBuckets, oxidizedBronzeMat, studButtonGeo, [dir * 0.062, 0.22 + st * 0.24, faceZ * 0.066], undefined, [1, 1, 0.65]);
      }

      const ringX = dir * (leafW - 0.14);
      pushToMaterialBucket(leafBuckets, oxidizedBronzeMat, rosettePlateGeo, [ringX, 1.18, faceZ * 0.068]);
      pushToMaterialBucket(leafBuckets, antiqueGoldMat, knockerRingGeo, [ringX, 1.12, faceZ * 0.085]);
    }

    for (const hy of [0.44, 1.54]) {
      pushToMaterialBucket(leafBuckets, oxidizedBronzeMat, hingeStrapGeo, [dir * 0.15, hy, 0]);
      for (const faceZ of [1, -1] as const) {
        pushToMaterialBucket(leafBuckets, antiqueGoldMat, hingeCurlGeo, [dir * 0.3, hy + 0.044, faceZ * 0.064], [0, 0, dir === 1 ? -0.4 : 2.2]);
        pushToMaterialBucket(leafBuckets, antiqueGoldMat, hingeCurlGeo, [dir * 0.3, hy - 0.044, faceZ * 0.064], [0, 0, dir === 1 ? 2.5 : -0.7]);
        pushToMaterialBucket(leafBuckets, antiqueGoldMat, studButtonGeo, [dir * 0.29, hy, faceZ * 0.072]);
      }
    }

    lowerTrimGeo.dispose();
    cofferGeo.dispose();
    cofferRingGeo.dispose();
    upperPlaqueGeo.dispose();
    upperDiamondGeo.dispose();
    fairyArchGeo.dispose();
    branchGeo.dispose();

    const leafVinePts =
      side === 'left'
        ? [
            new THREE.Vector3(0.05, 0.16, 0.072),
            new THREE.Vector3(0.14, 0.44, 0.072),
            new THREE.Vector3(0.28, 0.74, 0.066),
            new THREE.Vector3(0.22, 1.08, 0.072),
            new THREE.Vector3(0.36, 1.42, 0.064),
          ]
        : [
            new THREE.Vector3(-0.06, 1.92, 0.072),
            new THREE.Vector3(-0.18, 1.74, 0.07),
            new THREE.Vector3(-0.34, 1.54, 0.066),
            new THREE.Vector3(-0.26, 1.24, 0.072),
            new THREE.Vector3(-0.14, 0.96, 0.068),
          ];
    const leafVineCurve = new THREE.CatmullRomCurve3(leafVinePts);
    const leafVineGeo = new THREE.TubeGeometry(leafVineCurve, 14, 0.011, 5, false);
    pushToMaterialBucket(leafBuckets, woodyVineMat, leafVineGeo);
    leafVineGeo.dispose();

    flushMaterialBuckets(leafBuckets, pivot, disposables);

    // Door Moss & Ivy InstancedMeshes
    const doorMossSpots: Array<[number, number, number, number, number]> =
      side === 'left'
        ? [
            [0.09, 0.14, 0.068, 1.35, 0.85],
            [0.24, 0.11, 0.064, 1.25, 0.72],
            [0.14, 0.24, 0.062, 0.95, 0.75],
            [0.44, 0.12, 0.062, 1.05, 0.65],
            [0.11, 1.14, 0.064, 1.1, 0.8],
            [0.16, 1.24, 0.056, 0.85, 0.72],
            [0.12, 1.98, 0.062, 1.15, 0.78],
            [0.26, 2.24, 0.06, 1.0, 0.72],
            [0.48, 2.48, 0.062, 1.15, 0.75],
            [0.64, 2.56, 0.058, 0.9, 0.65],
          ]
        : [
            [-0.1, 0.13, 0.068, 1.3, 0.82],
            [-0.28, 0.11, 0.064, 1.15, 0.7],
            [-0.52, 0.12, 0.062, 0.95, 0.65],
            [-0.13, 0.48, 0.064, 1.05, 0.75],
            [-0.12, 1.58, 0.064, 1.12, 0.78],
            [-0.18, 1.72, 0.056, 0.88, 0.7],
            [-0.22, 2.18, 0.062, 1.1, 0.78],
            [-0.44, 2.44, 0.06, 1.05, 0.72],
            [-0.62, 2.54, 0.058, 0.92, 0.66],
          ];

    const leafMossMesh = new THREE.InstancedMesh(mossMoundGeo, mossInstancedMat, doorMossSpots.length);
    const leafDummy = new THREE.Object3D();
    doorMossSpots.forEach(([mx, my, mz, sx, sy], idx) => {
      leafDummy.position.set(mx, my, mz);
      leafDummy.rotation.set(idx * 0.4, idx * 0.7, idx * 0.5);
      leafDummy.scale.set(sx, sy, 0.52);
      leafDummy.updateMatrix();
      leafMossMesh.setMatrixAt(idx, leafDummy.matrix);
      leafMossMesh.setColorAt(idx, mossPalette[idx % mossPalette.length]);
    });
    leafMossMesh.instanceMatrix.needsUpdate = true;
    if (leafMossMesh.instanceColor) leafMossMesh.instanceColor.needsUpdate = true;
    pivot.add(leafMossMesh);

    const doorLeafCount = Math.max(8, Math.round(16 * profile.leafRatio));
    const doorIvyLeaves = new THREE.InstancedMesh(ivyLeafGeo, ivyLeafInstancedMat, doorLeafCount);
    for (let li = 0; li < doorLeafCount; li += 1) {
      const t = 0.06 + (li / Math.max(1, doorLeafCount - 1)) * 0.9;
      const pt = leafVineCurve.getPoint(t);
      const flip = li % 2 === 0 ? 1 : -1;
      leafDummy.position.set(pt.x + flip * 0.025, pt.y + (li % 3 - 1) * 0.018, pt.z + 0.012);
      leafDummy.rotation.set(0.18 + (li % 3) * 0.14, flip * 0.35, flip * (0.55 + (li % 4) * 0.25));
      leafDummy.scale.setScalar(0.68 + (li % 4) * 0.16);
      leafDummy.updateMatrix();
      doorIvyLeaves.setMatrixAt(li, leafDummy.matrix);
      doorIvyLeaves.setColorAt(li, ivyPalette[(li + (side === 'left' ? 0 : 2)) % ivyPalette.length]);
    }
    doorIvyLeaves.instanceMatrix.needsUpdate = true;
    if (doorIvyLeaves.instanceColor) doorIvyLeaves.instanceColor.needsUpdate = true;
    pivot.add(doorIvyLeaves);

    return pivot;
  };

  studButtonGeo.dispose();
  hingeStrapGeo.dispose();
  hingeCurlGeo.dispose();
  rosettePlateGeo.dispose();
  knockerRingGeo.dispose();
  blossomCenterGeo.dispose();

  const leftLeafPivot = makeFairytaleWoodenLeaf('left');
  const rightLeafPivot = makeFairytaleWoodenLeaf('right');
  doorGroup.add(leftLeafPivot, rightLeafPivot);

  // 6. Lush 3D Woodland Moss Cushions, Vines, Ferns & Mushrooms (all static stems batched!)
  const botDummy = new THREE.Object3D();
  const mossEntries: Array<{
    pos: [number, number, number];
    scale: [number, number, number];
    rot: [number, number, number];
  }> = [];

  for (let i = 0; i < 30; i += 1) {
    const frac = i / 29;
    const x = -baseW * 0.48 + frac * baseW * 0.96;
    const isFlank = Math.abs(x) > DOOR_INNER_HALF_W * 0.68;
    const zBase = isFlank ? 0.25 + hash2(i, 1.3) * 0.14 : 0.32 + hash2(i, 2.7) * 0.07;
    const yBase = isFlank ? 0.14 + hash2(i, 3.1) * 0.08 : 0.1 + hash2(i, 4.2) * 0.05;
    const s = (isFlank ? 1.25 : 0.85) + hash2(i, 5.5) * 0.55;
    mossEntries.push({
      pos: [x, yBase, zBase],
      scale: [s * 1.35, s * 0.55, s * 0.88],
      rot: [hash2(i, 6.1) * 0.35, hash2(i, 7.2) * Math.PI, hash2(i, 8.3) * 0.25],
    });
  }

  for (const side of [-1, 1] as const) {
    const px = side * (DOOR_INNER_HALF_W + 0.2);
    for (let m = 0; m < 10; m += 1) {
      const a = -0.7 + (m / 9) * 2.4;
      const s = 0.92 + hash2(m + side * 11, 2.1) * 0.52;
      mossEntries.push({
        pos: [
          px + Math.cos(a) * 0.21 * side,
          pillarBaseY + 0.07 + hash2(m, side + 4) * 0.12,
          0.14 + Math.sin(a) * 0.11,
        ],
        scale: [s * 1.18, s * 0.58, s * 0.88],
        rot: [0.2, a, 0.18],
      });
    }
    for (let m = 0; m < 8; m += 1) {
      const ox = -0.22 + (m / 7) * 0.44;
      const s = 0.85 + hash2(m + side * 7, 9.1) * 0.5;
      mossEntries.push({
        pos: [
          px + ox,
          pillarBaseY + DOOR_STRAIGHT_H + 0.068 + hash2(m, 3.3) * 0.03,
          0.16 + hash2(m, 4.9) * 0.07,
        ],
        scale: [s * 1.22, s * 0.56, s * 0.82],
        rot: [0.25, ox * 2.1, 0.12],
      });
    }
  }

  for (const side of [-1, 1] as const) {
    const count = Math.round((side === -1 ? 30 : 26) * Math.max(0.7, profile.leafRatio));
    for (let m = 0; m < count; m += 1) {
      const t = 0.04 + (m / Math.max(1, count - 1)) * 0.92;
      const pt = evalQuadBezier2D(side * outerW, 0, side * outerW * 1.01, outerApexY * 0.84, 0, outerApexY, t);
      const len = Math.hypot(pt.tx, pt.ty) || 1;
      const nx = side === 1 ? pt.ty / len : -pt.ty / len;
      const ny = side === 1 ? -pt.tx / len : pt.tx / len;
      const clump = 0.72 + 0.58 * Math.sin(t * Math.PI * 3.4 + (side === -1 ? 0.5 : 1.9));
      const s = (0.8 + hash2(m * 3, side + 5) * 0.62) * clump;
      mossEntries.push({
        pos: [pt.x + nx * (-0.02 + hash2(m + 2, side + 1) * 0.08), springY + pt.y + ny * (-0.02 + hash2(m + 2, side + 1) * 0.08), 0.08 + hash2(m, side * 9) * 0.1],
        scale: [s * 1.32, s * 0.66, s * 0.78],
        rot: [hash2(m, 1.9) * 0.45, hash2(m, 2.8) * Math.PI, Math.atan2(ny, nx)],
      });
    }
  }

  for (let m = 0; m < 8; m += 1) {
    const a = (m / 8) * Math.PI * 2;
    const s = 0.58 + hash2(m, 12.4) * 0.36;
    mossEntries.push({
      pos: [Math.cos(a) * 0.18, springY + outerApexY - 0.14 + Math.sin(a) * 0.16, 0.18],
      scale: [s * 1.05, s * 0.62, s * 0.52],
      rot: [0.18, a, a],
    });
  }

  const archMossInstanced = new THREE.InstancedMesh(mossMoundGeo, mossInstancedMat, mossEntries.length);
  mossEntries.forEach((entry, i) => {
    botDummy.position.set(...entry.pos);
    botDummy.rotation.set(...entry.rot);
    botDummy.scale.set(...entry.scale);
    botDummy.updateMatrix();
    archMossInstanced.setMatrixAt(i, botDummy.matrix);
    archMossInstanced.setColorAt(i, mossPalette[i % mossPalette.length]);
  });
  archMossInstanced.instanceMatrix.needsUpdate = true;
  if (archMossInstanced.instanceColor) archMossInstanced.instanceColor.needsUpdate = true;
  doorGroup.add(archMossInstanced);

  const allIvyLeafTransforms: Array<{
    pos: THREE.Vector3;
    rot: THREE.Euler;
    scale: number;
  }> = [];

  const addWoodyVineWithLeaves = (
    points: THREE.Vector3[],
    radius: number,
    baseLeafCount: number,
    seedBase: number
  ) => {
    const curve = new THREE.CatmullRomCurve3(points);
    const tubeGeo = new THREE.TubeGeometry(curve, 24, radius, 5, false);
    pushToMaterialBucket(doorBuckets, woodyVineMat, tubeGeo);
    tubeGeo.dispose();

    const leafCount = Math.max(12, Math.round(baseLeafCount * profile.leafRatio));
    for (let i = 0; i < leafCount; i += 1) {
      const t = 0.04 + (i / Math.max(1, leafCount - 1)) * 0.93;
      const pt = curve.getPoint(t);
      const tang = curve.getTangent(t);
      const flip = i % 2 === 0 ? 1 : -1;
      allIvyLeafTransforms.push({
        pos: new THREE.Vector3(
          pt.x + (hash2(i + seedBase, 1.1) - 0.5) * 0.08,
          pt.y + (hash2(i + seedBase, 2.2) - 0.5) * 0.08,
          pt.z + 0.025 + hash2(i + seedBase, 3.3) * 0.04
        ),
        rot: new THREE.Euler(
          0.15 + hash2(i + seedBase, 4.4) * 0.55,
          flip * (0.25 + hash2(i + seedBase, 5.5) * 0.5),
          Math.atan2(tang.y, tang.x) + flip * (0.65 + hash2(i + seedBase, 6.6) * 0.65)
        ),
        scale: 0.78 + hash2(i + seedBase, 7.7) * 0.62,
      });
    }
  };

  for (const side of [-1, 1] as const) {
    const px = side * (DOOR_INNER_HALF_W + 0.2);
    const colPts: THREE.Vector3[] = [];
    for (let s = 0; s <= 20; s += 1) {
      const t = s / 20;
      const angle = t * Math.PI * 2 * 1.9 * side + (side === -1 ? 0.4 : -0.8);
      colPts.push(
        new THREE.Vector3(
          px + Math.cos(angle) * 0.185,
          pillarBaseY + 0.12 + t * (DOOR_STRAIGHT_H - 0.1),
          Math.max(-0.08, Math.sin(angle) * 0.185 + 0.05)
        )
      );
    }
    const midArchW = (outerW + midW) * 0.5;
    const midArchY = (outerApexY + midApexY) * 0.5;
    for (let s = 1; s <= 10; s += 1) {
      const t = (s / 10) * 0.86;
      const pt = evalQuadBezier2D(side * midArchW, 0, side * midArchW, midArchY * 0.84, 0, midArchY, t);
      const wave = Math.sin(t * Math.PI * 4.5 + side) * 0.055;
      colPts.push(new THREE.Vector3(pt.x + wave, springY + pt.y + wave * 0.5, 0.21));
    }
    addWoodyVineWithLeaves(colPts, 0.019, 54, side === -1 ? 10 : 90);
  }

  const crownVinePts: THREE.Vector3[] = [];
  for (let s = 0; s <= 20; s += 1) {
    const u = s / 20;
    const side: -1 | 1 = u < 0.5 ? -1 : 1;
    const t = u < 0.5 ? 0.28 + u * 1.44 : 0.28 + (1 - u) * 1.44;
    const pt = evalQuadBezier2D(
      side * outerW,
      0,
      side * outerW * 1.01,
      outerApexY * 0.84,
      0,
      outerApexY,
      Math.min(1, Math.max(0.24, t))
    );
    crownVinePts.push(
      new THREE.Vector3(pt.x, springY + pt.y + Math.sin(u * Math.PI * 6) * 0.036, 0.17 + Math.cos(u * Math.PI * 4) * 0.025)
    );
  }
  addWoodyVineWithLeaves(crownVinePts, 0.015, 42, 200);

  const tendrilSpecs: Array<[number, number, number, number]> = [
    [-outerW * 0.86, springY + outerApexY * 0.48, 0.18, 0.38],
    [-outerW * 0.62, springY + outerApexY * 0.74, 0.19, 0.34],
    [-outerW * 0.34, springY + outerApexY * 0.9, 0.19, 0.28],
    [outerW * 0.32, springY + outerApexY * 0.9, 0.19, 0.3],
    [outerW * 0.62, springY + outerApexY * 0.74, 0.19, 0.36],
    [outerW * 0.86, springY + outerApexY * 0.48, 0.18, 0.4],
    [-innerW * 0.74, springY + innerApexY * 0.52, 0.17, 0.26],
    [innerW * 0.76, springY + innerApexY * 0.5, 0.17, 0.28],
    [-(DOOR_INNER_HALF_W + 0.14), pillarBaseY + DOOR_STRAIGHT_H + 0.04, 0.18, 0.28],
    [DOOR_INNER_HALF_W + 0.14, pillarBaseY + DOOR_STRAIGHT_H + 0.04, 0.18, 0.28],
  ];

  tendrilSpecs.forEach(([tx, ty, tz, dropLen], idx) => {
    const sway = (idx % 2 === 0 ? 1 : -1) * 0.04;
    const tCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(tx, ty, tz),
      new THREE.Vector3(tx + sway * 0.6, ty - dropLen * 0.36, tz + 0.02),
      new THREE.Vector3(tx - sway * 0.4, ty - dropLen * 0.72, tz + 0.012),
      new THREE.Vector3(tx + sway * 0.3, ty - dropLen, tz + 0.016),
    ]);
    const tGeo = new THREE.TubeGeometry(tCurve, 10, 0.009, 4, false);
    pushToMaterialBucket(doorBuckets, hangingMossMat, tGeo);
    tGeo.dispose();

    const perTendril = profile.tier === 'low' ? 2 : 4;
    for (let lf = 1; lf <= perTendril; lf += 1) {
      const pt = tCurve.getPoint(lf / (perTendril + 0.4));
      allIvyLeafTransforms.push({
        pos: new THREE.Vector3(pt.x, pt.y, pt.z + 0.01),
        rot: new THREE.Euler(0.2, (lf % 2 === 0 ? 1 : -1) * 0.4, Math.PI + (lf % 2 === 0 ? 0.35 : -0.35)),
        scale: 0.62 - lf * 0.05,
      });
    }
  });

  const ivyLeavesInstanced = new THREE.InstancedMesh(ivyLeafGeo, ivyLeafInstancedMat, allIvyLeafTransforms.length);
  allIvyLeafTransforms.forEach((tr, i) => {
    botDummy.position.copy(tr.pos);
    botDummy.rotation.copy(tr.rot);
    botDummy.scale.setScalar(tr.scale);
    botDummy.updateMatrix();
    ivyLeavesInstanced.setMatrixAt(i, botDummy.matrix);
    ivyLeavesInstanced.setColorAt(i, ivyPalette[i % ivyPalette.length]);
  });
  ivyLeavesInstanced.instanceMatrix.needsUpdate = true;
  if (ivyLeavesInstanced.instanceColor) ivyLeavesInstanced.instanceColor.needsUpdate = true;
  doorGroup.add(ivyLeavesInstanced);

  const fernSpecs: Array<[number, number, number, number, number, number]> = [
    [-baseW * 0.48, 0.14, 0.26, 0.25, -0.78, 1.08],
    [-baseW * 0.44, 0.15, 0.32, 0.32, -0.42, 0.92],
    [-baseW * 0.51, 0.12, 0.16, 0.18, -1.15, 0.96],
    [-baseW * 0.39, 0.2, 0.28, 0.38, -0.22, 0.78],
    [-(DOOR_INNER_HALF_W + 0.34), 0.26, 0.22, 0.28, -0.58, 0.85],
    [baseW * 0.48, 0.14, 0.26, 0.25, 0.78, 1.06],
    [baseW * 0.44, 0.15, 0.32, 0.32, 0.44, 0.94],
    [baseW * 0.51, 0.12, 0.16, 0.18, 1.12, 0.92],
    [baseW * 0.39, 0.2, 0.28, 0.38, 0.22, 0.76],
    [DOOR_INNER_HALF_W + 0.34, 0.26, 0.22, 0.28, 0.55, 0.84],
    [-(DOOR_INNER_HALF_W + 0.35), pillarBaseY + DOOR_STRAIGHT_H + 0.06, 0.18, 0.3, -0.82, 0.68],
    [DOOR_INNER_HALF_W + 0.35, pillarBaseY + DOOR_STRAIGHT_H + 0.06, 0.18, 0.3, 0.82, 0.66],
    [-outerW * 0.72, springY + outerApexY * 0.68, 0.14, 0.24, -0.65, 0.58],
    [outerW * 0.72, springY + outerApexY * 0.68, 0.14, 0.24, 0.65, 0.56],
  ];

  const fernsInstanced = new THREE.InstancedMesh(fernFrondGeo, fernInstancedMat, fernSpecs.length);
  fernSpecs.forEach(([fx, fy, fz, rx, ry, sc], i) => {
    botDummy.position.set(fx, fy, fz);
    botDummy.rotation.set(rx, ry, (fx < 0 ? 1 : -1) * 0.22);
    botDummy.scale.setScalar(sc);
    botDummy.updateMatrix();
    fernsInstanced.setMatrixAt(i, botDummy.matrix);
    fernsInstanced.setColorAt(i, ivyPalette[(i + 1) % ivyPalette.length]);
  });
  fernsInstanced.instanceMatrix.needsUpdate = true;
  if (fernsInstanced.instanceColor) fernsInstanced.instanceColor.needsUpdate = true;
  doorGroup.add(fernsInstanced);

  // Mushrooms merged into 2 draw calls
  const mushStemGeo = new THREE.CylinderGeometry(0.013, 0.02, 0.085, 6);
  const mushCapGeo = new THREE.SphereGeometry(0.046, 10, 6, 0, Math.PI * 2, 0, Math.PI * 0.58);
  const mushroomSpots: Array<[number, number, number, number]> = [
    [-baseW * 0.43, 0.16, 0.34, 1.05],
    [-baseW * 0.38, 0.16, 0.36, 0.74],
    [baseW * 0.42, 0.16, 0.34, 0.98],
    [baseW * 0.37, 0.16, 0.36, 0.68],
    [-(DOOR_INNER_HALF_W + 0.32), 0.27, 0.26, 0.78],
  ];
  for (const [mx, my, mz, ms] of mushroomSpots) {
    pushToMaterialBucket(doorBuckets, mushroomStemMat, mushStemGeo, [mx, my + 0.04 * ms, mz], undefined, [ms, ms, ms]);
    pushToMaterialBucket(doorBuckets, mushroomCapMat, mushCapGeo, [mx, my + 0.072 * ms, mz], undefined, [ms * 1.1, ms * 0.85, ms * 1.1]);
  }
  mushStemGeo.dispose();
  mushCapGeo.dispose();

  // Flush all static doorway parts into 1 merged Mesh per material!
  flushMaterialBuckets(doorBuckets, doorGroup, disposables);

  const portalPointLight = new THREE.PointLight(0xffc966, 0, 12.5, 1.45);
  portalPointLight.position.set(0, 1.72, 0.78);
  doorGroup.add(portalPointLight);

  return {
    doorGroup,
    leftLeafPivot,
    rightLeafPivot,
    vortexMat,
    vortexTex,
    lanternMat,
    portalPointLight,
    disposables,
  };
}

export function createBookPortalScene(
  container: HTMLElement,
  optionsOrCb?: BookPortalSceneOptions | (() => void)
): BookPortalSceneController {
  const options: BookPortalSceneOptions =
    typeof optionsOrCb === 'function'
      ? { onTextureUpdated: optionsOrCb }
      : optionsOrCb || {};

  let disposed = false;
  const width = Math.max(1, container.clientWidth || window.innerWidth);
  const height = Math.max(1, container.clientHeight || window.innerHeight);

  const nav = typeof navigator !== 'undefined' ? (navigator as unknown as { hardwareConcurrency?: number; deviceMemory?: number; connection?: { saveData?: boolean } }) : {};
  const winW = typeof window !== 'undefined' ? window.innerWidth : width;
  const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;

  const lowPowerHint = detectPreContextLowPower({
    hardwareConcurrency: nav.hardwareConcurrency,
    deviceMemory: nav.deviceMemory,
    viewportWidth: Math.min(width, winW || width),
    saveData: Boolean(nav.connection?.saveData),
    override: options.qualityOverride ?? null,
  });

  // Single WebGL context (eliminates leak/freeze from probing a throwaway canvas!)
  const renderer = new THREE.WebGLRenderer({
    antialias: !lowPowerHint,
    alpha: false,
    preserveDrawingBuffer: Boolean(options.preserveDrawingBuffer),
    powerPreference: 'high-performance',
  });

  const glCtx = renderer.getContext();
  let gpuRendererStr = '';
  try {
    const dbgExt = glCtx.getExtension('WEBGL_debug_renderer_info');
    gpuRendererStr = String(
      glCtx.getParameter(dbgExt ? dbgExt.UNMASKED_RENDERER_WEBGL : glCtx.RENDERER) ?? ''
    );
  } catch {
    gpuRendererStr = '';
  }
  const isSoftwareGl = /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpuRendererStr);

  const profile = resolvePortalQualityProfile({
    gpuRenderer: gpuRendererStr,
    isSoftwareGl,
    hardwareConcurrency: nav.hardwareConcurrency,
    deviceMemory: nav.deviceMemory,
    viewportWidth: Math.min(width, winW || width),
    devicePixelRatio: dpr,
    saveData: Boolean(nav.connection?.saveData),
    override: options.qualityOverride ?? null,
  });

  const isUltra = profile.tier === 'ultra';
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = isUltra ? 1.18 : 1.04;
  renderer.localClippingEnabled = true;
  renderer.shadowMap.enabled = isUltra;
  if (isUltra) {
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  }
  renderer.setPixelRatio(profile.maxPixelRatio);
  renderer.setSize(width, height);
  renderer.domElement.style.display = 'block';
  renderer.domElement.style.width = '100%';
  renderer.domElement.style.height = '100%';
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x090605);
  scene.fog = new THREE.FogExp2(0x090605, 0.036);

  const disposables: Array<{ dispose: () => void }> = [];

  if (profile.useEnvironmentMap) {
    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const roomEnv = new RoomEnvironment();
    const envTex = pmremGenerator.fromScene(roomEnv, 0.04).texture;
    scene.environment = envTex;
    roomEnv.dispose();
    pmremGenerator.dispose();
    disposables.push(envTex);
  }

  const camera = new THREE.PerspectiveCamera(options.fov ?? 42, width / height, 0.1, 65);
  camera.position.set(-0.78, 4.05, 3.45);
  camera.lookAt(0, 0.06, 0);

  // Boost light subtly when PMREM RoomEnvironment is disabled; add cinema fill & soft shadows in ultra bake
  const hemiLight = new THREE.HemisphereLight(
    0x8ea4c9,
    0x2a1b10,
    isUltra ? 0.72 : profile.useEnvironmentMap ? 0.56 : 0.96
  );
  scene.add(hemiLight);

  const keyLight = new THREE.DirectionalLight(
    0xffdfb0,
    isUltra ? 2.08 : profile.useEnvironmentMap ? 1.68 : 2.02
  );
  keyLight.position.set(4.2, 5.8, 3.8);
  if (isUltra) {
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(2048, 2048);
    keyLight.shadow.camera.near = 1;
    keyLight.shadow.camera.far = 20;
    keyLight.shadow.camera.left = -4.5;
    keyLight.shadow.camera.right = 4.5;
    keyLight.shadow.camera.top = 5.5;
    keyLight.shadow.camera.bottom = -3.5;
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.02;
  }
  scene.add(keyLight);

  const rimLight = new THREE.DirectionalLight(
    0xe6ab52,
    isUltra ? 1.62 : profile.useEnvironmentMap ? 1.24 : 1.45
  );
  rimLight.position.set(-4.8, 3.6, -2.5);
  scene.add(rimLight);

  if (isUltra) {
    const fillLight = new THREE.DirectionalLight(0xffe7c2, 0.62);
    fillLight.position.set(0, 2.4, 5.2);
    scene.add(fillLight);
  }

  const maxAnisotropy = Math.min(
    profile.maxAnisotropy,
    renderer.capabilities.getMaxAnisotropy()
  );
  const checkDisposed = () => disposed;

  // Staggered cached textures: cover upgrades immediately; doorway/parchment stagger across RAF frames!
  const coverAsset = createAntiqueBookCoverTexture(
    profile.coverTexW,
    profile.coverTexH,
    profile.sobelSize,
    maxAnisotropy,
    checkDisposed
  );
  const sharedParchmentPBR = createSharedParchmentTextureSet(
    profile.photoTexSize,
    profile.sobelSize,
    maxAnisotropy,
    checkDisposed
  );
  const oakPlankPBR = createPhotoBackedPBRTextureSet(
    mossyWoodPlanksUrl,
    '#281d15',
    profile.photoTexSize,
    profile.sobelSize,
    maxAnisotropy,
    4.6,
    'mossy_wood',
    1,
    checkDisposed
  );
  const carvedArchWoodPBR = createPhotoBackedPBRTextureSet(
    carvedWoodReliefUrl,
    '#2a1d14',
    profile.photoTexSize,
    profile.sobelSize,
    maxAnisotropy,
    5.2,
    'mossy_wood',
    2,
    checkDisposed
  );
  const warmStonePBR = createPhotoBackedPBRTextureSet(
    mossyStoneArchUrl,
    '#2a2a24',
    profile.photoTexSize,
    profile.sobelSize,
    maxAnisotropy,
    4.4,
    'mossy_stone',
    3,
    checkDisposed
  );

  const metalPBR = createHammeredMetalPBR(maxAnisotropy);
  const spineLeatherPBR = createAntiqueLeatherSpinePBR(
    maxAnisotropy,
    true,
    profile.useNormalMaps
  );
  const backLeatherPBR = createAntiqueLeatherSpinePBR(
    maxAnisotropy,
    false,
    profile.useNormalMaps
  );
  const wovenHeadbandTex = createWovenHeadbandTexture();
  const marbledEndpaperTex = createMarbledEndpaperTexture();
  const pageEdgeTex = createGildedPageEdgeTexture();
  const magicOuterTex = createOrnateMagicMandalaTexture('outer', profile.mandalaSize);
  const magicInnerTex = createOrnateMagicMandalaTexture('inner', profile.mandalaSize);
  const shadowDiscTex = createRadialGlowTexture(
    'shadow',
    'rgba(2, 1, 1, 0.82)',
    'rgba(2, 1, 1, 0.36)',
    'rgba(2, 1, 1, 0)'
  );
  const spineGlowTex = createRadialGlowTexture(
    'spine',
    'rgba(255, 250, 224, 1.0)',
    'rgba(246, 194, 88, 0.62)',
    'rgba(246, 194, 88, 0)'
  );
  const nebulaBackdropTex = createRadialGlowTexture(
    'nebula-v2',
    'rgba(255, 206, 118, 0.52)',
    'rgba(164, 92, 28, 0.22)',
    'rgba(9, 6, 5, 0)'
  );

  const registerPbr = (b: PBRTextureBundle) => {
    disposables.push(b.map);
    if (b.normalMap) disposables.push(b.normalMap);
    if (b.roughnessMap) disposables.push(b.roughnessMap);
  };
  registerPbr(coverAsset);
  registerPbr(sharedParchmentPBR);
  registerPbr(oakPlankPBR);
  registerPbr(carvedArchWoodPBR);
  registerPbr(warmStonePBR);

  disposables.push(
    metalPBR.normalMap,
    metalPBR.roughnessMap,
    spineLeatherPBR.map,
    backLeatherPBR.map,
    wovenHeadbandTex,
    marbledEndpaperTex,
    pageEdgeTex,
    magicOuterTex,
    magicInnerTex,
    shadowDiscTex,
    spineGlowTex,
    nebulaBackdropTex
  );
  if (spineLeatherPBR.normalMap) disposables.push(spineLeatherPBR.normalMap);
  if (spineLeatherPBR.roughnessMap) disposables.push(spineLeatherPBR.roughnessMap);
  if (backLeatherPBR.normalMap) disposables.push(backLeatherPBR.normalMap);
  if (backLeatherPBR.roughnessMap) disposables.push(backLeatherPBR.roughnessMap);

  const backLeatherMat = buildSurfaceMaterial(profile, {
    color: 0xffffff,
    map: backLeatherPBR.map,
    normalMap: backLeatherPBR.normalMap,
    normalScale: [1.4, 1.4],
    roughness: 1.0,
    roughnessMap: backLeatherPBR.roughnessMap,
    metalness: 0.08,
  });
  const antiqueSpineMat = buildSurfaceMaterial(profile, {
    color: 0xffffff,
    map: spineLeatherPBR.map,
    normalMap: spineLeatherPBR.normalMap,
    normalScale: [1.75, 1.75],
    roughness: 1.0,
    roughnessMap: spineLeatherPBR.roughnessMap,
    metalness: 0.22,
  });
  const frontCoverFaceMat = buildSurfaceMaterial(profile, {
    color: 0xffffff,
    map: coverAsset.map,
    normalMap: coverAsset.normalMap,
    normalScale: [0.95, 0.95],
    roughness: 1.0,
    roughnessMap: coverAsset.roughnessMap,
    metalness: 0.18,
  });
  const endpaperMat = buildSurfaceMaterial(profile, {
    color: 0xffffff,
    map: marbledEndpaperTex,
    roughness: 0.84,
    metalness: 0.06,
  });
  const antiqueGoldFilletMat = buildSurfaceMaterial(profile, {
    color: 0xd8a84e,
    normalMap: metalPBR.normalMap,
    normalScale: [0.9, 0.9],
    roughness: 0.42,
    roughnessMap: metalPBR.roughnessMap,
    metalness: 0.86,
  });
  const headbandMat = buildSurfaceMaterial(profile, {
    color: 0xffffff,
    map: wovenHeadbandTex,
    roughness: 0.88,
    metalness: 0.05,
  });
  const pageEdgeMat = buildSurfaceMaterial(profile, {
    color: 0xffffff,
    map: pageEdgeTex,
    roughness: 0.84,
    metalness: 0.1,
  });
  const parchmentMat = buildSurfaceMaterial(profile, {
    color: 0xffffff,
    map: sharedParchmentPBR.map,
    normalMap: sharedParchmentPBR.normalMap,
    normalScale: [0.95, 0.95],
    roughness: 1.0,
    roughnessMap: sharedParchmentPBR.roughnessMap,
    metalness: 0.04,
    side: THREE.DoubleSide,
  });

  disposables.push(
    backLeatherMat,
    antiqueSpineMat,
    frontCoverFaceMat,
    endpaperMat,
    antiqueGoldFilletMat,
    headbandMat,
    pageEdgeMat,
    parchmentMat
  );

  // Soft Warm Mystical Atmospheric Halo Behind Scene
  const backdropGeo = new THREE.PlaneGeometry(16, 12);
  const backdropMat = new THREE.MeshBasicMaterial({
    map: nebulaBackdropTex,
    transparent: true,
    opacity: 0.48,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const backdropMesh = new THREE.Mesh(backdropGeo, backdropMat);
  backdropMesh.position.set(0, 0.85, -3.8);
  scene.add(backdropMesh);
  disposables.push(backdropGeo, backdropMat);

  // Book Root Group
  const bookRoot = new THREE.Group();
  scene.add(bookRoot);

  const shadowGeo = new THREE.CircleGeometry(3.6, 24);
  shadowGeo.rotateX(-Math.PI / 2);
  const shadowMat = new THREE.MeshBasicMaterial({
    map: shadowDiscTex,
    transparent: true,
    depthWrite: false,
    opacity: 0.78,
  });
  const contactShadow = new THREE.Mesh(shadowGeo, shadowMat);
  contactShadow.position.set(0, -0.34, 0.1);
  bookRoot.add(contactShadow);
  disposables.push(shadowGeo, shadowMat);

  // 1. Back Cover + Batched Pebbled-Leather Spine, Raised Hubs & Headbands
  const backCoverGeo = new THREE.BoxGeometry(COVER_W, COVER_T, COVER_H);
  const backCover = new THREE.Mesh(backCoverGeo, backLeatherMat);
  backCover.position.set(COVER_W * 0.5, -COVER_T * 0.5, 0);
  bookRoot.add(backCover);
  disposables.push(backCoverGeo);

  const spineGroup = new THREE.Group();
  spineGroup.position.set(0.01, STACK_H * 0.5, 0);
  bookRoot.add(spineGroup);

  const spineRadius = STACK_H * 0.62;
  const spineGeo = new THREE.CylinderGeometry(
    spineRadius,
    spineRadius,
    COVER_H,
    18,
    1,
    false,
    Math.PI,
    Math.PI
  );
  spineGeo.rotateX(Math.PI / 2);
  spineGroup.add(new THREE.Mesh(spineGeo, antiqueSpineMat));
  disposables.push(spineGeo);

  const spineBuckets = new Map<THREE.Material, THREE.BufferGeometry[]>();
  const leatherHubGeo = new THREE.TorusGeometry(spineRadius + 0.01, 0.03, 8, 16, Math.PI);
  leatherHubGeo.rotateZ(Math.PI / 2);
  const goldFilletGeo = new THREE.TorusGeometry(spineRadius + 0.012, 0.0085, 6, 16, Math.PI);
  goldFilletGeo.rotateZ(Math.PI / 2);
  for (const rz of [-0.94, -0.32, 0.32, 0.94]) {
    pushToMaterialBucket(spineBuckets, backLeatherMat, leatherHubGeo, [-0.004, 0, rz]);
    for (const offset of [-0.034, 0.034]) {
      pushToMaterialBucket(spineBuckets, antiqueGoldFilletMat, goldFilletGeo, [-0.004, 0, rz + offset]);
    }
  }
  const headbandGeo = new THREE.TorusGeometry(spineRadius * 0.82, 0.02, 6, 16, Math.PI);
  headbandGeo.rotateZ(Math.PI / 2);
  for (const hz of [-(PAGE_H * 0.5 - 0.008), PAGE_H * 0.5 - 0.008]) {
    pushToMaterialBucket(spineBuckets, headbandMat, headbandGeo, [0.015, 0, hz]);
  }
  leatherHubGeo.dispose();
  goldFilletGeo.dispose();
  headbandGeo.dispose();
  flushMaterialBuckets(spineBuckets, spineGroup, disposables);

  // 2. Stationary Right Page Stack + Curved Page (shared parchment material)
  const rightStackGeo = new THREE.BoxGeometry(PAGE_W, STACK_H, PAGE_H);
  const rightStack = new THREE.Mesh(rightStackGeo, [
    pageEdgeMat,
    pageEdgeMat,
    parchmentMat,
    pageEdgeMat,
    pageEdgeMat,
    pageEdgeMat,
  ]);
  rightStack.position.set(PAGE_W * 0.5 + 0.02, STACK_H * 0.5, 0);
  bookRoot.add(rightStack);

  const curvedRightGeo = createCurvedOpenPageGeometry(1, 0.12, profile.pageGridSegX);
  const curvedRightPage = new THREE.Mesh(curvedRightGeo, parchmentMat);
  curvedRightPage.position.set(0.02, STACK_H + 0.004, 0);
  curvedRightPage.visible = false;
  bookRoot.add(curvedRightPage);
  disposables.push(rightStackGeo, curvedRightGeo);

  // 3. Left Resting Page Stack & Curved Page (mirrors UVs cleanly on same shared parchment!)
  const leftOpenGroup = new THREE.Group();
  leftOpenGroup.visible = false;
  bookRoot.add(leftOpenGroup);

  const leftStackGeo = new THREE.BoxGeometry(PAGE_W, STACK_H * 0.85, PAGE_H);
  mirrorTopFaceU(leftStackGeo);
  const leftStack = new THREE.Mesh(leftStackGeo, [
    pageEdgeMat,
    pageEdgeMat,
    parchmentMat,
    pageEdgeMat,
    pageEdgeMat,
    pageEdgeMat,
  ]);
  leftStack.position.set(-(PAGE_W * 0.5 + 0.02), STACK_H * 0.425 + 0.008, 0);
  leftOpenGroup.add(leftStack);

  const curvedLeftGeo = createCurvedOpenPageGeometry(-1, 0.12, profile.pageGridSegX);
  const curvedLeftPage = new THREE.Mesh(curvedLeftGeo, parchmentMat);
  curvedLeftPage.position.set(-0.02, STACK_H * 0.85 + 0.012, 0);
  leftOpenGroup.add(curvedLeftPage);
  disposables.push(leftStackGeo, curvedLeftGeo);

  // 4. Hinged Antique Embossed Front Hardcover
  const frontCoverPivot = new THREE.Group();
  frontCoverPivot.position.set(0, STACK_H + COVER_T * 0.5 + 0.012, 0);
  bookRoot.add(frontCoverPivot);

  const frontCoverGeo = new THREE.BoxGeometry(COVER_W, COVER_T, COVER_H);
  const frontCoverMesh = new THREE.Mesh(frontCoverGeo, [
    backLeatherMat,
    backLeatherMat,
    frontCoverFaceMat,
    endpaperMat,
    backLeatherMat,
    backLeatherMat,
  ]);
  frontCoverMesh.position.set(COVER_W * 0.5, 0, 0);
  frontCoverPivot.add(frontCoverMesh);
  disposables.push(frontCoverGeo);

  // 5. Three Hinged Blank Turning Pages
  const turningPages: Array<{
    pivot: THREE.Group;
    geo: THREE.BufferGeometry;
    mesh: THREE.Mesh;
  }> = [];
  for (let idx = 0; idx < 3; idx += 1) {
    const pivot = new THREE.Group();
    pivot.position.set(0, STACK_H + 0.012 + (2 - idx) * 0.008, 0);
    const geo = new THREE.PlaneGeometry(PAGE_W, PAGE_H, profile.pageGridSegX, 2);
    geo.rotateX(-Math.PI / 2);
    geo.translate(PAGE_W * 0.5, 0, 0);
    const mesh = new THREE.Mesh(geo, parchmentMat);
    pivot.add(mesh);
    bookRoot.add(pivot);
    turningPages.push({ pivot, geo, mesh });
    disposables.push(geo);
  }

  // 6. Spine Rift Glow & Magic Circle / Aura (GLSL on high/medium, cheap additive textures on low!)
  const spineAuraGeo = new THREE.PlaneGeometry(1.55, PAGE_H * 0.98);
  spineAuraGeo.rotateX(-Math.PI / 2);
  const spineAuraMat = new THREE.MeshBasicMaterial({
    map: spineGlowTex,
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const spineAuraMesh = new THREE.Mesh(spineAuraGeo, spineAuraMat);
  spineAuraMesh.position.set(0, STACK_H + 0.142, 0);
  bookRoot.add(spineAuraMesh);

  const magicOuterGeo = new THREE.PlaneGeometry(3.45, 3.45);
  magicOuterGeo.rotateX(-Math.PI / 2);
  const magicOuterMat: THREE.Material = profile.useShaderMandala
    ? createMagicCircleShaderMaterial(magicOuterTex, 1.0)
    : new THREE.MeshBasicMaterial({
        map: magicOuterTex,
        color: 0xffd27a,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
  const magicOuterMesh = new THREE.Mesh(magicOuterGeo, magicOuterMat);
  magicOuterMesh.position.set(0, STACK_H + 0.148, -0.05);
  magicOuterMesh.visible = false;
  bookRoot.add(magicOuterMesh);

  const magicInnerGeo = new THREE.PlaneGeometry(2.55, 2.55);
  magicInnerGeo.rotateX(-Math.PI / 2);
  const magicInnerMat: THREE.Material = profile.useShaderMandala
    ? createMagicCircleShaderMaterial(magicInnerTex, -1.0)
    : new THREE.MeshBasicMaterial({
        map: magicInnerTex,
        color: 0xffe49e,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
  const magicInnerMesh = new THREE.Mesh(magicInnerGeo, magicInnerMat);
  magicInnerMesh.position.set(0, STACK_H + 0.156, -0.05);
  magicInnerMesh.visible = false;
  bookRoot.add(magicInnerMesh);

  const emergeRingGeo = new THREE.PlaneGeometry(3.2, 2.2);
  emergeRingGeo.rotateX(-Math.PI / 2);
  let emergeRingMat: THREE.Material;
  if (profile.useShaderMandala) {
    emergeRingMat = createSoftEmergenceAuraMaterial();
  } else {
    const auraTex = createEmergenceAuraTexture();
    disposables.push(auraTex);
    emergeRingMat = new THREE.MeshBasicMaterial({
      map: auraTex,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
  }
  const emergeRingMesh = new THREE.Mesh(emergeRingGeo, emergeRingMat);
  emergeRingMesh.position.set(0, STACK_H + 0.162, -0.05);
  emergeRingMesh.visible = false;
  bookRoot.add(emergeRingMesh);

  disposables.push(
    spineAuraGeo,
    spineAuraMat,
    magicOuterGeo,
    magicOuterMat,
    magicInnerGeo,
    magicInnerMat,
    emergeRingGeo,
    emergeRingMat
  );

  // 7. Volumetric Golden Fairytale God-Ray Light Shafts (3 on low tier, 5 on med/high)
  const lightBeamMat = createLightBeamMaterial();
  const beamGroup = new THREE.Group();
  beamGroup.position.set(0, STACK_H + 0.12, -0.14);
  beamGroup.visible = false;
  bookRoot.add(beamGroup);

  const beamConfigs = profile.tier === 'low'
    ? [
        { w: 2.2, h: 4.9, x: 0, rotZ: 0, rotY: 0 },
        { w: 1.5, h: 4.5, x: -0.35, rotZ: 0.24, rotY: 0.18 },
        { w: 1.5, h: 4.5, x: 0.35, rotZ: -0.24, rotY: -0.18 },
      ]
    : [
        { w: 2.2, h: 4.9, x: 0, rotZ: 0, rotY: 0 },
        { w: 1.5, h: 4.5, x: -0.35, rotZ: 0.24, rotY: 0.18 },
        { w: 1.5, h: 4.5, x: 0.35, rotZ: -0.24, rotY: -0.18 },
        { w: 1.15, h: 4.1, x: -0.68, rotZ: 0.46, rotY: 0.32 },
        { w: 1.15, h: 4.1, x: 0.68, rotZ: -0.46, rotY: -0.32 },
      ];
  for (const cfg of beamConfigs) {
    const bGeo = new THREE.PlaneGeometry(cfg.w, cfg.h);
    bGeo.translate(0, cfg.h * 0.5, 0);
    const bMesh = new THREE.Mesh(bGeo, lightBeamMat);
    bMesh.position.x = cfg.x;
    bMesh.rotation.set(0, cfg.rotY, cfg.rotZ);
    beamGroup.add(bMesh);
    disposables.push(bGeo);
  }
  disposables.push(lightBeamMat);

  // 8. Batched Woodland Portal Doorway
  const pageClipPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  const portalAssembly = buildFairytaleWonderlandPortal(
    profile,
    pageClipPlane,
    oakPlankPBR,
    carvedArchWoodPBR,
    warmStonePBR,
    metalPBR
  );
  portalAssembly.doorGroup.position.set(0, -DOOR_TOTAL_H - 0.15, -0.06);
  portalAssembly.doorGroup.visible = false;
  bookRoot.add(portalAssembly.doorGroup);
  disposables.push(...portalAssembly.disposables);

  // 9. Helical Rising Golden Fairy-Sparks (Tier-scaled count + direct Matrix4 writes!)
  const MAX_MOTES = profile.moteCount;
  let activeMoteCount = MAX_MOTES;
  const moteGeo = new THREE.SphereGeometry(isUltra ? 0.018 : 0.017, isUltra ? 8 : 5, isUltra ? 8 : 5);
  const moteMat = new THREE.MeshBasicMaterial({
    color: 0xffd778,
    transparent: true,
    opacity: 0.94,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const moteInstanced = new THREE.InstancedMesh(moteGeo, moteMat, MAX_MOTES);
  moteInstanced.count = activeMoteCount;
  moteInstanced.frustumCulled = false;
  bookRoot.add(moteInstanced);
  disposables.push(moteGeo, moteMat);

  const moteSeeds = Array.from({ length: MAX_MOTES }, (_, i) => {
    const s1 = Math.sin(i * 12.9898) * 43758.5453;
    const s2 = Math.sin(i * 78.233) * 43758.5453;
    const s3 = Math.sin(i * 39.425) * 43758.5453;
    return {
      r1: s1 - Math.floor(s1),
      r2: s2 - Math.floor(s2),
      r3: s3 - Math.floor(s3),
    };
  });

  if (isUltra) {
    bookRoot.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh)) return;
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      const isOpaquePbr = mats.every(
        (m) =>
          m &&
          !(m instanceof THREE.MeshBasicMaterial) &&
          !(m instanceof THREE.ShaderMaterial) &&
          !m.transparent
      );
      if (isOpaquePbr) {
        obj.castShadow = true;
        obj.receiveShadow = true;
      }
    });
  }

  // Pre-compile all shader programs at mount time (while doorway & magic circle are temporarily visible)
  // so mid-timeline phase transitions NEVER trigger synchronous shader compile hitches!
  portalAssembly.doorGroup.visible = true;
  magicOuterMesh.visible = true;
  magicInnerMesh.visible = true;
  emergeRingMesh.visible = true;
  beamGroup.visible = true;
  leftOpenGroup.visible = true;
  curvedRightPage.visible = true;
  turningPages[0].pivot.visible = true;
  renderer.compile(scene, camera);
  portalAssembly.doorGroup.visible = false;
  magicOuterMesh.visible = false;
  magicInnerMesh.visible = false;
  emergeRingMesh.visible = false;
  beamGroup.visible = false;
  leftOpenGroup.visible = false;
  curvedRightPage.visible = false;
  turningPages[0].pivot.visible = false;

  const coverReady = coverAsset.ready.then(() => {
    if (!disposed) options.onTextureUpdated?.();
  });
  const ready = Promise.all([
    coverReady,
    sharedParchmentPBR.ready,
    oakPlankPBR.ready,
    carvedArchWoodPBR.ready,
    warmStonePBR.ready,
  ]).then(() => {
    if (!disposed) options.onTextureUpdated?.();
  });

  // Pre-allocated scratch helpers (Zero GC in render loop)
  const _moteMat4 = new THREE.Matrix4();
  const _clipPoint = new THREE.Vector3();
  const _clipNormal = new THREE.Vector3();
  const _doorTopLocal = new THREE.Vector3(0, DOOR_TOTAL_H + 0.16, 0);
  const _doorTopWorld = new THREE.Vector3();
  const lastFlipProgress: [number, number, number] = [-1, -1, -1];

  let viewportW = width;
  let viewportH = height;

  const renderFrame = (
    frame: BookPortalFrameState,
    elapsedSec: number
  ): QuoteAnchorPosition => {
    bookRoot.position.set(frame.bookOffsetX, -0.28, 0);
    bookRoot.rotation.set(frame.bookTiltX, frame.bookSwayY, 0);
    bookRoot.updateMatrixWorld(true);

    _clipPoint.set(0, STACK_H + 0.08, 0).applyMatrix4(bookRoot.matrixWorld);
    _clipNormal
      .set(0, 1, 0)
      .transformDirection(bookRoot.matrixWorld)
      .normalize();
    pageClipPlane.setFromNormalAndCoplanarPoint(_clipNormal, _clipPoint);

    const coverOpenFraction = Math.min(1, frame.coverOpenAngle / Math.PI);
    frontCoverPivot.rotation.z = frame.coverOpenAngle;
    frontCoverPivot.position.y =
      (STACK_H + COVER_T * 0.5 + 0.012) * (1 - coverOpenFraction) +
      -COVER_T * 0.5 * coverOpenFraction;

    spineGroup.position.y =
      STACK_H * 0.5 * (1 - coverOpenFraction) + -COVER_T * 1.45 * coverOpenFraction;
    spineGroup.rotation.z = coverOpenFraction * (Math.PI * 0.5);

    curvedRightPage.visible = frame.coverOpenAngle > 0.18;
    if (curvedRightPage.visible) {
      const archReveal = Math.min(1, (frame.coverOpenAngle - 0.18) / 0.65);
      curvedRightPage.scale.set(1, Math.max(0.05, archReveal), 1);
    }

    const leftVisible = frame.pageFlipProgress[0] > 0.42;
    leftOpenGroup.visible = leftVisible;
    if (leftVisible) {
      const stackGrow = Math.min(1, (frame.pageFlipProgress[0] - 0.42) / 0.58);
      leftOpenGroup.scale.set(1, Math.max(0.18, stackGrow), 1);
    }

    for (let i = 0; i < turningPages.length; i += 1) {
      const t = frame.pageFlipProgress[i];
      const page = turningPages[i];
      page.pivot.visible = frame.coverOpenAngle > 0.28 && t < 0.992;
      if (page.pivot.visible) {
        page.pivot.rotation.z = t * Math.PI * 0.965;
        if (Math.abs(t - lastFlipProgress[i]) >= 0.0005) {
          lastFlipProgress[i] = t;
          updateTurningPageGeometry(page.geo, t);
        }
      }
    }

    spineAuraMesh.visible = frame.spineGlow > 0.005;
    if (spineAuraMesh.visible) {
      spineAuraMat.opacity = frame.spineGlow * 0.36;
      spineAuraMesh.scale.set(0.7 + frame.spineGlow * 1.05, 1, 1);
    }

    const mc = frame.magicCircleIntensity;
    const mcScale = frame.magicCircleScale;
    magicOuterMesh.visible = mc > 0.005;
    magicInnerMesh.visible = mc > 0.005;
    if (mc > 0.005) {
      magicOuterMesh.scale.setScalar(mcScale);
      magicOuterMesh.rotation.y = elapsedSec * 0.34;
      magicInnerMesh.scale.setScalar(mcScale * 0.96);
      magicInnerMesh.rotation.y = -elapsedSec * 0.56;

      if (magicOuterMat instanceof THREE.ShaderMaterial) {
        magicOuterMat.uniforms.uTime.value = elapsedSec;
        magicOuterMat.uniforms.uOpacity.value = mc;
      } else {
        (magicOuterMat as THREE.MeshBasicMaterial).opacity = mc * 0.92;
      }

      if (magicInnerMat instanceof THREE.ShaderMaterial) {
        magicInnerMat.uniforms.uTime.value = elapsedSec;
        magicInnerMat.uniforms.uOpacity.value = mc;
      } else {
        (magicInnerMat as THREE.MeshBasicMaterial).opacity = mc * 0.92;
      }
    }

    const er = frame.emergenceRingIntensity;
    emergeRingMesh.visible = er > 0.005;
    if (er > 0.005) {
      emergeRingMesh.scale.setScalar(0.45 + mcScale * 0.62);
      if (emergeRingMat instanceof THREE.ShaderMaterial) {
        emergeRingMat.uniforms.uTime.value = elapsedSec;
        emergeRingMat.uniforms.uOpacity.value = er;
      } else {
        (emergeRingMat as THREE.MeshBasicMaterial).opacity = er * 0.68;
      }
    }

    beamGroup.visible = frame.lightBeamIntensity > 0.01;
    if (beamGroup.visible) {
      lightBeamMat.uniforms.uTime.value = elapsedSec;
      lightBeamMat.uniforms.uIntensity.value = frame.lightBeamIntensity;
    }
    backdropMat.opacity = 0.38 + frame.lightBeamIntensity * 0.56;

    const rise = frame.doorRiseProgress;
    if (rise <= 0.002) {
      portalAssembly.doorGroup.visible = false;
      portalAssembly.portalPointLight.intensity = 0;
    } else {
      portalAssembly.doorGroup.visible = true;
      const startY = STACK_H + 0.08 - DOOR_TOTAL_H;
      const settledY = STACK_H + 0.09;
      const hoverBreath =
        rise > 0.92
          ? Math.sin(elapsedSec * 1.8) * 0.022 * ((rise - 0.92) / 0.08)
          : 0;
      const currentDoorY = startY + (settledY - startY) * rise + hoverBreath;
      portalAssembly.doorGroup.position.set(0, currentDoorY, -0.06);

      portalAssembly.leftLeafPivot.rotation.y = -frame.doorLeafAngle;
      portalAssembly.rightLeafPivot.rotation.y = frame.doorLeafAngle;

      if (portalAssembly.vortexMat instanceof THREE.ShaderMaterial) {
        portalAssembly.vortexMat.uniforms.uTime.value = elapsedSec;
        portalAssembly.vortexMat.uniforms.uRadiance.value = frame.portalRadiance;
      } else if (portalAssembly.vortexTex) {
        portalAssembly.vortexTex.rotation = elapsedSec * 0.35;
        (portalAssembly.vortexMat as THREE.MeshBasicMaterial).color.setScalar(
          0.74 + frame.portalRadiance * 0.34
        );
      }

      if ('emissiveIntensity' in portalAssembly.lanternMat) {
        (portalAssembly.lanternMat as THREE.MeshStandardMaterial).emissiveIntensity =
          1.45 + 0.45 * Math.sin(elapsedSec * 3.2) + frame.portalRadiance * 0.9;
      }
      portalAssembly.portalPointLight.intensity =
        Math.min(1, rise * 1.3) * (1.2 + frame.portalRadiance * 2.4);
    }

    const sparkStrength =
      frame.coverOpenAngle < 0.25 ? 0.72 : Math.max(0.68, frame.spineGlow);
    moteMat.opacity = Math.min(0.96, sparkStrength * 0.95);
    const isActivelyRising =
      frame.doorRiseProgress > 0.02 && frame.doorRiseProgress < 0.98;
    const spiralCutoff = Math.round(activeMoteCount * 0.56);

    const te = _moteMat4.elements;
    for (let i = 0; i < activeMoteCount; i += 1) {
      const seed = moteSeeds[i];
      const speed = isActivelyRising ? 0.34 : 0.16;
      const cycle = (seed.r2 + elapsedSec * (speed + seed.r3 * 0.16)) % 1;

      let mx = 0;
      let my = 0;
      let mz = 0;
      if (i < spiralCutoff && (frame.magicCircleIntensity > 0.05 || frame.doorRiseProgress > 0.1)) {
        const helixAngle =
          seed.r1 * Math.PI * 2 +
          elapsedSec * (1.1 + seed.r3 * 0.9) +
          cycle * 4.2;
        const radius = (0.98 + seed.r3 * 0.72) * (1.08 - cycle * 0.22);
        mx = Math.cos(helixAngle) * radius;
        my = STACK_H + 0.16 + cycle * (1.5 + frame.doorRiseProgress * 2.55);
        mz = Math.sin(helixAngle) * radius * 0.65 - 0.05;
      } else {
        mx = (seed.r1 - 0.5) * 5.2 + Math.sin(elapsedSec * 1.4 + i) * 0.18;
        my = 0.25 + cycle * (2.2 + frame.doorRiseProgress * 2.3);
        mz = (seed.r3 - 0.5) * 3.0;
        if (frame.coverOpenAngle < 0.25 && Math.abs(mx) < 1.35 && Math.abs(mz) < 1.65) {
          mx += mx >= 0 ? 1.45 : -1.45;
        }
      }

      const twinkle = Math.max(
        0.001,
        (0.45 + 0.55 * Math.sin(elapsedSec * 3.8 + i * 1.7)) *
          Math.sin(cycle * Math.PI) *
          (0.55 + sparkStrength * 0.85)
      );

      // Direct scale+translate Matrix4 write (zero Object3D.updateMatrix overhead)
      te[0] = twinkle; te[1] = 0;       te[2] = 0;       te[3] = 0;
      te[4] = 0;       te[5] = twinkle; te[6] = 0;       te[7] = 0;
      te[8] = 0;       te[9] = 0;       te[10] = twinkle; te[11] = 0;
      te[12] = mx;     te[13] = my;     te[14] = mz;     te[15] = 1;
      moteInstanced.setMatrixAt(i, _moteMat4);
    }
    moteInstanced.instanceMatrix.needsUpdate = true;

    camera.position.set(
      frame.cameraPos.x,
      frame.cameraPos.y,
      frame.cameraPos.z
    );
    camera.lookAt(
      frame.cameraTarget.x,
      frame.cameraTarget.y,
      frame.cameraTarget.z
    );
    camera.updateMatrixWorld();

    renderer.render(scene, camera);

    if (rise <= 0.85) {
      return {
        x: viewportW * 0.5,
        y: 170,
        visible: false,
      };
    }

    _doorTopWorld.copy(_doorTopLocal);
    portalAssembly.doorGroup.localToWorld(_doorTopWorld);
    _doorTopWorld.project(camera);

    const screenX = (_doorTopWorld.x * 0.5 + 0.5) * viewportW;
    const screenY = (-_doorTopWorld.y * 0.5 + 0.5) * viewportH;

    return {
      x: Math.min(viewportW * 0.84, Math.max(viewportW * 0.16, screenX)),
      y: Math.min(viewportH * 0.48, Math.max(195, screenY)),
      visible: rise > 0.88,
    };
  };

  const resize = (newW: number, newH: number) => {
    viewportW = Math.max(1, newW);
    viewportH = Math.max(1, newH);
    camera.aspect = viewportW / viewportH;
    camera.updateProjectionMatrix();
    renderer.setSize(viewportW, viewportH);
  };

  const stepDownQuality = () => {
    if (disposed) return;
    const targetDpr = Math.min(renderer.getPixelRatio(), 0.8);
    if (targetDpr < renderer.getPixelRatio()) {
      renderer.setPixelRatio(targetDpr);
    }
    if (activeMoteCount > 16) {
      activeMoteCount = 16;
      moteInstanced.count = activeMoteCount;
    }
  };

  const getStats = (): BookPortalSceneStats => ({
    tier: profile.tier,
    drawCalls: renderer.info.render.calls,
    triangles: renderer.info.render.triangles,
    pixelRatio: renderer.getPixelRatio(),
    activeMotes: activeMoteCount,
  });

  const dispose = () => {
    disposed = true;
    for (const item of disposables) {
      item.dispose();
    }
    renderer.dispose();
    if (renderer.domElement.parentNode === container) {
      container.removeChild(renderer.domElement);
    }
  };

  return {
    renderFrame,
    resize,
    coverReady,
    ready,
    isSoftwareGl,
    qualityTier: profile.tier,
    stepDownQuality,
    getStats,
    dispose,
  };
}
