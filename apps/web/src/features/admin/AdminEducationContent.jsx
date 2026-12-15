import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BookOpen, Check, ExternalLink, RefreshCw, Search } from 'lucide-react';
import Badge from '../../components/Badge.jsx';
import Button from '../../components/Button.jsx';
import TNMIcon from '../../design-system/TNMIcon.jsx';
import AdminSlideOver from './AdminSlideOver.jsx';
import {
  EDUCATION_CONTENT_CLASSIFICATIONS,
  adminCatalogErrorMessage,
  educationClassificationMeta,
  isValidAdminReason,
  isValidEducationRevision,
  isValidHttpsUrl,
  listAdminEducationContent,
  safeHttpsHostname,
  updateAdminEducationContent,
} from '../../api/adminCatalog.js';

const FILTER_OPTIONS = [
  { id: 'all', label: 'Tất cả' },
  { id: 'unclassified', label: 'Chưa phân loại' },
  ...EDUCATION_CONTENT_CLASSIFICATIONS.map((item) => ({ id: item.id, label: item.label })),
];

function formatVisibleCount(visibleCount, totalCount) {
  return `Hiển thị ${visibleCount} / ${totalCount} bản ghi`;
}

function normalizeEducationItem(raw) {
  if (!raw || typeof raw !== 'object' || typeof raw.disciplineId !== 'string') return null;
  const revision = Number.isInteger(raw.revision) ? raw.revision : 0;
  return {
    disciplineId: raw.disciplineId,
    name: typeof raw.name === 'string' ? raw.name : '',
    classification: typeof raw.classification === 'string' ? raw.classification : null,
    sourceRef: typeof raw.sourceRef === 'string' ? raw.sourceRef : null,
    revision,
  };
}

