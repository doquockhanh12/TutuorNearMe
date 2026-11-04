import { useCallback, useEffect, useRef, useState } from 'react';
import { accessCredential, credentialContent, createCredentialIntent, listCredentials, removeCredential, uploadAndConfirm, validCredentialContentUrl } from '../../api/tutor-credentials.js';
import CredentialPreview from '../../components/CredentialPreview.jsx';
import './TutorCredentialsPanel.css';

const labels = { deletion_requested: 'Đang chờ xóa', purging: 'Đang xóa', pending: 'Chờ xét duyệt', pending_upload: 'Chưa tải xong', pending_review: 'Chờ xét duyệt', verified: 'Đã xác minh', rejected: 'Bị từ chối', removed: 'Đã xóa' };
const types = { student_card: 'Thẻ sinh viên', degree: 'Bằng cấp', certificate: 'Chứng chỉ', other: 'Khác' };
const allowed = ['application/pdf', 'image/png', 'image/jpeg'];
const newId = () => crypto.randomUUID();

export default function TutorCredentialsPanel({ enabled }) {
  const [documents, setDocuments] = useState([]);
  const [page, setPage] = useState(1);
  const [meta, setMeta] = useState(null);
  const [error, setError] = useState('');
  const [type, setType] = useState('degree');
  const [issuer, setIssuer] = useState('');
  const [jobs, setJobs] = useState([]);
  const [removing, setRemoving] = useState({});
  const [preview, setPreview] = useState(null);
  const previewRequest = useRef(null);
  const uploadRequests = useRef(new Set());
  const closePreview = useCallback(() => {
    previewRequest.current?.abort();
    previewRequest.current = null;
    setPreview(null);
  }, []);
  const busy = useRef(new Set());
  const queue = useRef([]);
  const active = useRef(0);
  const queued = useRef(new Set());
  const removeOps = useRef(new Map());
  const loadSequence = useRef(0);
  const mounted = useRef(false);
  const load = useCallback(async () => {
    if (!mounted.current) return;
    const sequence = ++loadSequence.current;
    const result = await listCredentials(page);
    if (sequence !== loadSequence.current) return;
    if (!result.ok) { setError(result.error); return; }
    setDocuments(result.data?.data || []); setMeta(result.data?.meta || null); setError('');
  }, [page]);
  const loadRef = useRef(load);
  loadRef.current = load;
  useEffect(() => { mounted.current = true; return () => {
    mounted.current = false; queue.current = []; loadSequence.current += 1;
    previewRequest.current?.abort();
    for (const controller of uploadRequests.current) controller.abort();
    uploadRequests.current.clear();
  }; }, []);
  useEffect(() => { if (enabled) load(); return () => { loadSequence.current += 1; }; }, [enabled, load]);
  const update = (key, patch) => setJobs(old => old.map(job => job.key === key ? { ...job, ...patch } : job));
  const enqueue = job => {
    if (busy.current.has(job.key) || queued.current.has(job.key)) return;
    queued.current.add(job.key); queue.current.push(job); update(job.key, { state: 'queued', error: '' });
    drain();
  };
  const drain = () => {
    while (active.current < 2 && queue.current.length) {
      const job = queue.current.shift(); queued.current.delete(job.key); active.current += 1;
      run(job).finally(() => { active.current -= 1; if (mounted.current) drain(); });
    }
  };
  const run = async job => {
    if (busy.current.has(job.key)) return;
    busy.current.add(job.key); update(job.key, { state: 'working', error: '' });
    const controller = new AbortController();
    job.signal = controller.signal;
    uploadRequests.current.add(controller);
    try {
      let intent = job.intent;
      const retry = Boolean(intent);
      if (!intent) {
        const result = await createCredentialIntent({ operationId: job.intentOp, documentType: job.type, fileName: job.file.name, mimeType: job.file.type, sizeBytes: job.file.size, ...(job.issuer ? { issuer: job.issuer } : {}), ...(job.replaces ? { replacesDocumentId: job.replaces } : {}) });
        if (!result.ok) throw new Error(result.error);
        intent = result.data; job.intent = intent; update(job.key, { intent });
      }
      const result = await uploadAndConfirm(job, intent, retry, progress => update(job.key, { progress }));
      update(job.key, { uploaded: job.uploaded });
      if (!result.ok) throw new Error(result.error);
      update(job.key, { state: 'done', file: null, intent: null });
      await loadRef.current();
    } catch (err) { update(job.key, { state: 'error', error: err.message || 'Thao tác thất bại.' }); }
    finally { busy.current.delete(job.key); uploadRequests.current.delete(controller); }
  };
  const select = (event, replaces) => {
    const files = Array.from(event.target.files || []).slice(0, replaces ? 1 : undefined); event.target.value = '';
    const next = files.map(file => ({ key: newId(), intentOp: newId(), confirmOp: newId(), file, fileName: file.name, sizeBytes: file.size, type, issuer: issuer.trim(), replaces, progress: 0, state: 'ready', error: '' }));
    setJobs(old => [...old, ...next]);
    next.forEach(job => {
      if (!allowed.includes(job.file.type) || !job.file.size || job.file.size > 10 * 1024 * 1024) update(job.key, { state: 'error', error: 'Chỉ nhận PDF, PNG, JPEG có dung lượng từ 1 byte đến 10 MiB.' });
      else enqueue(job);
    });
  };
  const remove = async doc => {
    if (busy.current.has(doc.id)) return;
    if (!window.confirm('Xóa vĩnh viễn tài liệu này? Xác minh gắn với tài liệu cũng sẽ mất hiệu lực.')) return;
    busy.current.add(doc.id);
    setRemoving(old => ({ ...old, [doc.id]: true }));
    const key = `tutor-credential-delete:${doc.id}`;
    let op = removeOps.current.get(doc.id);
    try { op ||= sessionStorage.getItem(key); } catch { /* Storage can be unavailable. */ }
    op ||= newId();
    removeOps.current.set(doc.id, op);
    try { sessionStorage.setItem(key, op); } catch { /* The in-memory ID still supports retry on this page. */ }
    try {
      const result = await removeCredential(doc.id, op);
      if (!result.ok) { setError(`${result.error} Vui lòng thử lại hoặc làm mới để kiểm tra trạng thái.`); return; }
      if (result.data?.id !== doc.id || !['deletion_requested', 'purging', 'deleted'].includes(result.data?.status)) {
        setError('Phản hồi xóa không hợp lệ. Vui lòng thử lại hoặc làm mới để kiểm tra trạng thái.'); return;
      }
      if (result.data.status === 'deleted') {
        removeOps.current.delete(doc.id);
        try { sessionStorage.removeItem(key); } catch { /* No persisted ID to clear. */ }
        setDocuments(old => old.filter(item => item.id !== doc.id));
      } else {
        setDocuments(old => old.map(item => item.id === doc.id ? { ...item, status: result.data.status, canRemove: false, retryRequired: result.data.retryRequired === true } : item));
      }
      if (preview?.id === doc.id) closePreview();
      setError('');
      await loadRef.current();
    } catch {
      setError('Không thể xác nhận kết quả xóa. Vui lòng thử lại hoặc làm mới để kiểm tra trạng thái.');
    } finally {
      busy.current.delete(doc.id);
      if (mounted.current) setRemoving(old => { const next = { ...old }; delete next[doc.id]; return next; });
    }
  };
  const view = async doc => {
    closePreview();
    const controller = new AbortController();
    previewRequest.current = controller;
    const result = await accessCredential(doc.id, controller.signal);
    if (controller.signal.aborted) return;
    if (!result.ok) { setError(result.error); return; }
    if (!validCredentialContentUrl(result.data?.url, doc.id)) { setError('Địa chỉ xem tài liệu không hợp lệ.'); return; }
    const content = await credentialContent(doc.id, controller.signal);
    if (controller.signal.aborted) return;
    if (!content.ok) { setError(content.error); return; }
    if (!allowed.includes(content.data.type) || !content.data.size || content.data.size > 10 * 1024 * 1024) {
      setError('Nội dung tài liệu không hợp lệ.'); return;
    }
    setPreview({ id: doc.id, fileName: doc.fileName, blob: content.data });
  };
  useEffect(() => {
    if (!preview) return;
    const controller = new AbortController();
    let running = false;
    const check = async () => {
      if (running) return;
      running = true;
      try {
        const result = await accessCredential(preview.id, controller.signal);
        if (!controller.signal.aborted && (!result.ok || !validCredentialContentUrl(result.data?.url, preview.id))) {
          closePreview(); setError('Quyền xem tài liệu đã thay đổi. Vui lòng mở lại.');
        }
      } finally { running = false; }
    };
    const timer = setInterval(check, 5000);
    const hide = () => { if (document.hidden) closePreview(); };
    document.addEventListener('visibilitychange', hide);
    window.addEventListener('tnm:unauthorized', closePreview);
    return () => {
      clearInterval(timer); controller.abort();
      document.removeEventListener('visibilitychange', hide);
      window.removeEventListener('tnm:unauthorized', closePreview);
    };
  }, [preview, closePreview]);
  return <section className="tutor-stitch-card tutor-credentials" aria-labelledby="credentials-title">
    {preview && <CredentialPreview blob={preview.blob} fileName={preview.fileName} onClose={closePreview} />}
    <h2 id="credentials-title" className="tutor-stitch-card__title">Bằng cấp & chứng chỉ</h2>
    {!enabled ? <p>Chế độ demo chưa hỗ trợ quản lý hoặc tải tài liệu.</p> : <>
      <p>PDF, PNG hoặc JPEG, tối đa 10 MiB mỗi tệp. Tài liệu cần được xét duyệt.</p>
      <div className="tutor-credentials__inputs"><label>Loại tài liệu<select value={type} onChange={e => setType(e.target.value)}>{Object.entries(types).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label><label>Đơn vị cấp (không bắt buộc)<input value={issuer} maxLength={200} onChange={e => setIssuer(e.target.value)} /></label><label className="tutor-stitch-btn tutor-stitch-btn--secondary">Chọn tệp<input type="file" accept="application/pdf,image/png,image/jpeg" multiple onChange={e => select(e)} /></label></div>
      {error && <p role="alert">{error}</p>}
      <ul>{jobs.map(job => <li key={job.key}><strong>{job.fileName}</strong> · {job.sizeBytes} byte — {job.state === 'done' ? 'Đã gửi xét duyệt' : job.state === 'queued' ? 'Đang chờ' : job.state === 'working' ? 'Đang xử lý' : job.error}{job.state === 'working' && <progress aria-label={`Tiến độ ${job.fileName}`} value={job.progress} max={100}>{job.progress}%</progress>}{job.state === 'error' && allowed.includes(job.file.type) && job.file.size > 0 && job.file.size <= 10 * 1024 * 1024 && <button type="button" onClick={() => enqueue(job)}>Thử lại</button>}</li>)}</ul>
      <ul>{documents.filter(doc => !['deletion_requested', 'purging'].includes(doc.status)).map(doc => <li key={doc.id}><div><strong>{doc.fileName}</strong> · {types[doc.documentType] || doc.documentType} · {doc.sizeBytes} byte · {labels[doc.status] || doc.status}{doc.reviewStatus && doc.reviewStatus !== doc.status && ` · Xét duyệt: ${labels[doc.reviewStatus] || doc.reviewStatus}`}{doc.issuer && ` · ${doc.issuer}`}</div><div className="tutor-credentials__actions">{doc.status !== 'pending_upload' && doc.status !== 'removed' && <button type="button" disabled={removing[doc.id]} onClick={() => view(doc)}>Xem</button>}{doc.canRemove && doc.status !== 'removed' && <>{doc.status !== 'verified' && <label>Thay thế<input type="file" accept="application/pdf,image/png,image/jpeg" disabled={removing[doc.id]} onChange={e => select(e, doc.id)} /></label>}<button type="button" disabled={removing[doc.id]} onClick={() => remove(doc)}>{removing[doc.id] ? 'Đang gửi yêu cầu xóa…' : 'Xóa'}</button></>}</div></li>)}</ul>
      {!documents.some(doc => !['deletion_requested', 'purging'].includes(doc.status)) && <p>Chưa có tài liệu hiện hành trên trang này.</p>}
      {documents.some(doc => ['deletion_requested', 'purging'].includes(doc.status)) && <div><h3>Đang xóa</h3><p>Tài liệu không còn được sử dụng hoặc cấp quyền xem mới. Việc xóa vật lý có thể mất hơn 2 giờ để quyền tải lên cũ hết hiệu lực và hoàn tất kiểm tra an toàn; hãy làm mới để kiểm tra.</p><ul>{documents.filter(doc => ['deletion_requested', 'purging'].includes(doc.status)).map(doc => <li key={doc.id}><strong>{doc.fileName}</strong> · {labels[doc.status]}{doc.retryRequired && <> · Cần thử lại <button type="button" disabled={removing[doc.id]} onClick={() => remove(doc)}>{removing[doc.id] ? 'Đang gửi…' : 'Thử lại xóa'}</button></>}</li>)}</ul></div>}
      <div className="tutor-credentials__actions"><button type="button" disabled={page === 1} onClick={() => setPage(p => p - 1)}>Trang trước</button><span>Trang {page}</span><button type="button" disabled={!meta?.hasMore} onClick={() => setPage(p => p + 1)}>Trang sau</button><button type="button" onClick={load}>Làm mới</button></div>
    </>}
  </section>;
}
