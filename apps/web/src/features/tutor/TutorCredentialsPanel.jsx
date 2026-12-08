import { useCallback, useEffect, useRef, useState } from 'react';
import {
  accessCredential,
  CREDENTIAL_MAX_BYTES,
  createCredentialIntent,
  credentialContent,
  listCredentials,
  publishCredential,
  removeCredential,
  uploadAndConfirm,
  validCredentialContentUrl,
} from '../../api/tutor-credentials.js';
import CredentialPreview from '../../components/CredentialPreview.jsx';
import TNMIcon from '../../design-system/TNMIcon.jsx';
import { ScrollReveal, StaggerGroup, StaggerItem } from '../../design-system/motion/MotionSystem.jsx';
import './TutorCredentialsPanel.css';

const labels = {
  deletion_requested: 'Đang chờ xóa',
  purging: 'Đang xóa',
  pending: 'Chờ xét duyệt',
  pending_upload: 'Chưa tải xong',
  pending_review: 'Chờ xét duyệt',
  verified: 'Đã xác minh',
  rejected: 'Bị từ chối',
  removed: 'Đã xóa',
};

const moderationLabels = {
  awaiting_checks: 'Đang kiểm tra kỹ thuật',
  pending_review: 'Chờ duyệt nội dung',
  approved: 'Đã duyệt hiển thị',
  rejected: 'Từ chối hiển thị',
  removed: 'Đã thu hồi',
};

const types = {
  certificate: 'Chứng chỉ tutor',
  student_card: 'Thẻ sinh viên',
  degree: 'Bằng cấp',
  other: 'Khác',
};

const allowed = ['application/pdf', 'image/png', 'image/jpeg'];
const newId = () => crypto.randomUUID();

