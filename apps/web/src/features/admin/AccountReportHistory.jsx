import { Flag, ShieldAlert, History } from 'lucide-react';
import Badge from '../../components/Badge.jsx';
import { issueStatusLabels, issueStatusTones } from '../domain/useAdminDomain.js';

function date(value) {
  return value ? new Date(value).toLocaleString('vi-VN') : 'Chưa có thời gian';
}

export default function AccountReportHistory({ account, history }) {
  return (
    <div className="admin-account-history">
      <div className="admin-history-header">
        <div>
          <strong style={{ fontSize: '1rem' }}>{account.name}</strong>
          <span style={{ color: 'var(--color-text-muted)', fontSize: '0.85rem', marginLeft: '6px' }}>@{account.username}</span>
        </div>
      </div>

      <div className="admin-history-summary">
        <div className="admin-history-stat">
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', color: 'var(--color-text-secondary)', fontSize: '0.8rem', fontWeight: 600 }}>
            <Flag size={14} className="admin-logs-actor-icon" />
            <span>Báo cáo đã gửi</span>
          </div>
          <strong style={{ fontSize: '1.25rem', display: 'block', marginTop: '4px' }}>
            {history.reports.length}
          </strong>
        </div>

        <div className="admin-history-stat admin-history-stat--warn">
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', color: 'var(--status-warning, #7a5800)', fontSize: '0.8rem', fontWeight: 600 }}>
            <ShieldAlert size={14} />
            <span>Cảnh cáo đã nhận</span>
          </div>
          <strong style={{ fontSize: '1.25rem', color: 'var(--status-warning, #7a5800)', display: 'block', marginTop: '4px' }}>
            {history.warningCount}
          </strong>
        </div>
      </div>

      <section aria-labelledby="history-reports" style={{ marginBottom: '18px' }}>
        <h3 id="history-reports" style={{ fontSize: '0.95rem', fontWeight: 700, marginBottom: '10px' }}>
          Báo cáo đã gửi
        </h3>
        {!history.reports.length && (
          <p style={{ color: 'var(--color-text-muted)', fontSize: '0.85rem' }}>Chưa có báo cáo đã gửi trong dữ liệu hiện có.</p>
        )}
        {history.reports.map((report) => (
          <details className="admin-history-record" key={report.id}>
            <summary style={{ cursor: 'pointer', fontWeight: 600, fontSize: '0.875rem', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <span>
                <strong>{report.id}</strong> · {report.title || report.label || 'Báo cáo'}
              </span>
              <Badge tone={issueStatusTones[report.status] || 'neutral'}>
                {issueStatusLabels[report.status] || report.status}
              </Badge>
            </summary>
            <div style={{ marginTop: '8px', paddingTop: '8px', borderTop: '1px solid var(--border-default-color, #e8e4dc)', fontSize: '0.85rem' }}>
              <p style={{ margin: '0 0 6px 0', color: 'var(--color-text-secondary)' }}>{report.description || 'Chưa có nội dung chi tiết.'}</p>
              <small style={{ color: 'var(--color-text-muted)' }}>Gửi lúc: {date(report.createdAt)}</small>
              {report.resolutionNote && (
                <p style={{ margin: '6px 0 0 0', color: 'var(--status-success, #2e7000)', fontWeight: 600 }}>
                  Kết quả: {report.resolutionNote}
                </p>
              )}
            </div>
          </details>
        ))}
      </section>

      <section aria-labelledby="history-warnings">
        <h3 id="history-warnings" style={{ fontSize: '0.95rem', fontWeight: 700, marginBottom: '10px' }}>
          Cảnh cáo đã nhận
        </h3>
        {!history.warningCount && (
          <p style={{ color: 'var(--color-text-muted)', fontSize: '0.85rem' }}>Chưa nhận cảnh cáo.</p>
        )}
        {history.warningCount > history.warnings.length && (
          <p style={{ color: 'var(--status-warning, #7a5800)', fontSize: '0.82rem', marginBottom: '8px' }}>
            Có {history.warningCount - history.warnings.length} cảnh cáo chưa có chi tiết trong dữ liệu hiện có.
          </p>
        )}
        {history.warnings.map((warning, index) => (
          <article className={`admin-history-record${warning.revoked ? '' : ' is-warn'}`} key={warning.id || index}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '6px' }}>
              <Badge tone={warning.revoked ? 'neutral' : 'warning'}>
                {warning.revoked ? 'Đã thu hồi' : 'Cảnh cáo'}
              </Badge>
              <small style={{ color: 'var(--color-text-muted)' }}>{date(warning.warnedAt)} · {warning.warnedBy || 'Chưa có người xử lý'}</small>
            </div>
            <p style={{ margin: '0 0 4px 0', color: 'var(--color-ink)', fontWeight: 500 }}>
              {warning.reason || 'Chưa có lý do cảnh cáo.'}
            </p>
            <p style={{ margin: 0, color: 'var(--color-text-muted)', fontSize: '0.8rem' }}>
              Sự cố liên quan: {warning.issueId || 'Chưa có mã sự cố'}
            </p>
          </article>
        ))}
      </section>
    </div>
  );
}
