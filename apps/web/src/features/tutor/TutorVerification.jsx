import { useCallback, useEffect, useRef, useState } from 'react';
import { isApiMode } from '../../api/mode.js';
import { fetchIdentityVerificationStatus, startIdentityVerification } from '../../api/tutor.js';
import useDemoDomain from '../domain/DemoDomainContext.jsx';
import TNMIcon from '../../design-system/TNMIcon.jsx';

const EKYC_STATUS_LABELS = {
  not_started: 'Chưa bắt đầu',
  unverified: 'Chưa xác minh',
  in_progress: 'Đang thực hiện trên ứng dụng di động',
  processing: 'Đang xử lý đối chiếu',
  pending_review: 'Chờ Admin xét duyệt thủ công',
  verified: 'Đã xác minh danh tính',
  retry_required: 'Cần quét lại theo hướng dẫn',
  rejected: 'Bị từ chối',
  expired: 'Phiên xác minh đã hết hạn',
};

const MODERATION_LABELS = {
  draft: 'Bản nháp',
  pending_review: 'Chờ duyệt hồ sơ',
  approved: 'Đã duyệt hồ sơ',
  rejected: 'Bị từ chối',
  suspended: 'Đang tạm khóa',
};

const CHIP_CHECK_LABELS = {
  passed: 'Đạt',
  failed: 'Không đạt',
  not_supported: 'Chip không hỗ trợ',
  unverified: 'Chưa kiểm tra',
};