export default function AdminEducationContent({ accountKey = '' }) {
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [filterTab, setFilterTab] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [feedback, setFeedback] = useState(null);

  const [editingItem, setEditingItem] = useState(null);
  const [formState, setFormState] = useState({
    classification: 'general_curriculum',
    sourceRef: '',
    reason: '',
  });
  const [formError, setFormError] = useState('');
  const [conflictDetected, setConflictDetected] = useState(false);
  const [busy, setBusy] = useState(false);

  const requestSeqRef = useRef(0);
  const abortRef = useRef(null);
  const inFlightRef = useRef(false);
  const pendingOpRef = useRef(null);
  const feedbackTimerRef = useRef(null);

  const showFeedback = useCallback((type, message) => {
    if (feedbackTimerRef.current) clearTimeout(feedbackTimerRef.current);
    setFeedback({ type, message });
    feedbackTimerRef.current = setTimeout(() => {
      setFeedback(null);
      feedbackTimerRef.current = null;
    }, 5000);
  }, []);

  const resetForContextChange = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    requestSeqRef.current += 1;
    pendingOpRef.current = null;
    inFlightRef.current = false;
    setBusy(false);
    setItems([]);
    setEditingItem(null);
    setFormError('');
    setConflictDetected(false);
    setLoadError('');
  }, []);

  const loadContent = useCallback(async () => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const seq = ++requestSeqRef.current;

    setLoading(true);
    setLoadError('');

    const res = await listAdminEducationContent({ signal: controller.signal });
    if (controller.signal.aborted || seq !== requestSeqRef.current) return null;

    if (!res.ok) {
      setItems([]);
      setLoadError(adminCatalogErrorMessage(res, 'education'));
      setLoading(false);
      return null;
    }

    const rawList = Array.isArray(res.data?.data) ? res.data.data : [];
    const normalized = rawList.map(normalizeEducationItem).filter(Boolean);
    setItems(normalized);
    setLoading(false);
    return normalized;
  }, []);

  useEffect(() => {
    resetForContextChange();
    loadContent();
    return () => {
      abortRef.current?.abort();
    };
  }, [accountKey, resetForContextChange, loadContent]);

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const handleContextReset = () => {
      resetForContextChange();
    };
    window.addEventListener('tnm:account-context', handleContextReset);
    window.addEventListener('tnm:context-stale', handleContextReset);
    window.addEventListener('tnm:unauthorized', handleContextReset);
    return () => {
      window.removeEventListener('tnm:account-context', handleContextReset);
      window.removeEventListener('tnm:context-stale', handleContextReset);
      window.removeEventListener('tnm:unauthorized', handleContextReset);
    };
  }, [resetForContextChange]);

  useEffect(() => () => {
    if (feedbackTimerRef.current) clearTimeout(feedbackTimerRef.current);
  }, []);

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLocaleLowerCase('vi-VN');
    return items.filter((item) => {
      if (filterTab === 'unclassified' && item.classification !== null) return false;
      if (filterTab !== 'all' && filterTab !== 'unclassified' && item.classification !== filterTab) return false;
      if (!q) return true;
      const meta = educationClassificationMeta(item.classification);
      return `${item.name} ${meta.label}`.toLocaleLowerCase('vi-VN').includes(q);
    });
  }, [items, filterTab, searchQuery]);

  const openEditor = (item) => {
    pendingOpRef.current = null;
    setEditingItem(item);
    setFormState({
      classification: item.classification || 'general_curriculum',
      sourceRef: item.sourceRef || '',
      reason: '',
    });
    setFormError('');
    setConflictDetected(false);
  };

  const closeEditor = () => {
    if (busy) return;
    pendingOpRef.current = null;
    setEditingItem(null);
    setFormError('');
    setConflictDetected(false);
  };

  const handleReloadAfterConflict = async () => {
    const currentId = editingItem?.disciplineId;
    const latest = await loadContent();
    setConflictDetected(false);
    setFormError('');
    pendingOpRef.current = null;
    if (!currentId || !latest) return;
    const fresh = latest.find((item) => item.disciplineId === currentId);
    if (fresh) {
      setEditingItem(fresh);
      setFormState((prev) => ({
        classification: fresh.classification || prev.classification || 'general_curriculum',
        sourceRef: fresh.sourceRef || prev.sourceRef || '',
        reason: prev.reason,
      }));
    } else {
      setEditingItem(null);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!editingItem || inFlightRef.current || busy) return;

    const classification = formState.classification;
    const sourceRef = formState.sourceRef.trim();
    const reason = formState.reason.trim();

    if (!isValidEducationRevision(editingItem.revision)) {
      setFormError('Phiên bản dữ liệu chưa hợp lệ. Vui lòng tải lại danh sách rồi thử lại.');
      return;
    }
    if (!isValidHttpsUrl(sourceRef, { disallowAuth: true })) {
      setFormError('Vui lòng nhập liên kết nguồn căn cứ chính thức hợp lệ bắt đầu bằng https://.');
      return;
    }
    if (!isValidAdminReason(reason)) {
      setFormError('Lý do cập nhật cần có từ 10 đến 500 ký tự.');
      return;
    }

    const payloadWithoutOp = {
      expectedRevision: editingItem.revision,
      classification,
      sourceRef,
      reason,
    };
    const opKey = JSON.stringify(['education-content.update', editingItem.disciplineId, payloadWithoutOp]);
    if (pendingOpRef.current?.key !== opKey) {
      pendingOpRef.current = { key: opKey, id: crypto.randomUUID() };
    }

    const requestSeq = requestSeqRef.current;
    inFlightRef.current = true;
    setBusy(true);
    setFormError('');
    setConflictDetected(false);

    try {
      const res = await updateAdminEducationContent(editingItem.disciplineId, {
        ...payloadWithoutOp,
        operationId: pendingOpRef.current.id,
      });

      if (requestSeq !== requestSeqRef.current) return;

      if (res.ok) {
        const updatedName = editingItem.name;
        pendingOpRef.current = null;
        setEditingItem(null);
        setFormError('');
        showFeedback('success', `Đã cập nhật phân loại nội dung giáo dục cho môn "${updatedName}".`);
        await loadContent();
      } else {
        if (res.status > 0 && res.status < 500) {
          pendingOpRef.current = null;
        }
        if (res.status === 409) {
          setConflictDetected(true);
        }
        setFormError(adminCatalogErrorMessage(res, 'education'));
      }
    } finally {
      inFlightRef.current = false;
      setBusy(false);
    }
  };

  const trimmedReasonLength = formState.reason.trim().length;

  return (
    <section aria-label="Quản trị phân loại nội dung giáo dục">
      <div className="admin-info-callout" style={{ marginBottom: 16 }}>
        <BookOpen size={20} aria-hidden="true" />
        <div>
          <strong>Phân loại nội dung giáo dục theo nguồn chính thức</strong>
          <p>
            Xác định chính xác từng môn học thuộc chương trình phổ thông hay các nhóm năng khiếu, thể thao, kỹ năng sống được phép để áp dụng đúng quy tắc kiểm soát trên toàn hệ thống.
          </p>
        </div>
      </div>

      {feedback && (
        <div
          className={`admin-feedback-banner ${feedback.type === 'success' ? 'admin-feedback-banner--success' : 'admin-feedback-banner--info'}`}
          role="status"
        >
          <Check size={18} aria-hidden="true" />
          <span>{feedback.message}</span>
        </div>
      )}

      {loadError && (
        <div className="admin-callout admin-callout--danger" role="alert" style={{ marginBottom: 16 }}>
          <span>{loadError}</span>
        </div>
      )}

      <div className="admin-filter-bar" style={{ flexWrap: 'wrap', gap: 12 }}>
        <div className="admin-tabs" role="tablist" aria-label="Lọc theo phân loại nội dung giáo dục">
          {FILTER_OPTIONS.map((option) => (
            <button
              key={option.id}
              type="button"
              role="tab"
              aria-selected={filterTab === option.id}
              className={`admin-tab ${filterTab === option.id ? 'is-active' : ''}`}
              onClick={() => setFilterTab(option.id)}
            >
              {option.label}
            </button>
          ))}
        </div>

        <label className="admin-filter-bar__search">
          <Search size={16} aria-hidden="true" />
          <input
            type="search"
            aria-label="Tìm kiếm môn học theo tên hoặc phân loại"
            placeholder="Tìm môn học hoặc nhóm phân loại..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            maxLength={120}
          />
        </label>

        <Button type="button" variant="secondary" size="sm" disabled={loading || busy} onClick={loadContent}>
          <RefreshCw size={15} aria-hidden="true" /> Tải lại
        </Button>
      </div>

      <div className="admin-record-counter" role="status">
        {loading ? 'Đang tải danh sách phân loại nội dung giáo dục…' : formatVisibleCount(filteredItems.length, items.length)}
      </div>

      <div
        className="admin-table-container admin-table-scroll"
        tabIndex={0}
        role="region"
        aria-label="Bảng phân loại nội dung giáo dục"
      >
        <table
          className="admin-table admin-table--subjects admin-table--api"
          style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '0.875rem', minWidth: 760 }}
        >
          <thead>
            <tr>
              <th>Môn học / Lĩnh vực</th>
              <th>Phân loại nội dung</th>
              <th>Nguồn căn cứ chính thức</th>
              <th>Phiên bản</th>
              <th>Thao tác</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={5} className="admin-table__empty">
                  <p className="admin-empty-text" role="status">Đang tải dữ liệu từ máy chủ…</p>
                </td>
              </tr>
            ) : filteredItems.length === 0 ? (
              <tr>
                <td colSpan={5} className="admin-table__empty">
                  <div className="admin-empty-wrap">
                    <TNMIcon name="empty_search" size={48} />
                    <p className="admin-empty-text">
                      {items.length === 0
                        ? 'Chưa có dữ liệu môn học để phân loại.'
                        : 'Không tìm thấy môn học phù hợp bộ lọc hiện tại.'}
                    </p>
                  </div>
                </td>
              </tr>
            ) : (
              filteredItems.map((item) => {
                const meta = educationClassificationMeta(item.classification);
                const host = safeHttpsHostname(item.sourceRef);
                return (
                  <tr
                    key={item.disciplineId}
                    data-discipline-id={item.disciplineId}
                    data-revision={item.revision}
                  >
                    <td>
                      <strong>{item.name}</strong>
                    </td>
                    <td>
                      <Badge tone={meta.tone} dot={item.classification === null}>
                        {meta.label}
                      </Badge>
                    </td>
                    <td>
                      {host ? (
                        <a
                          href={item.sourceRef}
                          target="_blank"
                          rel="noopener noreferrer"
                          style={{ display: 'inline-flex', alignItems: 'center', gap: 4, color: 'var(--brand-primary, #d83d2e)', fontWeight: 600 }}
                          title={item.sourceRef}
                        >
                          <span>{host}</span>
                          <ExternalLink size={13} aria-hidden="true" />
                        </a>
                      ) : (
                        <span className="admin-api-muted">Chưa cập nhật</span>
                      )}
                    </td>
                    <td>
                      {item.revision > 0 ? `Lần ${item.revision}` : 'Chưa thiết lập'}
                    </td>
                    <td className="admin-table__actions-cell">
                      <div className="admin-row-actions admin-row-actions--text">
                        <Button
                          type="button"
                          size="sm"
                          variant="secondary"
                          disabled={busy}
                          onClick={() => openEditor(item)}
                        >
                          Cập nhật phân loại
                        </Button>
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      <AdminSlideOver
        open={Boolean(editingItem)}
        onClose={closeEditor}
        title="Cập nhật phân loại nội dung giáo dục"
        subtitle={editingItem?.name}
        badge={
          editingItem && (
            <Badge tone={educationClassificationMeta(editingItem.classification).tone}>
              {educationClassificationMeta(editingItem.classification).label}
            </Badge>
          )
        }
      >
        {editingItem && (
          <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }} noValidate>
            {formError && (
              <div className="admin-callout admin-callout--danger" role="alert" style={{ flexDirection: 'column', gap: 8 }}>
                <span>{formError}</span>
                {conflictDetected && (
                  <div>
                    <Button type="button" size="sm" variant="secondary" disabled={loading || busy} onClick={handleReloadAfterConflict}>
                      <RefreshCw size={14} aria-hidden="true" /> Tải phiên bản mới nhất
                    </Button>
                  </div>
                )}
              </div>
            )}

            <div className="admin-detail-group">
              <dl className="admin-detail-grid">
                <div>
                  <dt>Môn học</dt>
                  <dd><strong>{editingItem.name}</strong></dd>
                </div>
                <div>
                  <dt>Phiên bản hiện tại</dt>
                  <dd>{editingItem.revision > 0 ? `Lần ${editingItem.revision}` : 'Chưa thiết lập (0)'}</dd>
                </div>
              </dl>
            </div>

            <div>
              <label
                htmlFor="edu-content-classification"
                style={{ display: 'block', fontWeight: 600, fontSize: '0.875rem', marginBottom: 4 }}
              >
                Phân loại nội dung giáo dục *
              </label>
              <select
                id="edu-content-classification"
                className="admin-select"
                style={{ width: '100%' }}
                value={formState.classification}
                onChange={(e) => {
                  setFormState((prev) => ({ ...prev, classification: e.target.value }));
                  if (formError) setFormError('');
                }}
                disabled={busy}
                required
              >
                {EDUCATION_CONTENT_CLASSIFICATIONS.map((option) => (
                  <option key={option.id} value={option.id}>
                    {option.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="edu-content-source-ref"
                style={{ display: 'block', fontWeight: 600, fontSize: '0.875rem', marginBottom: 4 }}
              >
                Liên kết nguồn căn cứ chính thức (https://) *
              </label>
              <input
                id="edu-content-source-ref"
                type="url"
                className="admin-input"
                style={{ width: '100%' }}
                value={formState.sourceRef}
                onChange={(e) => {
                  setFormState((prev) => ({ ...prev, sourceRef: e.target.value }));
                  if (formError) setFormError('');
                }}
                placeholder="https://vanban.chinhphu.vn/..."
                maxLength={2048}
                disabled={busy}
                required
              />
            </div>

            <div>
              <label
                htmlFor="edu-content-reason"
                style={{ display: 'block', fontWeight: 600, fontSize: '0.875rem', marginBottom: 4 }}
              >
                Lý do cập nhật * (10–500 ký tự)
              </label>
              <textarea
                id="edu-content-reason"
                className="admin-input"
                style={{ width: '100%', minHeight: 96, resize: 'vertical' }}
                value={formState.reason}
                onChange={(e) => {
                  setFormState((prev) => ({ ...prev, reason: e.target.value }));
                  if (formError) setFormError('');
                }}
                placeholder="Nêu rõ căn cứ văn bản hoặc lý do điều chỉnh phân loại..."
                minLength={10}
                maxLength={500}
                disabled={busy}
                required
              />
              <small className="admin-api-muted" style={{ display: 'block', marginTop: 4 }}>
                {trimmedReasonLength}/500 ký tự (tối thiểu 10 ký tự)
              </small>
            </div>

            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 8 }}>
              <Button type="button" variant="secondary" disabled={busy} onClick={closeEditor}>
                Hủy
              </Button>
              <Button type="submit" variant="primary" disabled={busy}>
                {busy ? 'Đang lưu…' : 'Lưu phân loại'}
              </Button>
            </div>
          </form>
        )}
      </AdminSlideOver>
    </section>
  );
}