export default function TutorCredentialsPanel({ enabled }) {
  const [documents, setDocuments] = useState([]);
  const [page, setPage] = useState(1);
  const [meta, setMeta] = useState(null);
  const [listError, setListError] = useState(null);
  const [error, setError] = useState('');
  const [issuer, setIssuer] = useState('');
  const [jobs, setJobs] = useState([]);
  const [removing, setRemoving] = useState({});
  const [publishing, setPublishing] = useState({});
  const [preview, setPreview] = useState(null);
  const busy = useRef(new Set());
  const queue = useRef([]);
  const active = useRef(0);
  const queued = useRef(new Set());
  const removeOps = useRef(new Map());
  const publishOps = useRef(new Map());
  const previewRequest = useRef(null);
  const uploadRequests = useRef(new Set());
  const loadSequence = useRef(0);
  const mounted = useRef(false);

  const closePreview = useCallback(() => {
    previewRequest.current?.abort();
    previewRequest.current = null;
    setPreview(null);
  }, []);

  const load = useCallback(async () => {
    if (!mounted.current) return;
    const sequence = ++loadSequence.current;
    const result = await listCredentials(page);
    if (sequence !== loadSequence.current) return;
    if (!result.ok) { setListError(result); return; }
    setListError(null);
    setDocuments(result.data?.data || []); setMeta(result.data?.meta || null); setError('');
  }, [page]);

  const loadRef = useRef(load);
  loadRef.current = load;

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      queue.current = [];
      loadSequence.current += 1;
      previewRequest.current?.abort();
      for (const controller of uploadRequests.current) controller.abort();
      uploadRequests.current.clear();
    };
  }, []);

  useEffect(() => {
    if (enabled) load();
    return () => { loadSequence.current += 1; };
  }, [enabled, load]);

  const update = (key, patch) => setJobs(old => old.map(job => job.key === key ? { ...job, ...patch } : job));

  const enqueue = job => {
    if (busy.current.has(job.key) || queued.current.has(job.key)) return;
    queued.current.add(job.key);
    queue.current.push(job);
    update(job.key, { state: 'queued', error: '' });
    drain();
  };

  const drain = () => {
    while (active.current < 2 && queue.current.length) {
      const job = queue.current.shift();
      queued.current.delete(job.key);
      active.current += 1;
      run(job).finally(() => {
        active.current -= 1;
        if (mounted.current) drain();
      });
    }
  };

  const run = async job => {
    if (busy.current.has(job.key)) return;
    busy.current.add(job.key);
    update(job.key, { state: 'working', error: '' });
    const controller = new AbortController();
    job.signal = controller.signal;
    uploadRequests.current.add(controller);
    try {
      let intent = job.intent;
      const retry = Boolean(intent);
      if (!intent) {
        const result = await createCredentialIntent({
          operationId: job.intentOp,
          documentType: 'certificate',
          fileName: job.file.name,
          mimeType: job.file.type,
          sizeBytes: job.file.size,
          ...(job.issuer ? { issuer: job.issuer } : {}),
          ...(job.replaces ? { replacesDocumentId: job.replaces } : {}),
        });
        if (!result.ok) throw new Error(result.error);
        intent = result.data;
        job.intent = intent;
        update(job.key, { intent });
      }
      const result = await uploadAndConfirm(job, intent, retry, progress => update(job.key, { progress }));
      update(job.key, { uploaded: job.uploaded });
      if (!result.ok) throw new Error(result.error);
      update(job.key, { state: 'done', file: null, intent: null });
      await loadRef.current();
    } catch (err) {
      update(job.key, { state: 'error', error: err.message || 'Thao tác thất bại.' });
    } finally {
      busy.current.delete(job.key);
      uploadRequests.current.delete(controller);
    }
  };

  const select = (event, replaces) => {
    const files = Array.from(event.target.files || []).slice(0, replaces ? 1 : undefined);
    event.target.value = '';
    const next = files.map(file => ({
      key: newId(),
      intentOp: newId(),
      confirmOp: newId(),
      file,
      fileName: file.name,
      sizeBytes: file.size,
      type: 'certificate',
      issuer: issuer.trim(),
      replaces,
      progress: 0,
      state: 'ready',
      error: '',
    }));
    setJobs(old => [...old, ...next]);
    next.forEach(job => {
      if (!allowed.includes(job.file.type) || !job.file.size || job.file.size > CREDENTIAL_MAX_BYTES) {
        update(job.key, { state: 'error', error: 'Chỉ nhận PDF, PNG, JPEG có dung lượng từ 1 byte đến 10 MiB.' });
      } else {
        enqueue(job);
      }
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
    try { sessionStorage.setItem(key, op); } catch { /* The in-memory ID still supports retry. */ }
    try {
      const result = await removeCredential(doc.id, op);
      if (!result.ok) {
        setError(`${result.error} Vui lòng thử lại hoặc làm mới để kiểm tra trạng thái.`);
        return;
      }
      if (result.data?.id !== doc.id || !['deletion_requested', 'purging', 'deleted'].includes(result.data?.status)) {
        setError('Phản hồi xóa không hợp lệ. Vui lòng thử lại hoặc làm mới để kiểm tra trạng thái.');
        return;
      }
      if (result.data.status === 'deleted') {
        removeOps.current.delete(doc.id);
        try { sessionStorage.removeItem(key); } catch { /* Cleared */ }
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

  const togglePublication = async doc => {
    if (!doc.canPublish || busy.current.has(`pub:${doc.id}`)) return;
    const nextPublished = !doc.published;
    const opKey = `${doc.id}:${nextPublished}`;
    const op = publishOps.current.get(opKey) || newId();
    publishOps.current.set(opKey, op);
    busy.current.add(`pub:${doc.id}`);
    setPublishing(old => ({ ...old, [doc.id]: true }));
    try {
      const result = await publishCredential(doc.id, op, nextPublished);
      if (!result.ok) {
        const message = result.error || 'Không cập nhật được trạng thái công khai chứng chỉ.';
        setError(result.requestId ? `${message} Mã yêu cầu ${result.requestId}.` : message);
        return;
      }
      publishOps.current.delete(opKey);
      setDocuments(old => old.map(item => item.id === doc.id ? { ...item, ...result.data } : item));
      setError('');
    } finally {
      busy.current.delete(`pub:${doc.id}`);
      if (mounted.current) setPublishing(old => { const next = { ...old }; delete next[doc.id]; return next; });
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
    if (!allowed.includes(content.data.type) || !content.data.size || content.data.size > CREDENTIAL_MAX_BYTES) {
      setError('Nội dung tài liệu không hợp lệ.');
      return;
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
          closePreview();
          setError('Quyền xem tài liệu đã thay đổi. Vui lòng mở lại.');
        }
      } finally { running = false; }
    };
    const timer = setInterval(check, 5000);
    const hide = () => { if (document.hidden) closePreview(); };
    document.addEventListener('visibilitychange', hide);
    window.addEventListener('tnm:unauthorized', closePreview);
    return () => {
      clearInterval(timer);
      controller.abort();
      document.removeEventListener('visibilitychange', hide);
      window.removeEventListener('tnm:unauthorized', closePreview);
    };
  }, [preview, closePreview]);

  return (
    <ScrollReveal as="section" className="tutor-stitch-card tutor-credentials" aria-labelledby="credentials-title" variant="fade-up">
      {preview && <CredentialPreview blob={preview.blob} fileName={preview.fileName} onClose={closePreview} />}
      <div className="tutor-stitch-card__head" style={{ marginBottom: '1.25rem', alignItems: 'center' }}>
        <div className="tutor-stitch-card__title-group" style={{ display: 'flex', alignItems: 'center', gap: '1rem' }}>
          <span className="coral-illustration-stage" style={{ padding: '8px', borderRadius: '18px' }}>
            <TNMIcon name="credential_upload" size={68} animated motion="lift" />
          </span>
          <div>
            <h2 id="credentials-title" className="tutor-stitch-card__title" style={{ fontSize: '1.15rem', margin: 0, fontWeight: 800 }}>Bằng cấp & chứng chỉ</h2>
            <p className="tutor-stitch-card__desc" style={{ margin: '0.25rem 0 0', fontSize: '0.82rem' }}>Quản lý chứng chỉ tutor và kiểm duyệt nội dung hiển thị</p>
          </div>
        </div>
      </div>

      {!enabled ? (
        <div style={{ padding: '1.25rem', background: 'var(--surface-container-low)', borderRadius: 'var(--radius-md, 14px)', color: 'var(--on-surface-variant)', fontSize: '0.88rem' }}>
          <p style={{ margin: 0 }}>Chế độ demo chưa hỗ trợ quản lý hoặc tải tài liệu.</p>
        </div>
      ) : (
        <>
          <p style={{ fontSize: '0.82rem', color: 'var(--on-surface-variant)', margin: '0 0 1rem' }}>
            Chứng chỉ tutor (PDF, PNG hoặc JPEG, tối đa 10 MiB mỗi tệp). Tệp được kiểm tra kỹ thuật và duyệt nội dung hiển thị; việc duyệt nội dung không xác thực đơn vị cấp.
          </p>

          <div className="tutor-credentials__inputs">
            <span className="tutor-stitch-badge tutor-stitch-badge--neutral" style={{ alignSelf: 'flex-end', marginBottom: '6px' }}>
              Nhóm: Chứng chỉ tutor
            </span>
            <label>
              Đơn vị cấp (không bắt buộc)
              <input
                value={issuer}
                maxLength={200}
                onChange={e => setIssuer(e.target.value)}
                placeholder="Trường ĐH, Viện đào tạo..."
                className="tutor-stitch-input"
                style={{ padding: '0.45rem 0.75rem' }}
              />
            </label>
            <label className="tutor-stitch-btn tutor-stitch-btn--secondary" style={{ cursor: 'pointer', alignSelf: 'flex-end', marginBottom: '2px' }}>
              Chọn tệp
              <input type="file" accept="application/pdf,image/png,image/jpeg" multiple onChange={e => select(e)} style={{ display: 'none' }} />
            </label>
          </div>

          {error && <p role="alert" style={{ color: 'var(--error)', fontSize: '0.85rem', fontWeight: 600, margin: '0.5rem 0' }}>{error}</p>}
          {listError && <p role="alert" style={{ color: 'var(--error)', fontSize: '0.85rem' }}>Không tải được danh sách chứng chỉ.
            {listError.requestId && <> Mã yêu cầu {listError.requestId}.</>}
          </p>}

          {jobs.length > 0 && (
            <StaggerGroup as="ul" style={{ listStyle: 'none', padding: 0, margin: '1rem 0', display: 'grid', gap: '0.5rem' }}>
              {jobs.map(job => (
                <StaggerItem as="li" key={job.key} style={{ padding: '0.75rem 1rem', borderRadius: 'var(--radius-sm)', background: 'var(--surface-container-low)', fontSize: '0.82rem', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.5rem' }}>
                  <div>
                    <strong>{job.fileName}</strong> · {job.sizeBytes} byte —{' '}
                    <span style={{ color: job.state === 'done' ? 'var(--tertiary)' : job.state === 'error' ? 'var(--error)' : 'var(--primary)' }}>
                      {job.state === 'done' ? 'Đã gửi xét duyệt' : job.state === 'queued' ? 'Đang chờ' : job.state === 'working' ? 'Đang xử lý' : job.error}
                    </span>
                  </div>
                  {job.state === 'working' && (
                    <progress aria-label={`Tiến độ ${job.fileName}`} value={job.progress} max={100} style={{ width: '120px' }}>
                      {job.progress}%
                    </progress>
                  )}
                  {job.state === 'error' && allowed.includes(job.file.type) && job.file.size > 0 && job.file.size <= CREDENTIAL_MAX_BYTES && (
                    <button type="button" className="tutor-stitch-btn tutor-stitch-btn--secondary" style={{ padding: '0.2rem 0.6rem', fontSize: '0.75rem' }} onClick={() => enqueue(job)}>
                      Thử lại
                    </button>
                  )}
                </StaggerItem>
              ))}
            </StaggerGroup>
          )}

          <StaggerGroup as="ul" style={{ listStyle: 'none', padding: 0, margin: '1rem 0', display: 'grid', gap: '0.75rem' }}>
            {documents.filter(doc => !['deletion_requested', 'purging'].includes(doc.status)).map(doc => (
              <StaggerItem as="li" key={doc.id} className="tutor-credentials-doc-card" style={{ padding: '0.95rem 1.15rem', borderRadius: 'var(--radius-md, 14px)', background: 'var(--surface-bright, #ffffff)', border: '1px solid var(--surface-container-high, var(--surface-container))', boxShadow: 'var(--shadow-sm, 0 4px 16px rgba(19, 27, 46, 0.04))', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.75rem' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '12px', minWidth: 0 }}>
                  <span className="coral-illustration-stage" style={{ padding: '6px', borderRadius: '12px' }}>
                    <TNMIcon
                      name={doc.documentType === 'student_card' ? 'id_verified' : ['degree', 'certificate'].includes(doc.documentType) ? 'certificate_verified' : 'checklist'}
                      confirmed={doc.status === 'verified'}
                      size={34}
                      motion="lift"
                    />
                  </span>
                  <div>
                    <div>
                      <strong style={{ fontSize: '0.9rem' }}>{doc.fileName}</strong> · {types[doc.documentType] || doc.documentType} · {doc.sizeBytes} byte ·{' '}
                      <span className={`tutor-stitch-badge ${doc.status === 'verified' ? 'tutor-stitch-badge--success' : 'tutor-stitch-badge--neutral'}`} style={{ fontSize: '0.75rem', padding: '0.15rem 0.5rem' }}>
                        {labels[doc.status] || doc.status}
                      </span>
                      {doc.reviewStatus && doc.reviewStatus !== doc.status && ` · Xét duyệt: ${labels[doc.reviewStatus] || doc.reviewStatus}`}
                      {doc.issuer && ` · ${doc.issuer}`}
                    </div>
                    {(doc.contentModerationStatus || doc.authenticityStatus || doc.published !== undefined) && (
                      <div className="tutor-credentials__meta-pills">
                        {doc.contentModerationStatus && (
                          <span className={`tutor-stitch-badge ${doc.contentModerationStatus === 'approved' ? 'tutor-stitch-badge--success' : doc.contentModerationStatus === 'rejected' ? 'tutor-stitch-badge--danger' : 'tutor-stitch-badge--neutral'}`} style={{ fontSize: '0.72rem', padding: '0.12rem 0.45rem' }}>
                            {moderationLabels[doc.contentModerationStatus] || doc.contentModerationStatus}
                          </span>
                        )}
                        {doc.authenticityStatus === 'unverified' && (
                          <span className="tutor-stitch-badge tutor-stitch-badge--neutral" style={{ fontSize: '0.72rem', padding: '0.12rem 0.45rem' }}>
                            Chưa xác thực đơn vị cấp
                          </span>
                        )}
                        {doc.published !== undefined && (
                          <span className={`tutor-stitch-badge ${doc.published ? 'tutor-stitch-badge--primary' : 'tutor-stitch-badge--neutral'}`} style={{ fontSize: '0.72rem', padding: '0.12rem 0.45rem' }}>
                            {doc.published ? 'Đang công khai' : 'Đang ẩn'}
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                </div>
                <div className="tutor-credentials__actions">
                  {doc.status !== 'pending_upload' && doc.status !== 'removed' && (
                    <button type="button" className="tutor-stitch-btn tutor-stitch-btn--secondary" style={{ padding: '0.3rem 0.75rem', fontSize: '0.8rem' }} disabled={removing[doc.id]} onClick={() => view(doc)}>
                      Xem
                    </button>
                  )}
                  {doc.canPublish && (
                    <button
                      type="button"
                      className="tutor-stitch-btn tutor-stitch-btn--secondary"
                      style={{ padding: '0.3rem 0.75rem', fontSize: '0.8rem' }}
                      disabled={removing[doc.id] || publishing[doc.id]}
                      onClick={() => togglePublication(doc)}
                    >
                      {publishing[doc.id] ? 'Đang lưu…' : doc.published ? 'Ẩn khỏi hồ sơ' : 'Công khai'}
                    </button>
                  )}
                  {doc.canRemove && doc.status !== 'removed' && (
                    <>
                      {doc.status !== 'verified' && (
                        <label className="tutor-stitch-btn tutor-stitch-btn--secondary" style={{ padding: '0.3rem 0.75rem', fontSize: '0.8rem', cursor: 'pointer' }}>
                          Thay thế
                          <input type="file" accept="application/pdf,image/png,image/jpeg" disabled={removing[doc.id]} onChange={e => select(e, doc.id)} style={{ display: 'none' }} />
                        </label>
                      )}
                      <button type="button" className="tutor-stitch-btn tutor-stitch-btn--danger" style={{ padding: '0.3rem 0.75rem', fontSize: '0.8rem' }} disabled={removing[doc.id]} onClick={() => remove(doc)}>
                        {removing[doc.id] ? 'Đang gửi yêu cầu xóa…' : 'Xóa'}
                      </button>
                    </>
                  )}
                </div>
              </StaggerItem>
            ))}
          </StaggerGroup>

          {meta && !listError && !documents.some(doc => !['deletion_requested', 'purging'].includes(doc.status)) && (
            <div style={{ textAlign: 'center', padding: '2rem 1.5rem', background: 'var(--surface-container-low)', borderRadius: 'var(--radius-md, 14px)', border: '1px dashed var(--surface-container-high)', margin: '1rem 0' }}>
              <TNMIcon name="credential_pending" size={68} animated motion="float" />
              <p style={{ color: 'var(--on-surface-variant)', fontSize: '0.85rem', margin: '0.5rem 0 0' }}>Chưa có tài liệu hiện hành trên trang này.</p>
            </div>
          )}

          {documents.some(doc => ['deletion_requested', 'purging'].includes(doc.status)) && (
            <div style={{ marginTop: '1.25rem', padding: '1rem', borderRadius: 'var(--radius-sm)', background: 'var(--surface-container-low)' }}>
              <h3 style={{ margin: '0 0 0.5rem', fontSize: '0.9rem', color: 'var(--on-surface)' }}>Đang xóa</h3>
              <p style={{ margin: '0 0 0.75rem', fontSize: '0.8rem', color: 'var(--on-surface-variant)' }}>
                Tài liệu không còn được sử dụng hoặc cấp quyền xem mới. Việc xóa vật lý có thể mất hơn 2 giờ để quyền tải lên cũ hết hiệu lực và hoàn tất kiểm tra an toàn; hãy làm mới để kiểm tra.
              </p>
              <ul style={{ listStyle: 'none', padding: 0, margin: 0, display: 'grid', gap: '0.5rem' }}>
                {documents.filter(doc => ['deletion_requested', 'purging'].includes(doc.status)).map(doc => (
                  <li key={doc.id} style={{ fontSize: '0.82rem' }}>
                    <strong>{doc.fileName}</strong> · {labels[doc.status]}
                    {doc.retryRequired && (
                      <> · Cần thử lại <button type="button" className="tutor-stitch-btn tutor-stitch-btn--secondary" style={{ padding: '0.2rem 0.5rem', fontSize: '0.75rem' }} disabled={removing[doc.id]} onClick={() => remove(doc)}>{removing[doc.id] ? 'Đang gửi…' : 'Thử lại xóa'}</button></>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className="tutor-credentials__actions" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.5rem', marginTop: '1rem', paddingTop: '0.75rem', borderTop: '1px solid var(--surface-container-high)' }}>
            <div style={{ display: 'flex', gap: '0.5rem' }}>
              <button type="button" className="tutor-stitch-btn tutor-stitch-btn--secondary" style={{ padding: '0.35rem 0.75rem', fontSize: '0.8rem' }} disabled={page === 1} onClick={() => setPage(p => p - 1)}>
                Trang trước
              </button>
              <button type="button" className="tutor-stitch-btn tutor-stitch-btn--secondary" style={{ padding: '0.35rem 0.75rem', fontSize: '0.8rem' }} disabled={!meta?.hasMore} onClick={() => setPage(p => p + 1)}>
                Trang sau
              </button>
            </div>
            <span style={{ fontSize: '0.8rem', color: 'var(--on-surface-variant)' }}>Trang {page}</span>
            <button type="button" className="tutor-stitch-btn tutor-stitch-btn--secondary" style={{ padding: '0.35rem 0.75rem', fontSize: '0.8rem' }} onClick={load}>
              Làm mới
            </button>
          </div>
        </>
      )}
    </ScrollReveal>
  );
}
