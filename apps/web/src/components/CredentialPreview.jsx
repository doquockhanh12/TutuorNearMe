import { useEffect, useRef, useState } from 'react';

export default function CredentialPreview({ blob, fileName, onClose }) {
  const frame = useRef(null);
  const session = useRef(null);
  const [source, setSource] = useState('');
  const [imageUrl, setImageUrl] = useState('');
  const [error, setError] = useState('');
  const pdf = blob.type === 'application/pdf';
  useEffect(() => {
    let active = true;
    let url;
    const close = event => { if (event.key === 'Escape') onClose(); };
    window.addEventListener('keydown', close);
    if (pdf) {
      import('./pdf-preview.js').then(module => module.createPdfPreviewDocument()).then(html => {
        if (active) setSource(html);
      }).catch(() => { if (active) setError('Không thể khởi tạo trình xem PDF.'); });
    } else if (['image/png', 'image/jpeg'].includes(blob.type)) {
      url = URL.createObjectURL(blob);
      setImageUrl(url);
    } else setError('Định dạng xem không được hỗ trợ.');
    return () => {
      active = false;
      window.removeEventListener('keydown', close);
      if (url) URL.revokeObjectURL(url);
      clearTimeout(session.current?.timeout);
      session.current?.port.close();
      session.current = null;
    };
  }, [blob, pdf, onClose]);
  const connect = async () => {
    const target = frame.current?.contentWindow;
    if (!target) return;
    const channel = new MessageChannel();
    const timeout = setTimeout(() => {
      setError('Trình xem hết thời gian xử lý. Hãy đóng và thử lại.');
      setSource('');
      channel.port1.close();
    }, 20000);
    session.current = { port: channel.port1, timeout };
    const bytes = await blob.arrayBuffer();
    if (session.current?.port !== channel.port1) { channel.port1.close(); channel.port2.close(); return; }
    channel.port1.onmessage = event => {
      if (event.data?.type === 'connected') channel.port1.postMessage({ type: 'document', bytes }, [bytes]);
      if (event.data?.type === 'ready' || event.data?.type === 'error') clearTimeout(timeout);
      if (event.data?.type === 'error') setError('Không thể xem PDF này an toàn.');
    };
    channel.port1.start();
    target.postMessage({ type: 'tnm-pdf-connect' }, '*', [channel.port2]);
  };
  return <div className="credential-preview" role="dialog" aria-modal="true" aria-label={`Xem ${fileName}`}>
    <div className="credential-preview__toolbar">
      <strong>{fileName}</strong>
      <button type="button" className="tutor-stitch-btn tutor-stitch-btn--secondary" onClick={onClose} autoFocus>Đóng</button>
    </div>
    {error && <p role="alert">{error}</p>}
    {pdf && source && <iframe ref={frame} title="Xem chứng chỉ PDF" sandbox="allow-scripts" referrerPolicy="no-referrer" srcDoc={source} onLoad={connect} />}
    {!pdf && imageUrl && <img src={imageUrl} alt={fileName} referrerPolicy="no-referrer" onError={() => setError('Không thể giải mã ảnh.')} />}
  </div>;
}
