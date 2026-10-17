import { Link2, FileText, Image as ImageIcon, Download } from 'lucide-react';
import { safeEvidenceLink } from '../domain/appeals.js';

export default function AppealEvidence({ evidence = [] }) {
  if (!evidence || !evidence.length) {
    return <p className="appeal-evidence-empty">Chưa có bằng chứng đính kèm trong hồ sơ.</p>;
  }

  return (
    <div className="appeal-evidence-list">
      {evidence.map((item, index) => (
        <article key={index} className="appeal-evidence-item">
          <div className="appeal-evidence-item__head">
            <span className="appeal-evidence-icon-wrap" aria-hidden="true">
              {item.kind === 'link' ? (
                <Link2 size={15} />
              ) : item.type === 'application/pdf' ? (
                <FileText size={15} />
              ) : (
                <ImageIcon size={15} />
              )}
            </span>
            <div className="appeal-evidence-title-group">
              <strong>{item.name || `Bằng chứng ${index + 1}`}</strong>
              <span className="appeal-evidence-badge">
                {item.kind === 'link'
                  ? 'Liên kết đối chiếu'
                  : item.type === 'application/pdf'
                  ? 'Tài liệu PDF'
                  : 'Hình ảnh'}
              </span>
            </div>
          </div>

          {item.description && (
            <p className="appeal-evidence-desc">{item.description}</p>
          )}

          {item.kind === 'link' && safeEvidenceLink(item.url) && (
            <div className="appeal-evidence-action">
              <a
                href={safeEvidenceLink(item.url)}
                target="_blank"
                rel="noopener noreferrer"
                className="appeal-evidence-btn appeal-evidence-btn--link"
              >
                <Link2 size={14} aria-hidden="true" /> Mở bằng chứng
              </a>
            </div>
          )}

          {item.kind === 'file' &&
            item.type?.startsWith('image/') &&
            item.data?.startsWith(`data:${item.type};base64,`) && (
              <div className="appeal-evidence-media-wrap">
                <img
                  src={item.data}
                  alt={item.description}
                  className="appeal-evidence-image"
                />
              </div>
            )}

          {item.kind === 'file' &&
            item.type === 'application/pdf' &&
            item.data?.startsWith('data:application/pdf;base64,') && (
              <div className="appeal-evidence-action">
                <a
                  href={item.data}
                  download={item.name}
                  className="appeal-evidence-btn appeal-evidence-btn--pdf"
                >
                  <Download size={14} aria-hidden="true" /> Tải bằng chứng PDF
                </a>
              </div>
            )}
        </article>
      ))}
    </div>
  );
}
