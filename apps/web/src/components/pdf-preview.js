import pdfSource from 'pdfjs-dist/build/pdf.mjs?raw';
import workerSource from 'pdfjs-dist/build/pdf.worker.min.mjs?raw';

// The opaque sandbox receives bytes through one transferred port, never a session or URL.
function startPdfViewer(source) {
  const status = document.getElementById('status');
  const canvas = document.getElementById('page');
  const previous = document.getElementById('previous');
  const next = document.getElementById('next');
  // Opaque data workers also work where opaque-origin blob module loading is blocked.
  const workerBytes = new TextEncoder().encode(source);
  let workerText = '';
  for (let offset = 0; offset < workerBytes.length; offset += 32768) {
    workerText += String.fromCharCode(...workerBytes.subarray(offset, offset + 32768));
  }
  const workerUrl = 'data:text/javascript;base64,' + btoa(workerText);
  const parser = new Worker(workerUrl, { type: 'module' });
  GlobalWorkerOptions.workerPort = parser;
  let pdf;
  let pageNumber = 1;
  let busy = false;
  let channel;
  let watchdog;
  const fail = () => {
    clearTimeout(watchdog);
    parser.terminate();
    canvas.width = canvas.height = 0;
    previous.disabled = next.disabled = true;
    status.textContent = 'Không thể xem PDF này an toàn. Hãy đóng và thử lại.';
    channel?.postMessage({ type: 'error' });
  };
  parser.addEventListener('error', fail);
  async function render() {
    if (!pdf || busy) return;
    busy = true;
    previous.disabled = next.disabled = true;
    watchdog = setTimeout(fail, 15000);
    try {
      const page = await pdf.getPage(pageNumber);
      const bounds = page.getViewport({ scale: 1 });
      const scale = Math.min(1.5, 2048 / bounds.width, 2048 / bounds.height,
        Math.sqrt(4_000_000 / (bounds.width * bounds.height)));
      if (!Number.isFinite(scale) || scale <= 0) throw new Error('Invalid page');
      const viewport = page.getViewport({ scale });
      canvas.width = Math.ceil(viewport.width);
      canvas.height = Math.ceil(viewport.height);
      await page.render({ canvasContext: canvas.getContext('2d'), viewport, annotationMode: 0 }).promise;
      page.cleanup();
      clearTimeout(watchdog);
      status.textContent = `Trang ${pageNumber} / ${pdf.numPages}`;
      previous.disabled = pageNumber === 1;
      next.disabled = pageNumber === pdf.numPages;
      channel?.postMessage({ type: 'ready' });
    } catch { fail(); }
    finally { busy = false; }
  }
  previous.onclick = () => { if (!busy && pageNumber > 1) { pageNumber -= 1; render(); } };
  next.onclick = () => { if (!busy && pdf && pageNumber < pdf.numPages) { pageNumber += 1; render(); } };
  const receive = async event => {
    if (event.source !== parent || event.data?.type !== 'tnm-pdf-connect' || event.ports.length !== 1 || channel) return;
    channel = event.ports[0];
    channel.onmessage = async message => {
      if (message.data?.type !== 'document' || pdf) return;
      const bytes = message.data.bytes;
      if (!(bytes instanceof ArrayBuffer) || !bytes.byteLength || bytes.byteLength > 10 * 1024 * 1024) { fail(); return; }
      watchdog = setTimeout(fail, 15000);
      try {
        const task = getDocument({ data: new Uint8Array(bytes), isEvalSupported: false,
          enableXfa: false, disableFontFace: true, useSystemFonts: false, useWorkerFetch: false,
          useWasm: false, isImageDecoderSupported: false, maxImageSize: 16_000_000,
          canvasMaxAreaInBytes: 16 * 1024 * 1024, disableAutoFetch: true,
          disableStream: true, disableRange: true, stopAtErrors: true });
        pdf = await task.promise;
        if (pdf.numPages < 1 || pdf.numPages > 200) throw new Error('Page limit');
        clearTimeout(watchdog);
        render();
      } catch { fail(); }
    };
    channel.start();
    channel.postMessage({ type: 'connected' });
  };
  window.addEventListener('message', receive);
  window.addEventListener('pagehide', () => {
    clearTimeout(watchdog);
    channel?.close();
    parser.terminate();
  }, { once: true });
}

export async function createPdfPreviewDocument() {
  const script = `${pdfSource}\n(${startPdfViewer.toString()})(${JSON.stringify(workerSource)});`
    .replace(/<\/script/gi, '<\\/script').replace(/\r\n?/g, '\n');
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(script));
  const hash = btoa(String.fromCharCode(...new Uint8Array(digest)));
  return `<!doctype html><html lang="vi"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'sha256-${hash}' data:; worker-src data:; connect-src 'none'; img-src blob: data:; font-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<meta name="referrer" content="no-referrer"><style>body{margin:0;background:#faf8f6;color:#18213b;font:16px sans-serif}nav{position:sticky;top:0;display:flex;gap:1rem;align-items:center;padding:1rem;background:#fff;border-bottom:1px solid #e8e4dc}canvas{display:block;max-width:100%;height:auto;margin:1rem auto;background:#fff}button{padding:.5rem .9rem;border-radius:999px;border:1px solid #e8e4dc;background:#fff;cursor:pointer;font-weight:700}</style></head>
<body><nav><button id="previous" disabled>Trang trước</button><span id="status" role="status">Đang mở PDF…</span><button id="next" disabled>Trang sau</button></nav><canvas id="page"></canvas><script type="module">${script}</script></body></html>`;
}
