import { Flag, ShieldAlert, History } from 'lucide-react';
import Badge from '../../components/Badge.jsx';
import { issueStatusLabels, issueStatusTones } from '../domain/useAdminDomain.js';

function date(value) {
  return value ? new Date(value).toLocaleString('vi-VN') : 'Chưa có thời gian';
}

export default function AccountReportHistory({ account, history }) {
  return (
    <div className="admin-account-history">
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', paddingBottom: '12px', borderBottom: '1px solid #E2E8F0', marginBottom: '14px' }}>
        <div>
          <strong style={{ fontSize: '1rem', color: '#0F172A' }}>{account.name}</strong>
          <span style={{ color: '#64748B', fontSize: '0.85rem', marginLeft: '6px' }}>@{account.username}</span>
        </div>
      </div>

      <div className="admin-history-summary" style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '10px', marginBottom: '18px' }}>
        <div style={{ padding: '10px 14px', background: '#F8FAFC', borderRadius: '8px', border: '1px solid #E2E8F0' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', color: '#475569', fontSize: '0.8rem', fontWeight: 600 }}>
            <Flag size={14} color="#2563EB" />
            <span>Báo cáo đã gửi</span>
          </div>
          <strong style={{ fontSize: '1.25rem', color: '#0F172A', display: 'block', marginTop: '4px' }}>
            {history.reports.length}
          </strong>
        </div>

        <div style={{ padding: '10px 14px', background: '#FFF7ED', borderRadius: '8px', border: '1px solid #FFEDD5' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', color: '#9A3412', fontSize: '0.8rem', fontWeight: 600 }}>
            <ShieldAlert size={14} color="#EA580C" />
            <span>Cảnh cáo đã nhận</span>
          </div>
          <strong style={{ fontSize: '1.25rem', color: '#9A3412', display: 'block', marginTop: '4px' }}>
            {history.warningCount}
          </strong>
        </div>
      </div>

      <section aria-labelledby="history-reports" style={{ marginBottom: '18px' }}>
        <h3 id="history-reports" style={{ fontSize: '0.95rem', fontWeight: 700, color: '#334155', marginBottom: '10px' }}>
          Báo cáo đã gửi
        </h3>
        {!history.reports.length && (
          <p style={{ color: '#94A3B8', fontSize: '0.85rem' }}>Chưa có báo cáo đã gửi trong dữ liệu hiện có.</p>
        )}
        {history.reports.map((report) => (
          <details className="admin-history-record" key={report.id} style={{ marginBottom: '8px', background: '#FFF', border: '1px solid #E2E8F0', borderRadius: '8px', padding: '10px 12px' }}>
            <summary style={{ cursor: 'pointer', fontWeight: 600, fontSize: '0.875rem', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <span>
                <strong>{report.id}</strong> · {report.title || report.label || 'Báo cáo'}
              </span>
              <Badge tone={issueStatusTones[report.status] || 'neutral'}>
                {issueStatusLabels[report.status] || report.status}
              </Badge>
            </summary>
            <div style={{ marginTop: '8px', paddingTop: '8px', borderTop: '1px solid #F1F5F9', fontSize: '0.85rem' }}>
              <p style={{ margin: '0 0 6px 0', color: '#334155' }}>{report.description || 'Chưa có nội dung chi tiết.'}</p>
              <small style={{ color: '#94A3B8' }}>Gửi lúc: {date(report.createdAt)}</small>
              {report.resolutionNote && (
                <p style={{ margin: '6px 0 0 0', color: '#166534', fontWeight: 500 }}>
                  Kết quả: {report.resolutionNote}
                </p>
              )}
            </div>
          </details>
        ))}
      </section>

      <section aria-labelledby="history-warnings">
        <h3 id="history-warnings" style={{ fontSize: '0.95rem', fontWeight: 700, color: '#334155', marginBottom: '10px' }}>
          Cảnh cáo đã nhận
        </h3>
        {!history.warningCount && (
          <p style={{ color: '#94A3B8', fontSize: '0.85rem' }}>Chưa nhận cảnh cáo.</p>
        )}
        {history.warningCount > history.warnings.length && (
          <p style={{ color: '#B45309', fontSize: '0.82rem', marginBottom: '8px' }}>
            Có {history.warningCount - history.warnings.length} cảnh cáo chưa có chi tiết trong dữ liệu hiện có.
          </p>
        )}
        {history.warnings.map((warning, index) => (
          <article className="admin-history-record" key={warning.id || index} style={{ marginBottom: '8px', background: warning.revoked ? '#F8FAFC' : '#FFFDF5', border: `1px solid ${warning.revoked ? '#E2E8F0' : '#FEF08A'}`, borderRadius: '8px', padding: '10px 12px', fontSize: '0.85rem' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '6px' }}>
              <Badge tone={warning.revoked ? 'neutral' : 'warning'}>
                {warning.revoked ? 'Đã thu hồi' : 'Cảnh cáo'}
              </Badge>
              <small style={{ color: '#94A3B8' }}>{date(warning.warnedAt)} · {warning.warnedBy || 'Chưa có người xử lý'}</small>
            </div>
            <p style={{ margin: '0 0 4px 0', color: '#334155', fontWeight: 500 }}>
              {warning.reason || 'Chưa có lý do cảnh cáo.'}
            </p>
            <p style={{ margin: 0, color: '#64748B', fontSize: '0.8rem' }}>
              Sự cố liên quan: {warning.issueId || 'Chưa có mã sự cố'}
            </p>
          </article>
        ))}
      </section>
    </div>
  );
}
