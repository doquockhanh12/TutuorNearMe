import { useCallback, useEffect, useState } from 'react';
import { isApiMode } from '../../api/mode.js';
import { fetchIdentityVerificationStatus } from '../../api/tutor.js';
import { identityReviewLabel, identityStatusLabel } from '../auth/identityStatusLabel.js';
import useDemoDomain from '../domain/DemoDomainContext.jsx';
import TNMIcon from '../../design-system/TNMIcon.jsx';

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
  const [error, setError] = useState('');

  const loadStatus = useCallback(async (signal) => {
    setLoading(true);
    const result = await fetchIdentityVerificationStatus(signal);
    if (signal?.aborted) return;
    setLoading(false);
    if (!result.ok) {
      setEkyc(null);
      setError(identityStatusLabel('unavailable'));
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

  const accountStatus = ekyc?.status ?? (error ? null : profile?.identityVerificationStatus ?? 'unverified');
  const caseStatus = ekyc?.verificationStatus || 'not_started';
  const session = ekyc?.session || null;
  const isVerified = accountStatus === 'verified';
  const accountStatusLabel = identityReviewLabel(error ? 'unavailable' : accountStatus, caseStatus);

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
          {accountStatusLabel}
        </span>
      </div>

      <div className="tutor-verification__meta">
        <p>
          Trạng thái danh tính: <strong data-testid="account-identity-status">{accountStatusLabel}</strong>
          {ekyc?.verifiedAt ? ` · Xác minh lúc ${new Date(ekyc.verifiedAt).toLocaleString('vi-VN')}` : ''}
        </p>
        <p>
          Phiên eKYC: <strong>{identityStatusLabel(caseStatus)}</strong> · Hồ sơ Tutor:{' '}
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
                <small className="tutor-ekyc-step__sub">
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
            <small className="tutor-ekyc-expiry">
              Hạn phiên hiện tại: {new Date(session.expiresAt).toLocaleString('vi-VN')}
            </small>
          )}
        </div>
      )}

      <p className="tutor-verification__note">
        Dùng ứng dụng di động TutorNearMe để xác minh danh tính. Trạng thái trên Web được lấy từ máy chủ.
      </p>

      {error && (
        <p role="alert" style={{ color: 'var(--error)', fontSize: '0.84rem', fontWeight: 600, margin: 0 }}>
          {error}
        </p>
      )}
      <div className="tutor-verification__actions">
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
      <p className="tutor-verification__note">
        Hai mặt thẻ được lưu trong trình duyệt này để Admin xét duyệt demo. Không phải dịch vụ xác minh danh tính thật.
      </p>

      <div className="tutor-verification__images">
        {[
          ['front', 'trước'],
          ['back', 'sau'],
        ].map(([side, label]) => {
          const document = documents.find((d) => d.side === side);
          return (
            <label
              key={side}
              className="tutor-verification__upload-card"
            >
              <span>Ảnh mặt {label} thẻ sinh viên</span>
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp"
                onChange={(event) => select(side, event.target.files[0])}
              />
              {document && (
                <div className="tutor-verification__preview">
                  <img
                    src={document.dataUrl}
                    alt={`Mặt ${label} thẻ sinh viên`}
                    className="tutor-verification__preview-img"
                  />
                  <small className="tutor-verification__preview-name">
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