function ApiTutorVerification({ profile }) {
  const [ekyc, setEkyc] = useState(null);
  const [loading, setLoading] = useState(true);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const startOpRef = useRef(null);

  const loadStatus = useCallback(async (signal) => {
    setLoading(true);
    const result = await fetchIdentityVerificationStatus(signal);
    if (signal?.aborted) return;
    setLoading(false);
    if (!result.ok) {
      setError(result.error || 'Không tải được trạng thái eKYC.');
      return;
    }
    setEkyc(result.data);
    setError('');
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    loadStatus(controller.signal);
    return () => controller.abort();
  }, [loadStatus]);

  const handleStart = async (restart = false) => {
    if (starting) return;
    setStarting(true);
    setError('');
    setNotice('');
    if (!startOpRef.current || restart) startOpRef.current = crypto.randomUUID();
    const result = await startIdentityVerification(startOpRef.current, restart);
    setStarting(false);
    if (!result.ok) {
      setError(result.error || 'Không thể khởi tạo phiên xác minh eKYC.');
      return;
    }
    startOpRef.current = null;
    setNotice('Đã tạo/khôi phục phiên Hybrid eKYC. Vui lòng tiếp tục quét CCCD, chip NFC và Active Liveness trên ứng dụng di động TutorNearMe.');
    await loadStatus();
  };

  const accountStatus = ekyc?.status || profile?.identityVerificationStatus || 'unverified';
  const caseStatus = ekyc?.verificationStatus || 'not_started';
  const session = ekyc?.session || null;
  const isVerified = accountStatus === 'verified' || Boolean(profile?.verified);
  const canStart = !isVerified && !['pending_review', 'processing'].includes(caseStatus);
  const needsRestart = ['expired', 'retry_required', 'rejected'].includes(caseStatus);

  return (
    <section className="tutor-stitch-card flow-form tutor-verification" aria-label="Xác minh danh tính">
      <div className="tutor-stitch-card__head">
        <div className="tutor-stitch-card__title-group">
          <TNMIcon name="id_verified" confirmed={isVerified} size={32} motion="lift" />
          <div>
            <h2 className="tutor-stitch-card__title">Danh tính Hybrid Regula eKYC & NFC</h2>
            <p className="tutor-stitch-card__desc">Quét quang học CCCD 2 mặt, chip NFC độc lập (PA/AA/CA) & Active Liveness</p>
          </div>
        </div>
        <span className={`tutor-stitch-badge ${isVerified ? 'tutor-stitch-badge--success' : caseStatus === 'pending_review' ? 'tutor-stitch-badge--primary' : 'tutor-stitch-badge--neutral'}`}>
          {EKYC_STATUS_LABELS[accountStatus] || accountStatus}
        </span>
      </div>

      <div style={{ display: 'grid', gap: '0.4rem', fontSize: '0.84rem', marginBottom: '0.75rem' }}>
        <p style={{ margin: 0 }}>
          Trạng thái danh tính: <strong>{EKYC_STATUS_LABELS[accountStatus] || accountStatus}</strong>
          {ekyc?.verifiedAt ? ` · Xác minh lúc ${new Date(ekyc.verifiedAt).toLocaleString('vi-VN')}` : ''}
        </p>
        <p style={{ margin: 0 }}>
          Phiên eKYC: <strong>{EKYC_STATUS_LABELS[caseStatus] || caseStatus}</strong> · Hồ sơ Tutor:{' '}
          <strong>{MODERATION_LABELS[profile?.moderationStatus] || profile?.moderationStatus || 'Chưa có thông tin'}</strong>
        </p>
      </div>

      {session && (
        <div className="tutor-ekyc-steps" aria-label="Tiến độ các bước Hybrid eKYC">
          <div className="tutor-ekyc-step">
            <span>1. Quét quang học CCCD 2 mặt (Regula Document)</span>
            <span className={`tutor-stitch-badge ${session.documentCompleted ? 'tutor-stitch-badge--success' : 'tutor-stitch-badge--neutral'}`}>
              {session.documentCompleted ? 'Đã hoàn tất' : 'Chờ thực hiện'}
            </span>
          </div>
          <div className="tutor-ekyc-step">
            <span>
              2. Đọc chip NFC độc lập
              {session.chipChecks && (
                <small style={{ display: 'block', color: 'var(--on-surface-variant)' }}>
                  PA: {CHIP_CHECK_LABELS[session.chipChecks.pa] || session.chipChecks.pa} · AA: {CHIP_CHECK_LABELS[session.chipChecks.aa] || session.chipChecks.aa} · CA: {CHIP_CHECK_LABELS[session.chipChecks.ca] || session.chipChecks.ca}
                </small>
              )}
            </span>
            <span className={`tutor-stitch-badge ${session.nfcCompleted ? 'tutor-stitch-badge--success' : 'tutor-stitch-badge--neutral'}`}>
              {session.nfcCompleted ? 'Đã hoàn tất' : 'Chờ thực hiện'}
            </span>
          </div>
          <div className="tutor-ekyc-step">
            <span>3. Active Liveness & đối khớp khuôn mặt (Regula Face)</span>
            <span className={`tutor-stitch-badge ${session.faceCompleted ? 'tutor-stitch-badge--success' : 'tutor-stitch-badge--neutral'}`}>
              {session.faceCompleted ? 'Đã hoàn tất' : 'Chờ thực hiện'}
            </span>
          </div>
          {session.expiresAt && (
            <small style={{ color: 'var(--on-surface-variant)', fontSize: '0.76rem' }}>
              Hạn phiên hiện tại: {new Date(session.expiresAt).toLocaleString('vi-VN')}
            </small>
          )}
        </div>
      )}

      <p style={{ fontSize: '0.8rem', color: 'var(--on-surface-variant)', margin: '0 0 0.9rem' }}>
        Quét CCCD gắn chip, đọc NFC (PA/AA/CA) và Active Liveness được thực hiện trực tiếp trên ứng dụng di động TutorNearMe. Trình duyệt web chỉ khởi tạo phiên và theo dõi trạng thái thực tế từ máy chủ.
      </p>

      {error && (
        <p role="alert" style={{ color: 'var(--error)', fontSize: '0.84rem', fontWeight: 600, margin: '0 0 0.75rem' }}>
          {error}
        </p>
      )}
      {notice && (
        <p role="status" style={{ color: 'var(--tertiary)', fontSize: '0.84rem', fontWeight: 600, margin: '0 0 0.75rem' }}>
          {notice}
        </p>
      )}

      <div style={{ display: 'flex', gap: '0.6rem', flexWrap: 'wrap' }}>
        {canStart && (
          <button
            type="button"
            className="tutor-stitch-btn tutor-stitch-btn--primary"
            disabled={starting || loading}
            onClick={() => handleStart(needsRestart)}
            style={{ flex: 1 }}
          >
            {starting ? 'Đang xử lý…' : needsRestart ? 'Khởi tạo lại phiên eKYC' : session ? 'Tiếp tục phiên eKYC (App di động)' : 'Bắt đầu phiên eKYC (App di động)'}
          </button>
        )}
        <button
          type="button"
          className="tutor-stitch-btn tutor-stitch-btn--secondary"
          disabled={loading}
          onClick={() => loadStatus()}
        >
          {loading ? 'Đang tải…' : 'Làm mới trạng thái'}
        </button>
      </div>
    </section>
  );
}

