import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const dirname = path.dirname(fileURLToPath(import.meta.url));
const WEB_ROOT = path.resolve(dirname, '..');
const OUT_DIR = path.join(WEB_ROOT, 'public', 'portal');
const SCRATCH_DIR =
  'C:/Users/dquoc/.gemini/antigravity/brain/951e9464-7961-443e-8c90-40bfbcd390f2/scratch/portal-frames';
const FFMPEG =
  'C:/Users/dquoc/AppData/Local/ms-playwright/ffmpeg-1013/ffmpeg-win64.exe';
const BASE_URL = process.env.PORTAL_CAPTURE_URL || 'http://127.0.0.1:5189';

const FPS = 60;
const DURATION_MS = 8300;
const TOTAL_FRAMES = Math.round((DURATION_MS / 1000) * FPS); // 498 frames

const MODES = [
  {
    name: 'desktop',
    width: 1280,
    height: 720,
    crf: 31,
    fallbackCrf: 34,
    targetBitrate: '2600k',
    maxBitrate: '3600k',
    bufSize: '5200k',
    maxBytes: 4.5 * 1024 * 1024,
    tileColumns: '2',
    videoOut: path.join(OUT_DIR, 'book-portal-desktop.webm'),
    posterOut: path.join(OUT_DIR, 'book-portal-desktop-poster.jpg'),
    doorPosterOut: path.join(OUT_DIR, 'book-portal-desktop-door.jpg'),
  },
  {
    name: 'mobile',
    width: 540,
    height: 960,
    crf: 33,
    fallbackCrf: 35,
    targetBitrate: '1500k',
    maxBitrate: '2200k',
    bufSize: '3000k',
    maxBytes: 2.5 * 1024 * 1024,
    tileColumns: '1',
    videoOut: path.join(OUT_DIR, 'book-portal-mobile.webm'),
    posterOut: path.join(OUT_DIR, 'book-portal-mobile-poster.jpg'),
    doorPosterOut: path.join(OUT_DIR, 'book-portal-mobile-door.jpg'),
  },
];

async function launchCaptureBrowser() {
  const chromeExe = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
  const commonArgs = [
    '--use-gl=angle',
    '--use-angle=d3d11',
    '--enable-webgl',
    '--ignore-gpu-blocklist',
  ];

  if (fs.existsSync(chromeExe)) {
    try {
      return await chromium.launch({
        headless: true,
        executablePath: chromeExe,
        args: commonArgs,
      });
    } catch (err) {
      console.warn('Chrome ANGLE launch failed, falling back:', err.message);
    }
  }

  try {
    return await chromium.launch({
      headless: true,
      args: commonArgs,
    });
  } catch (err) {
    console.warn('Chromium ANGLE launch failed, falling back to default:', err.message);
    return await chromium.launch({ headless: true });
  }
}

function encodeMjpegToWebM({
  mjpegPath,
  outFile,
  crf,
  targetBitrate = '2600k',
  maxBitrate = '3600k',
  bufSize = '5200k',
  tileColumns,
}) {
  const args = [
    '-y',
    '-f',
    'image2pipe',
    '-vcodec',
    'mjpeg',
    '-framerate',
    String(FPS),
    '-i',
    mjpegPath,
    '-vf',
    'scale=in_range=full:out_range=tv',
    '-c:v',
    'libvpx-vp9',
    '-crf',
    String(crf),
    '-b:v',
    targetBitrate,
    '-maxrate',
    maxBitrate,
    '-bufsize',
    bufSize,
    '-deadline',
    'good',
    '-row-mt',
    '1',
    '-tile-columns',
    tileColumns,
    '-cpu-used',
    '4',
    '-g',
    '120',
    '-pix_fmt',
    'yuv420p',
    '-color_range',
    'tv',
    '-colorspace',
    'bt709',
    '-color_primaries',
    'bt709',
    '-color_trc',
    'bt709',
    '-an',
    outFile,
  ];
  execFileSync(FFMPEG, args, { stdio: 'inherit' });
}

