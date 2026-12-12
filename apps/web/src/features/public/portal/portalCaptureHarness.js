import '@fontsource/nunito-sans/600-italic.css';
import '@fontsource/nunito-sans/600.css';
import { createBookPortalScene } from './createBookPortalScene.ts';
import { getBookPortalFrameState } from './bookPortalTimeline.js';

async function initCaptureHarness() {
  const mountEl = document.getElementById('capture-mount');
  if (!mountEl) throw new Error('Missing #capture-mount element');

  const params = new URLSearchParams(window.location.search);
  const mode = params.get('mode') === 'mobile' ? 'mobile' : 'desktop';
  const fov = mode === 'mobile' ? 58 : 42;

  if (document.fonts) {
    await Promise.race([
      Promise.allSettled([
        document.fonts.ready,
        document.fonts.load('700 94px "Cormorant Garamond"', 'TutorNearMe'),
        document.fonts.load('italic 600 40px "Cormorant Garamond"', 'Chào mừng bạn đến với'),
        document.fonts.load('italic 600 40px "Nunito Sans"', 'Chào mừng bạn đến với'),
      ]),
      new Promise((resolve) => setTimeout(resolve, 5000)),
    ]);
  }

  const controller = createBookPortalScene(mountEl, {
    qualityOverride: 'ultra',
    preserveDrawingBuffer: true,
    fov,
  });

  await controller.ready;

  // Render warmup frame so all buffers & textures are bound on the GPU
  controller.renderFrame(getBookPortalFrameState(0, false), 0);

  const canvas = mountEl.querySelector('canvas');
  if (!canvas) throw new Error('Missing WebGL canvas after createBookPortalScene');

  window.__PORTAL_CAPTURE__ = {
    ready: true,
    mode,
    fov,
    renderPngBase64(ms) {
      const clampedMs = Math.max(0, Math.min(8295, Number(ms) || 0));
      const frame = getBookPortalFrameState(clampedMs, false);
      const anchor = controller.renderFrame(frame, clampedMs / 1000);
      const dataUrl = canvas.toDataURL('image/png');
      return { anchor, base64: dataUrl.slice('data:image/png;base64,'.length) };
    },
    renderJpegBase64(ms, quality = 0.92) {
      const clampedMs = Math.max(0, Math.min(8295, Number(ms) || 0));
      const frame = getBookPortalFrameState(clampedMs, false);
      const anchor = controller.renderFrame(frame, clampedMs / 1000);
      const dataUrl = canvas.toDataURL('image/jpeg', quality);
      return { anchor, base64: dataUrl.slice('data:image/jpeg;base64,'.length) };
    },
    getStats() {
      return controller.getStats();
    },
  };
}

initCaptureHarness().catch((err) => {
  window.__PORTAL_CAPTURE_ERROR__ = err instanceof Error ? err.message : String(err);
  console.error(err);
});
