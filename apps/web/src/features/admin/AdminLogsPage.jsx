import { useState, useMemo } from 'react';
import { Search, ClipboardList, Shield, User, Clock, FileText } from 'lucide-react';
import Badge from '../../components/Badge.jsx';
import TNMIcon from '../../design-system/TNMIcon.jsx';
import AdminShell from './AdminShell.jsx';
import AdminApiWorkspace from './AdminApiWorkspace.jsx';
import { isApiMode } from '../../api/mode.js';
import useDemoDomain from '../domain/DemoDomainContext.jsx';
import { formatRecordCount } from './AdminTutorsPage.jsx';

export default function AdminLogsPage() {
  return isApiMode() ? <AdminApiWorkspace kind="logs" /> : <AdminLogsPageDemo />;
}

function isSystemAuditLog(log) {
  const action = String(log?.action || '').toUpperCase();
  const targetType = String(log?.targetType || '').toLowerCase();
  const role = String(log?.role || '').toLowerCase();
  return (
    action.includes('UPDATE_SETTINGS') ||
    action.includes('UPDATE_SYSTEM_SETTINGS') ||
    targetType === 'system_settings' ||
    role === 'super_admin' ||
    log?.actorId === 'super-admin'
  );
}

export function AdminLogsContent({ scope = 'operational' } = {}) {
  let domain = {};
  try {
    domain = useDemoDomain();
  } catch (err) {
    console.warn('AdminLogsContent: domain context not found', err);
  }
  const { auditLogs = [] } = domain || {};

  const scopedLogs = useMemo(() => {
    const base = scope === 'operational' ? auditLogs.filter((log) => !isSystemAuditLog(log)) : auditLogs;
    return [...base].sort((a, b) => Date.parse(b?.createdAt || 0) - Date.parse(a?.createdAt || 0));
  }, [auditLogs, scope]);

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedAction, setSelectedAction] = useState('ALL');

  const actionTypes = useMemo(() => {
    const set = new Set(scopedLogs.map((log) => log.action).filter(Boolean));
    return ['ALL', ...Array.from(set)];
  }, [scopedLogs]);

  const filteredLogs = useMemo(() => {
    return scopedLogs.filter((log) => {
      if (selectedAction !== 'ALL' && log.action !== selectedAction) return false;

      if (!searchQuery.trim()) return true;
      const q = searchQuery.trim().toLowerCase();
      return (
        (log.actorName && log.actorName.toLowerCase().includes(q)) ||
        (log.action && log.action.toLowerCase().includes(q)) ||
        (log.details && log.details.toLowerCase().includes(q)) ||
        (log.targetType && log.targetType.toLowerCase().includes(q))
      );
    });
  }, [scopedLogs, selectedAction, searchQuery]);

  const isOperational = scope === 'operational';

  return (
    <div className="admin-page-container">
      <div className="admin-page-header">
        <div className="admin-page-head__title-group">
          <div className="admin-header-icon-box">
            <TNMIcon name="checklist" size={30} />
          </div>
          <div>
            <span className="eyebrow">{isOperational ? 'LỊCH SỬ NGHIỆP VỤ' : 'GIÁM SÁT THAO TÁC'}</span>
            <h1 className="admin-page-title">
              {isOperational ? 'Lịch sử xử lý hồ sơ nghiệp vụ' : 'Nhật ký hoạt động hệ thống'}
            </h1>
            <p className="admin-page-subtitle">
              {isOperational
                ? 'Ghi nhận các thao tác đối chiếu giấy tờ, kiểm duyệt lớp học, đánh giá, xử lý sự cố và kháng cáo.'
                : 'Ghi nhận đầy đủ mọi thao tác đối chiếu hồ sơ, xử lý tranh chấp, thay đổi biểu phí và quyết định quản trị.'}
            </p>
          </div>
        </div>
      </div>

      {isOperational && (
        <div className="admin-info-callout" role="status">
          <Shield size={20} aria-hidden="true" />
          <div>
            <strong>Phạm vi nhật ký vận hành</strong>
            <p>
              Hiển thị lịch sử xử lý hồ sơ nghiệp vụ theo từng vụ việc của Admin. Cấu hình hệ thống &amp; nhật ký kiểm toán toàn sàn thuộc phân hệ SuperAdmin.
            </p>
          </div>
        </div>
      )}

      <div className="admin-filter-bar">
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
          <span style={{ fontSize: '0.875rem', fontWeight: 600, color: 'var(--color-text-secondary)' }}>Lọc theo hành động:</span>
          <select
            className="admin-select"
            value={selectedAction}
            onChange={(e) => setSelectedAction(e.target.value)}
            style={{ width: 'auto' }}
          >
            <option value="ALL">Tất cả hành động ({scopedLogs.length})</option>
            {actionTypes.filter((a) => a !== 'ALL').map((act) => (
              <option key={act} value={act}>{act}</option>
            ))}
          </select>
        </div>

        <label className="admin-filter-bar__search">
          <Search size={16} aria-hidden="true" />
          <input
            type="search"
            placeholder="Tìm kiếm tác nhân, chi tiết thao tác..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />
        </label>
      </div>

      <div className="admin-record-counter">
        {formatRecordCount(filteredLogs.length, scopedLogs.length)}
      </div>

      <div className="admin-table-container admin-table-scroll" tabIndex={0} role="region" aria-label="Bảng nhật ký hoạt động">
        <table className="admin-table admin-table--logs" style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '0.875rem', minWidth: 780 }}>
          <thead>
            <tr>
              <th>Thời gian</th>
              <th>Tác nhân</th>
              <th>Hành động</th>
              <th>Đối tượng</th>
              <th>Chi tiết thao tác</th>
            </tr>
          </thead>
          <tbody>
            {filteredLogs.length === 0 ? (
              <tr>
                <td colSpan={5} className="admin-table__empty">
                  <div className="admin-empty-wrap">
                    <TNMIcon name="empty_search" size={48} />
                    <p>Không có nhật ký thao tác nào.</p>
                  </div>
                </td>
              </tr>
            ) : (
              filteredLogs.map((log) => (
                <tr key={log.id}>
                  <td style={{ color: 'var(--color-text-muted)', whiteSpace: 'nowrap' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                      <Clock size={14} aria-hidden="true" />
                      {new Date(log.createdAt).toLocaleString('vi-VN')}
                    </div>
                  </td>
                  <td style={{ fontWeight: 600, whiteSpace: 'nowrap' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                      <User size={14} className="admin-logs-actor-icon" aria-hidden="true" />
                      {log.actorName || 'Hệ thống'}
                    </div>
                  </td>
                  <td style={{ whiteSpace: 'nowrap' }}>
                    <Badge tone={log.action.includes('APPROVE') ? 'success' : log.action.includes('DISPUTE') || log.action.includes('SUSPEND') ? 'danger' : 'info'}>
                      {log.action}
                    </Badge>
                  </td>
                  <td style={{ whiteSpace: 'nowrap' }}>
                    <span className="admin-logs-target">
                      {log.targetType}: {log.targetId || '-'}
                    </span>
                  </td>
                  <td style={{ whiteSpace: 'normal' }}>
                    {log.details}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function AdminLogsPageDemo() {
  return (
    <AdminShell title="Lịch sử hồ sơ nghiệp vụ">
      <AdminLogsContent scope="operational" />
    </AdminShell>
  );
}
