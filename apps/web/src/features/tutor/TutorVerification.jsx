import { useState } from 'react';
import { isApiMode } from '../../api/mode.js';
import useDemoDomain from '../domain/DemoDomainContext.jsx';
import TNMIcon from '../../design-system/TNMIcon.jsx';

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
    return (
      <section className="tutor-stitch-card flow-form tutor-verification" aria-label="Xác minh danh tính">
        <div className="tutor-stitch-card__head">
          <div className="tutor-stitch-card__title-group">
            <TNMIcon name="id_verified" confirmed={Boolean(profile?.verified)} size={32} motion="lift" />
            <div>
              <h2 className="tutor-stitch-card__title">Danh tính & phê duyệt hồ sơ</h2>
              <p className="tutor-stitch-card__desc">Đối chiếu thẻ căn cước và xác thực sinh trắc học</p>
            </div>
          </div>
        </div>
        <p>Danh tính: {profile?.identityVerificationStatus || 'Chưa có thông tin'}. Hồ sơ Tutor: {profile?.moderationStatus || 'Chưa có thông tin'}.</p>
        <p style={{ fontSize: '0.82rem', color: 'var(--on-surface-variant)' }}>
          Nhà cung cấp CCCD/NFC/liveness chưa được kết nối. Không tải tài liệu thật hoặc tự cấp xác minh.
        </p>
        <button className="tutor-stitch-btn tutor-stitch-btn--secondary" disabled style={{ width: '100%' }}>
          Xác minh · Chưa kết nối nhà cung cấp
        </button>
      </section>
    );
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
                  <small style={{ display: 'block', padding: '0.35rem 0.5rem', fontSize: '0.75rem', color: 'var(--on-surface-variant)', background: '#ffffff', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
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
