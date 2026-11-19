import { useState } from 'react';
import { Send, FileCheck } from 'lucide-react';
import Button from '../../components/Button.jsx';
import { appealReasons, evidenceTypes, EVIDENCE_FILE_LIMIT, EVIDENCE_TOTAL_LIMIT, safeEvidenceLink } from '../domain/appeals.js';
import TNMIcon from '../../design-system/TNMIcon.jsx';

export default function AppealForm({ issues = [], onSubmit, response = false, allowFiles = true }) {
  const [issueId, setIssueId] = useState('');
  const [reason, setReason] = useState('misunderstanding');
  const [content, setContent] = useState('');
  const [url, setUrl] = useState('');
  const [description, setDescription] = useState('');
  const [files, setFiles] = useState([]);
  const [truthful, setTruthful] = useState(false);
  const [error, setError] = useState('');
  const [reading, setReading] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const readFiles = async (event) => {
    const selected = [...event.target.files];
    if (
      selected.length > 3 ||
      selected.some((f) => f.size > EVIDENCE_FILE_LIMIT || !evidenceTypes.includes(f.type)) ||
      selected.reduce((sum, f) => sum + f.size, 0) > EVIDENCE_TOTAL_LIMIT
    ) {
      setError('Chọn tối đa 3 ảnh/PDF, mỗi tệp ≤ 500 KB, tổng ≤ 1 MB.');
      event.target.value = '';
      return;
    }
    setReading(true);
    setError('');
    try {
      const payloads = await Promise.all(
        selected.map(
          (file) =>
            new Promise((resolve, reject) => {
              const reader = new FileReader();
              reader.onerror = reject;
              reader.onload = () =>
                resolve({
                  kind: 'file',
                  name: file.name,
                  type: file.type,
                  data: reader.result,
                  size: file.size,
                });
              reader.readAsDataURL(file);
            })
        )
      );
      setFiles(payloads);
    } catch {
      setError('Không đọc được tệp. Vui lòng chọn lại.');
    } finally {
      setReading(false);
    }
  };

  const submit = async (event) => {
    event.preventDefault();
    if (!allowFiles) {
      if (!response && !issueId) {
        setError('Chọn sự cố liên quan tới bạn.');
        return;
      }
      const trimmedContent = content.trim();
      if (trimmedContent.length < 20 || trimmedContent.length > 10000) {
        setError('Nội dung giải trình phải từ 20 đến 10.000 ký tự.');
        return;
      }
      if (!safeEvidenceLink(url.trim())) {
        setError('Liên kết bằng chứng phải là URL http/https hợp lệ.');
        return;
      }
      if (!description.trim()) {
        setError('Mô tả rõ nguồn và nội dung của bằng chứng.');
        return;
      }
      if (!truthful) {
        setError('Cần cam kết nội dung và bằng chứng trung thực.');
        return;
      }
    }
    const evidence = [
      ...files.map((file) => ({ ...file, description: description.trim() })),
      ...(url.trim() ? [{ kind: 'link', url: url.trim(), description: description.trim() }] : []),
    ];
    setSubmitting(true);
    try {
      const result = await onSubmit({ issueId, reason, content: allowFiles ? content : content.trim(), evidence, truthful });
      if (result?.error) setError(result.error);
      else {
        setError('');
        setContent('');
        setUrl('');
        setDescription('');
        setFiles([]);
        setTruthful(false);
        event.target.reset();
      }
    } catch (failure) {
      setError(failure.message || 'Không gửi được kháng cáo.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form className="appeal-form" onSubmit={submit} noValidate>
      <div className="appeal-form-header">
        <div className="appeal-form-header__top">
          <TNMIcon name={response ? 'dispute_evidence' : 'user_appeal'} size={38} animated />
          <h2>{response ? 'Bổ sung giải trình và bằng chứng' : 'Gửi kháng cáo'}</h2>
        </div>
        <p>
          Giải thích rõ sự việc và cung cấp tài liệu có thể đối chiếu. Bằng chứng sẽ được Admin xem xét, chưa được xác thực tự động.
        </p>
      </div>

      {!response && (
        <>
          <label>
            Sự cố cần kháng cáo
            <select value={issueId} onChange={(e) => setIssueId(e.target.value)} required>
              <option value="">Chọn sự cố liên quan tới bạn</option>
              {issues.map((i) => (
                <option value={i.id} key={i.id}>
                  {i.id} · {i.title || i.label}
                </option>
              ))}
            </select>
          </label>
          {!issues.length && (
            <p className="appeal-field-hint">Chưa có sự cố báo cáo bạn trong dữ liệu hiện có.</p>
          )}

          <label>
            Lý do kháng cáo
            <select value={reason} onChange={(e) => setReason(e.target.value)}>
              {Object.entries(appealReasons).map(([code, label]) => (
                <option value={code} key={code}>
                  {label}
                </option>
              ))}
            </select>
          </label>
        </>
      )}

      <div className="appeal-textarea-wrapper">
        <label>
          {response ? 'Nội dung phản hồi' : 'Nội dung giải trình'}
          <textarea
            value={content}
            onChange={(e) => setContent(e.target.value)}
            rows={5}
            required
            minLength={20}
            maxLength={10000}
            placeholder="Mốc thời gian, phần bị hiểu nhầm, diễn biến và đề nghị xem xét..."
          />
        </label>
        <div className="appeal-textarea-meta">
          <span>Tối thiểu 20 ký tự</span>
          <span>{content.length}/10.000 ký tự</span>
        </div>
      </div>

      <fieldset className="appeal-fieldset">
        <legend>Bằng chứng bắt buộc</legend>
        <p>
          {allowFiles
            ? 'Cung cấp liên kết hoặc tải ảnh/PDF. Tối đa 3 bằng chứng; tệp ≤ 500 KB, tổng tệp ≤ 1 MB trong bản demo.'
            : 'API hiện nhận liên kết bằng chứng. Tải ảnh/PDF chưa được hỗ trợ.'}
        </p>

        <label>
          {response ? 'Liên kết bằng chứng phản hồi' : 'Liên kết bằng chứng'}
          <input
            type="url"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder="https://..."
            required={!allowFiles}
          />
        </label>

        {allowFiles && (
          <label className="appeal-file-field">
            Tệp bằng chứng
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp,application/pdf"
              multiple
              onChange={readFiles}
            />
          </label>
        )}

        {allowFiles && files.length > 0 && (
          <div className="appeal-files-chips">
            {files.map((f) => (
              <span key={f.name} className="appeal-file-chip">
                <FileCheck size={14} />
                <span className="appeal-file-chip-name">{f.name}</span>
                {f.size && (
                  <span className="appeal-file-chip-size">
                    ({Math.round(f.size / 1024)} KB)
                  </span>
                )}
              </span>
            ))}
          </div>
        )}

        <label>
          {response ? 'Mô tả nguồn bằng chứng phản hồi' : 'Mô tả và nguồn bằng chứng'}
          <textarea
            rows={3}
            required
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Ai cung cấp, thời điểm ghi nhận và nội dung cần đối chiếu..."
          />
        </label>
      </fieldset>

      <label className="appeal-check">
        <input
          type="checkbox"
          checked={truthful}
          onChange={(e) => setTruthful(e.target.checked)}
        />
        {response
          ? 'Tôi cam kết phản hồi và bằng chứng trung thực, không chỉnh sửa gây hiểu nhầm.'
          : 'Tôi cam kết nội dung và bằng chứng trung thực, không chỉnh sửa gây hiểu nhầm.'}
      </label>

      {error && <p className="appeal-error" role="alert">{error}</p>}

      <Button
        type="submit"
        disabled={reading || submitting || (!response && !issues.length)}
      >
        {reading ? 'Đang đọc bằng chứng...' : submitting ? 'Đang gửi...' : response ? 'Gửi phản hồi' : 'Gửi kháng cáo'}
      </Button>
    </form>
  );
}
