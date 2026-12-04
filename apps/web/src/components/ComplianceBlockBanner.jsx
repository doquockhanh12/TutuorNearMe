import { AlertTriangle, Info, ShieldAlert } from 'lucide-react';
import { Link } from 'react-router-dom';
import { COMPLIANCE_BLOCK_MESSAGES } from '../data/legalPolicyDocuments.js';
import './legal-compliance.css';

export default function ComplianceBlockBanner({
  code,
  tone = 'danger',
  title,
  message,
  detail,
  links,
  showPoliciesLink = true,
  className = '',
}) {
  const preset = code ? COMPLIANCE_BLOCK_MESSAGES[code] : null;
  const resolvedMessage = message || preset?.message || title || '';
  const resolvedDetail = detail !== undefined ? detail : preset?.detail || '';
  const showLink = showPoliciesLink && (!Array.isArray(links) || links.length > 0 || !links);

  const Icon = tone === 'info' ? Info : tone === 'warn' ? AlertTriangle : ShieldAlert;
  const toneClass = tone === 'info' ? 'is-info' : tone === 'warn' ? 'is-warn' : '';

  return (
    <div
      className={`lgc-banner ${toneClass} ${className}`.trim()}
      role={tone === 'info' ? 'note' : 'alert'}
      data-compliance-code={code || undefined}
    >
      <div className="lgc-banner__head">
        <Icon size={18} className="lgc-banner__icon" aria-hidden="true" />
        <div className="lgc-banner__title-wrap">
          {resolvedMessage && <p className="lgc-banner__message">{resolvedMessage}</p>}
          {resolvedDetail && <p className="lgc-banner__detail">{resolvedDetail}</p>}
          {showLink && (
            <div className="lgc-banner__links">
              <Link to="/policies" className="lgc-law-link">
                <span>Xem Điều khoản &amp; Chính sách</span>
              </Link>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