async function main() {
  if (!fs.existsSync(FFMPEG)) {
    throw new Error(`Missing ffmpeg at ${FFMPEG}`);
  }

  fs.mkdirSync(OUT_DIR, { recursive: true });
  fs.mkdirSync(SCRATCH_DIR, { recursive: true });

  const browser = await launchCaptureBrowser();
  const meta = { generatedAt: new Date().toISOString(), fps: FPS, totalFrames: TOTAL_FRAMES, modes: {} };

  try {
    for (const mode of MODES) {
      const context = await browser.newContext({
        viewport: { width: mode.width, height: mode.height },
        deviceScaleFactor: 1,
      });
      const page = await context.newPage();

      page.on('pageerror', (err) => {
        console.error(`[${mode.name} pageerror]`, err);
      });

      const targetUrl = `${BASE_URL}/portal-capture.html?mode=${mode.name}`;
      console.log(`Opening ${targetUrl} (${mode.width}x${mode.height})...`);
      await page.goto(targetUrl, { waitUntil: 'networkidle' });

      await page.waitForFunction(
        () => Boolean(window.__PORTAL_CAPTURE__?.ready || window.__PORTAL_CAPTURE_ERROR__),
        { timeout: 60000 }
      );

      const errMsg = await page.evaluate(() => window.__PORTAL_CAPTURE_ERROR__ || null);
      if (errMsg) throw new Error(`Harness failed (${mode.name}): ${errMsg}`);

      const stats = await page.evaluate(() => window.__PORTAL_CAPTURE__.getStats());
      console.log(`[${mode.name}] Scene ready:`, stats);

      // Save crisp production posters & scratch inspection stills
      const coverShot = await page.evaluate(() => window.__PORTAL_CAPTURE__.renderJpegBase64(450, 0.92));
      fs.writeFileSync(mode.posterOut, Buffer.from(coverShot.base64, 'base64'));
      if (mode.name === 'desktop') {
        fs.writeFileSync(path.join(SCRATCH_DIR, 'desktop_cover.jpg'), Buffer.from(coverShot.base64, 'base64'));
        const flipShot = await page.evaluate(() => window.__PORTAL_CAPTURE__.renderJpegBase64(1750, 0.92));
        fs.writeFileSync(path.join(SCRATCH_DIR, 'desktop_flip.jpg'), Buffer.from(flipShot.base64, 'base64'));
        const riseShot = await page.evaluate(() => window.__PORTAL_CAPTURE__.renderJpegBase64(3500, 0.92));
        fs.writeFileSync(path.join(SCRATCH_DIR, 'desktop_rise.jpg'), Buffer.from(riseShot.base64, 'base64'));
      }

      const doorShot = await page.evaluate(() => window.__PORTAL_CAPTURE__.renderJpegBase64(5800, 0.92));
      fs.writeFileSync(mode.doorPosterOut, Buffer.from(doorShot.base64, 'base64'));
      fs.writeFileSync(
        path.join(SCRATCH_DIR, `${mode.name}_door.jpg`),
        Buffer.from(doorShot.base64, 'base64')
      );

      const doorApexNormY = Number((doorShot.anchor.y / mode.height).toFixed(4));
      meta.modes[mode.name] = {
        width: mode.width,
        height: mode.height,
        doorApexPx: doorShot.anchor,
        doorApexNormY,
        stats,
      };
      console.log(`[${mode.name}] Door apex at 5800ms:`, doorShot.anchor, 'normY:', doorApexNormY);

      const mjpegPath = path.join(SCRATCH_DIR, `${mode.name}.mjpeg`);
      const ws = fs.createWriteStream(mjpegPath);
      console.log(`[${mode.name}] Capturing ${TOTAL_FRAMES} high-quality JPEG frames -> ${mjpegPath}...`);
      for (let i = 0; i < TOTAL_FRAMES; i += 1) {
        const ms = (i / FPS) * 1000;
        const { base64 } = await page.evaluate((t) => window.__PORTAL_CAPTURE__.renderJpegBase64(t, 0.96), ms);
        const buf = Buffer.from(base64, 'base64');
        if (!ws.write(buf)) {
          await new Promise((resolve) => ws.once('drain', resolve));
        }
        if ((i + 1) % 120 === 0 || i === TOTAL_FRAMES - 1) {
          console.log(`[${mode.name}] Frame ${i + 1}/${TOTAL_FRAMES}`);
        }
      }
      await new Promise((resolve, reject) => {
        ws.once('error', reject);
        ws.end(resolve);
      });
      await context.close();

      console.log(`[${mode.name}] Encoding VP9 WebM (CRF ${mode.crf})...`);
      encodeMjpegToWebM({
        mjpegPath,
        outFile: mode.videoOut,
        crf: mode.crf,
        targetBitrate: mode.targetBitrate,
        maxBitrate: mode.maxBitrate,
        bufSize: mode.bufSize,
        tileColumns: mode.tileColumns,
      });
      meta.modes[mode.name].crfUsed = mode.crf;

      let sizeBytes = fs.statSync(mode.videoOut).size;
      if (sizeBytes > mode.maxBytes) {
        console.log(
          `[${mode.name}] Size ${(sizeBytes / (1024 * 1024)).toFixed(2)} MB > limit, re-encoding at CRF ${mode.fallbackCrf}...`
        );
        encodeMjpegToWebM({
          mjpegPath,
          outFile: mode.videoOut,
          crf: mode.fallbackCrf,
          targetBitrate: mode.targetBitrate,
          maxBitrate: mode.maxBitrate,
          bufSize: mode.bufSize,
          tileColumns: mode.tileColumns,
        });
        meta.modes[mode.name].crfUsed = mode.fallbackCrf;
        sizeBytes = fs.statSync(mode.videoOut).size;
      }

      fs.rmSync(mjpegPath, { force: true });

      meta.modes[mode.name].videoBytes = sizeBytes;
      meta.modes[mode.name].posterBytes = fs.statSync(mode.posterOut).size;
      meta.modes[mode.name].doorPosterBytes = fs.statSync(mode.doorPosterOut).size;

      console.log(
        `[${mode.name}] Done -> ${(sizeBytes / (1024 * 1024)).toFixed(2)} MB (${mode.videoOut})`
      );
    }

    // Remove leftover PNG directory if present from previous run
    fs.rmSync(path.join(SCRATCH_DIR, 'desktop'), { recursive: true, force: true });
    fs.rmSync(path.join(SCRATCH_DIR, 'mobile'), { recursive: true, force: true });
  } finally {
    await browser.close();
  }

  fs.writeFileSync(
    path.join(SCRATCH_DIR, 'portal-capture-meta.json'),
    JSON.stringify(meta, null, 2)
  );
  console.log('ALL PORTAL MEDIA RENDERED:', JSON.stringify(meta, null, 2));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
