import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const dirname = path.dirname(fileURLToPath(import.meta.url));
const WEB_ROOT = path.resolve(dirname, '..');
const OUT_DIR = path.join(WEB_ROOT, 'public', 'portal');
const SCRATCH_DIR = path.join(os.tmpdir(), 'tnm-portal-frames');

function resolveFfmpegPath() {
  if (process.env.FFMPEG_PATH && fs.existsSync(process.env.FFMPEG_PATH)) {
    return process.env.FFMPEG_PATH;
  }
  const msPlaywrightRoot = path.join(os.homedir(), 'AppData', 'Local', 'ms-playwright');
  if (fs.existsSync(msPlaywrightRoot)) {
    const dirs = fs
      .readdirSync(msPlaywrightRoot, { withFileTypes: true })
      .filter((d) => d.isDirectory() && d.name.startsWith('ffmpeg'))
      .map((d) => d.name)
      .sort()
      .reverse();
    for (const dir of dirs) {
      const candidate = path.join(msPlaywrightRoot, dir, 'ffmpeg-win64.exe');
      if (fs.existsSync(candidate)) return candidate;
    }
  }
  return 'ffmpeg';
}

const FFMPEG = resolveFfmpegPath();
const BASE_URL = process.env.PORTAL_CAPTURE_URL || 'http://127.0.0.1:5174';

const FPS = 30;
const DURATION_MS = 8300;
const TOTAL_FRAMES = Math.round((DURATION_MS / 1000) * FPS); // 249 frames

const MODES = [
  {
    name: 'desktop',
    width: 1920,
    height: 1080,
    qmin: 4,
    qmax: 56,
    fallbackQmax: 60,
    targetBitrate: '3100k',
    fallbackBitrate: '2500k',
    maxBitrate: '4500k',
    bufSize: '6200k',
    maxBytes: 3.85 * 1024 * 1024,
    videoOut: path.join(OUT_DIR, 'book-portal-desktop.webm'),
    posterOut: path.join(OUT_DIR, 'book-portal-desktop-poster.jpg'),
    doorPosterOut: path.join(OUT_DIR, 'book-portal-desktop-door.jpg'),
  },
  {
    name: 'mobile',
    width: 720,
    height: 1280,
    qmin: 4,
    qmax: 56,
    fallbackQmax: 60,
    targetBitrate: '1550k',
    fallbackBitrate: '1250k',
    maxBitrate: '2300k',
    bufSize: '3100k',
    maxBytes: 1.95 * 1024 * 1024,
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
  passLogPrefix,
  outFile,
  qmin = 4,
  qmax,
  targetBitrate,
  maxBitrate,
  bufSize,
}) {
  const commonVideoArgs = [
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
    '-r',
    String(FPS),
    '-c:v',
    'libvpx',
    '-qmin',
    String(qmin),
    '-qmax',
    String(qmax),
    '-b:v',
    targetBitrate,
    '-maxrate',
    maxBitrate,
    '-bufsize',
    bufSize,
    '-deadline',
    'good',
    '-auto-alt-ref',
    '1',
    '-lag-in-frames',
    '25',
    '-tune',
    'ssim',
    '-g',
    '120',
    '-pix_fmt',
    'yuv420p',
    '-passlogfile',
    passLogPrefix,
    '-an',
  ];

  const nullSink = process.platform === 'win32' ? 'NUL' : '/dev/null';
  execFileSync(
    FFMPEG,
    [...commonVideoArgs, '-cpu-used', '4', '-pass', '1', '-f', 'webm', nullSink],
    { stdio: 'inherit' }
  );
  execFileSync(
    FFMPEG,
    [...commonVideoArgs, '-cpu-used', '2', '-pass', '2', outFile],
    { stdio: 'inherit' }
  );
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
      const coverShot = await page.evaluate(() => window.__PORTAL_CAPTURE__.renderJpegBase64(450, 0.95));
      fs.writeFileSync(mode.posterOut, Buffer.from(coverShot.base64, 'base64'));
      if (mode.name === 'desktop') {
        fs.writeFileSync(path.join(SCRATCH_DIR, 'desktop_cover.jpg'), Buffer.from(coverShot.base64, 'base64'));
        const flipShot = await page.evaluate(() => window.__PORTAL_CAPTURE__.renderJpegBase64(1750, 0.95));
        fs.writeFileSync(path.join(SCRATCH_DIR, 'desktop_flip.jpg'), Buffer.from(flipShot.base64, 'base64'));
        const riseShot = await page.evaluate(() => window.__PORTAL_CAPTURE__.renderJpegBase64(3500, 0.95));
        fs.writeFileSync(path.join(SCRATCH_DIR, 'desktop_rise.jpg'), Buffer.from(riseShot.base64, 'base64'));
      }

      const doorShot = await page.evaluate(() => window.__PORTAL_CAPTURE__.renderJpegBase64(5800, 0.95));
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
      const passLogPrefix = path.join(SCRATCH_DIR, `vp8_${mode.name}`);
      fs.rmSync(path.join(SCRATCH_DIR, mode.name), { recursive: true, force: true });
      const ws = fs.createWriteStream(mjpegPath);

      console.log(`[${mode.name}] Capturing ${TOTAL_FRAMES} max-quality JPEG frames -> ${mjpegPath}...`);
      for (let i = 0; i < TOTAL_FRAMES; i += 1) {
        const ms = (i / FPS) * 1000;
        const { base64 } = await page.evaluate((t) => window.__PORTAL_CAPTURE__.renderJpegBase64(t, 1.0), ms);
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

      console.log(`[${mode.name}] Encoding 2-pass VP8 WebM (bitrate ${mode.targetBitrate})...`);
      encodeMjpegToWebM({
        mjpegPath,
        passLogPrefix,
        outFile: mode.videoOut,
        qmin: mode.qmin,
        qmax: mode.qmax,
        targetBitrate: mode.targetBitrate,
        maxBitrate: mode.maxBitrate,
        bufSize: mode.bufSize,
      });
      meta.modes[mode.name].bitrateUsed = mode.targetBitrate;

      let sizeBytes = fs.statSync(mode.videoOut).size;
      if (sizeBytes > mode.maxBytes) {
        console.log(
          `[${mode.name}] Size ${(sizeBytes / (1024 * 1024)).toFixed(2)} MB > limit, re-encoding at ${mode.fallbackBitrate}...`
        );
        encodeMjpegToWebM({
          mjpegPath,
          passLogPrefix,
          outFile: mode.videoOut,
          qmin: mode.qmin,
          qmax: mode.fallbackQmax,
          targetBitrate: mode.fallbackBitrate,
          maxBitrate: mode.maxBitrate,
          bufSize: mode.bufSize,
        });
        meta.modes[mode.name].bitrateUsed = mode.fallbackBitrate;
        sizeBytes = fs.statSync(mode.videoOut).size;
      }

      fs.rmSync(mjpegPath, { force: true });
      fs.rmSync(`${passLogPrefix}-0.log`, { force: true });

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