export default function TutorVerification() {
  const { profiles, tutorId, saveTutorVerificationDocuments } = useDemoDomain();
  const profile = profiles.find((p) => p.id === tutorId);
  const [documents, setDocuments] = useState(profile?.verificationDocuments || []);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  async function select(side, file) {
    setMessage('');
    setError('');
    if (!file) return;
    if (!file.type.startsWith('image/') || file.size > 500 * 1024) {
      setError('Chọn ảnh JPG/PNG/WebP tối đa 500 KB mỗi mặt.');
      return;
    }
    const dataUrl = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
    setDocuments((current) => [
      ...current.filter((d) => d.side !== side),
      { side, name: file.name, type: file.type, dataUrl },
    ]);
  }

  function submit() {
    const result = saveTutorVerificationDocuments(documents);
    if (result?.error) setError(result.error);
    else setMessage('Đã gửi hồ sơ demo, chờ Admin xét duyệt.');
  }

  if (isApiMode()) {
    return <ApiTutorVerification profile={profile} />;
  }

  return (
    <section className="tutor-stitch-card flow-form tutor-verification" aria-label="Xác minh thẻ sinh viên">
      <div className="tutor-stitch-card__head" style={{ marginBottom: '1rem' }}>
        <div className="tutor-stitch-card__title-group">
          <TNMIcon name="certificate_verified" confirmed={documents.length === 2} size={32} motion="lift" />
          <div>
            <h2 className="tutor-stitch-card__title">Thẻ sinh viên & tích xanh</h2>
            <p className="tutor-stitch-card__desc">Tải ảnh hai mặt thẻ sinh viên để mở khóa danh hiệu</p>
          </div>
        </div>
      </div>
      <p style={{ fontSize: '0.82rem', color: 'var(--on-surface-variant)', margin: '0 0 1rem' }}>
        Hai mặt thẻ được lưu trong trình duyệt này để Admin xét duyệt demo. Không phải dịch vụ xác minh danh tính thật.
      </p>

      <div className="tutor-verification__images" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '1rem', marginBottom: '1.25rem' }}>
        {[
          ['front', 'trước'],
          ['back', 'sau'],
        ].map(([side, label]) => {
          const document = documents.find((d) => d.side === side);
          return (
            <label
              key={side}
              style={{
                display: 'flex',
                flexDirection: 'column',
                gap: '0.5rem',
                fontSize: '0.85rem',
                fontWeight: 700,
                color: 'var(--on-surface)',
                background: 'var(--surface-container-low)',
                padding: '1rem',
                borderRadius: 'var(--radius-md)',
                border: '1px dashed var(--surface-container-high)',
                cursor: 'pointer',
              }}
            >
              Ảnh mặt {label} thẻ sinh viên
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp"
                onChange={(event) => select(side, event.target.files[0])}
                style={{ fontSize: '0.8rem' }}
              />
              {document && (
                <div style={{ marginTop: '0.5rem', borderRadius: 'var(--radius-sm)', overflow: 'hidden', border: '1px solid var(--surface-container-high)' }}>
                  <img
                    src={document.dataUrl}
                    alt={`Mặt ${label} thẻ sinh viên`}
                    style={{ width: '100%', maxHeight: '140px', objectFit: 'contain', background: '#000000', display: 'block' }}
                  />
                  <small style={{ display: 'block', padding: '0.35rem 0.5rem', fontSize: '0.75rem', color: 'var(--on-surface-variant)', background: 'var(--surface-bright, #ffffff)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {document.name}
                  </small>
                </div>
              )}
            </label>
          );
        })}
      </div>

      {error && (
        <p role="alert" className="flow-error" style={{ color: 'var(--error)', fontSize: '0.85rem', margin: '0 0 1rem', fontWeight: 600 }}>
          {error}
        </p>
      )}
      {message && (
        <p role="status" className="flow-success" style={{ color: 'var(--tertiary)', fontSize: '0.85rem', margin: '0 0 1rem', fontWeight: 700 }}>
          {message}
        </p>
      )}

      <button
        type="button"
        className="tutor-stitch-btn tutor-stitch-btn--primary"
        onClick={submit}
        disabled={documents.length !== 2}
        style={{ width: '100%' }}
      >
        Gửi hồ sơ xác minh demo
      </button>
    </section>
  );
}
