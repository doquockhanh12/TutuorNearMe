import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Search, Check, X, Edit2, BookOpen, GitBranch, RefreshCw, Plus, ExternalLink } from 'lucide-react';
import Badge from '../../components/Badge.jsx';
import Button from '../../components/Button.jsx';
import TNMIcon from '../../design-system/TNMIcon.jsx';
import AdminShell from './AdminShell.jsx';
import AdminSlideOver from './AdminSlideOver.jsx';
import AdminEducationContent from './AdminEducationContent.jsx';
import useDemoDomain from '../domain/DemoDomainContext.jsx';
import useDemoAuth from '../auth/DemoAuthContext.jsx';
import { formatRecordCount } from './AdminTutorsPage.jsx';
import { apiClient } from '../../api/client.js';
import { isApiMode } from '../../api/mode.js';
import {
  SCHOOL_LEVEL_OPTIONS,
  SCHOOL_STATUS_OPTIONS,
  SCHOOL_TYPE_OPTIONS,
  adminCatalogErrorMessage,
  archiveAdminSchool,
  createAdminSchool,
  hasMixedSchoolLevelCategories,
  isValidAdminReason,
  isValidHttpsUrl,
  isValidSchoolRevision,
  listAdminSchools,
  normalizeSchoolLevels,
  safeHttpsHostname,
  schoolLevelLabel,
  schoolStatusLabel,
  schoolTypeLabel,
  updateAdminSchool,
} from '../../api/adminCatalog.js';
import {
  SCHOOL_CATALOG_NODES,
  SCHOOL_TREE_GROUPS,
  classifySubjectCurriculum,
} from '../../data/schoolCatalog.js';

const SUBJECT_TABS = ['Tất cả', 'Đang áp dụng', 'Tạm dừng'];
const SCHOOL_STATUS_TABS = [
  { id: 'all', label: 'Tất cả cơ sở' },
  { id: 'active', label: 'Đang hoạt động' },
  { id: 'archived', label: 'Đã lưu trữ / Sáp nhập' },
];
const SCHOOL_CATALOG_STORAGE_KEY = 'tnm_admin_school_catalog_v1';
const DEFAULT_LEVELS_BY_GROUP = {
  primary: ['Tiểu học'],
  secondary: ['THCS'],
  high_school: ['THPT'],
  multi_level: ['Tiểu học', 'THCS', 'THPT'],
  university: ['Đại học'],
  college: ['Cao đẳng'],
};

const groupLabelMap = Object.fromEntries(SCHOOL_TREE_GROUPS.map((g) => [g.id, g.label]));

function cloneDefaultSchoolNodes() {
  return SCHOOL_CATALOG_NODES.map((n) => ({
    ...n,
    aliases: Array.isArray(n.aliases) ? [...n.aliases] : [],
    schoolLevels: Array.isArray(n.schoolLevels) ? [...n.schoolLevels] : [],
  }));
}

function normalizeSchoolNode(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const schoolId = raw.schoolId || raw.id;
  if (!schoolId) return null;
  const group = raw.institutionGroup || raw.institution_group || 'high_school';
  return {
    schoolId,
    schoolCode: raw.schoolCode || raw.school_code || schoolId,
    schoolName: raw.schoolName || raw.school_name || raw.name || '',
    schoolLevels: Array.isArray(raw.schoolLevels || raw.school_levels)
      ? [...(raw.schoolLevels || raw.school_levels)]
      : [...(DEFAULT_LEVELS_BY_GROUP[group] || [])],
    schoolType: raw.schoolType || raw.school_type || 'Công lập',
    institutionGroup: group,
    administrativeArea: raw.administrativeArea || raw.administrative_area || '',
    status: raw.status === 'archived' ? 'archived' : 'active',
    aliases: Array.isArray(raw.aliases) ? [...raw.aliases] : [],
    successorId: raw.successorId ?? raw.successor_id ?? null,
  };
}

function loadInitialSchoolNodes() {
  if (typeof localStorage !== 'undefined') {
    try {
      const raw = localStorage.getItem(SCHOOL_CATALOG_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) {
          return parsed.map(normalizeSchoolNode).filter(Boolean);
        }
      }
    } catch {
      /* ignore corrupted storage */
    }
  }
  return cloneDefaultSchoolNodes();
}

function persistDemoSchoolNodes(nextNodes) {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(SCHOOL_CATALOG_STORAGE_KEY, JSON.stringify(nextNodes));
  } catch {
    /* ignore storage quota */
  }
}

function wouldCreateMergeCycle(nodesById, sourceId, targetId) {
  if (!sourceId || !targetId || sourceId === targetId) return true;
  const visited = new Set([sourceId]);
  let cursor = targetId;
  while (cursor) {
    if (visited.has(cursor)) return true;
    visited.add(cursor);
    cursor = nodesById[cursor]?.successorId || null;
  }
  return false;
}

function curriculumBadge(curriculumType) {
  const isSkill = curriculumType === 'arts_sports_skills';
  return (
    <Badge tone={isSkill ? 'info' : 'neutral'}>
      {isSkill ? 'Năng khiếu / Kỹ năng' : 'Phổ thông'}
    </Badge>
  );
}

function SchoolCatalogTab() {
  const [nodes, setNodes] = useState(() => loadInitialSchoolNodes());
  const [groupFilter, setGroupFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedSchoolId, setSelectedSchoolId] = useState(null);
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingSchoolId, setEditingSchoolId] = useState(null);
  const [schoolForm, setSchoolForm] = useState({
    schoolName: '',
    schoolCode: '',
    institutionGroup: 'high_school',
    schoolType: 'Công lập',
    schoolLevelsText: 'THPT',
    administrativeArea: '',
    aliasesText: '',
  });
  const [editorError, setEditorError] = useState('');
  const [mergeSourceId, setMergeSourceId] = useState(null);
  const [mergeTargetId, setMergeTargetId] = useState('');
  const [mergeError, setMergeError] = useState('');
  const [feedback, setFeedback] = useState(null);

  const schoolById = useMemo(
    () => Object.fromEntries(nodes.map((n) => [n.schoolId, n])),
    [nodes]
  );

  const selectedSchool = selectedSchoolId ? schoolById[selectedSchoolId] || null : null;
  const mergeSource = mergeSourceId ? schoolById[mergeSourceId] || null : null;

  const updateNodes = (updater) => {
    setNodes((prev) => {
      const next = typeof updater === 'function' ? updater(prev) : updater;
      persistDemoSchoolNodes(next);
      return next;
    });
  };

  const showBanner = (type, message) => {
    setFeedback({ type, message });
    setTimeout(() => setFeedback(null), 4500);
  };

  const filteredSchools = useMemo(() => {
    const q = searchQuery.trim().toLocaleLowerCase('vi-VN');
    return nodes.filter((node) => {
      if (groupFilter !== 'all' && node.institutionGroup !== groupFilter) return false;
      if (statusFilter !== 'all' && node.status !== statusFilter) return false;
      if (!q) return true;
      const haystack = [
        node.schoolName,
        node.schoolCode,
        node.schoolId,
        node.administrativeArea,
        node.schoolType,
        ...(node.aliases || []),
      ]
        .filter(Boolean)
        .join(' ')
        .toLocaleLowerCase('vi-VN');
      return haystack.includes(q);
    });
  }, [nodes, groupFilter, statusFilter, searchQuery]);

  const activeMergeCandidates = useMemo(() => {
    if (!mergeSource) return [];
    return nodes.filter(
      (n) =>
        n.status === 'active' &&
        n.schoolId !== mergeSource.schoolId &&
        !wouldCreateMergeCycle(schoolById, mergeSource.schoolId, n.schoolId)
    );
  }, [nodes, mergeSource, schoolById]);

  const openCreateDrawer = () => {
    setEditingSchoolId(null);
    setSchoolForm({
      schoolName: '',
      schoolCode: '',
      institutionGroup: 'high_school',
      schoolType: 'Công lập',
      schoolLevelsText: DEFAULT_LEVELS_BY_GROUP.high_school.join(', '),
      administrativeArea: '',
      aliasesText: '',
    });
    setEditorError('');
    setEditorOpen(true);
  };

  const openEditDrawer = (node) => {
    setEditingSchoolId(node.schoolId);
    setSchoolForm({
      schoolName: node.schoolName || '',
      schoolCode: node.schoolCode || '',
      institutionGroup: node.institutionGroup || 'high_school',
      schoolType: node.schoolType || 'Công lập',
      schoolLevelsText: (node.schoolLevels || []).join(', '),
      administrativeArea: node.administrativeArea || '',
      aliasesText: (node.aliases || []).join(', '),
    });
    setEditorError('');
    setEditorOpen(true);
  };

  const openMergeDrawer = (node) => {
    setMergeSourceId(node.schoolId);
    setMergeTargetId('');
    setMergeError('');
  };

  const handleSaveSchool = (e) => {
    e.preventDefault();
    const schoolName = schoolForm.schoolName.trim();
    const schoolCode = schoolForm.schoolCode.trim();
    const administrativeArea = schoolForm.administrativeArea.trim();
    const schoolType = schoolForm.schoolType.trim() || 'Công lập';
    const institutionGroup = schoolForm.institutionGroup;
    const schoolLevels = schoolForm.schoolLevelsText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const aliases = schoolForm.aliasesText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    if (!schoolName || !schoolCode || !administrativeArea) {
      setEditorError('Vui lòng nhập đầy đủ Tên trường, Mã chuẩn và Địa bàn hành chính.');
      return;
    }

    const codeDuplicate = nodes.some(
      (n) =>
        n.schoolId !== editingSchoolId &&
        String(n.schoolCode || '').trim().toLocaleLowerCase('vi-VN') === schoolCode.toLocaleLowerCase('vi-VN')
    );
    if (codeDuplicate) {
      setEditorError(`Mã chuẩn "${schoolCode}" đã tồn tại trong danh mục.`);
      return;
    }

    const payload = {
      schoolName,
      schoolCode,
      institutionGroup,
      schoolType,
      schoolLevels: schoolLevels.length ? schoolLevels : [...(DEFAULT_LEVELS_BY_GROUP[institutionGroup] || [])],
      administrativeArea,
      aliases,
    };

    if (editingSchoolId) {
      updateNodes((prev) =>
        prev.map((n) => (n.schoolId === editingSchoolId ? { ...n, ...payload } : n))
      );
      showBanner('success', `Đã cập nhật cơ sở "${schoolName}".`);
    } else {
      const slug = schoolCode.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || Date.now().toString(36);
      const newNode = {
        ...payload,
        schoolId: `sch-${institutionGroup}-${slug}-${Date.now().toString(36).slice(-4)}`,
        status: 'active',
        successorId: null,
      };
      updateNodes((prev) => [newNode, ...prev]);
      showBanner('success', `Đã thêm cơ sở "${schoolName}" vào cây danh mục.`);
    }
    setEditorOpen(false);
  };

  const handleToggleArchive = (node) => {
    const nextStatus = node.status === 'active' ? 'archived' : 'active';
    const nextSuccessorId = nextStatus === 'active' ? null : node.successorId;

    updateNodes((prev) =>
      prev.map((n) =>
        n.schoolId === node.schoolId
          ? { ...n, status: nextStatus, successorId: nextSuccessorId }
          : n
      )
    );
    showBanner(
      'info',
      nextStatus === 'archived'
        ? `Đã lưu trữ "${node.schoolName}" (bảo toàn toàn bộ hồ sơ liên kết).`
        : `Đã khôi phục "${node.schoolName}" về trạng thái hoạt động.`
    );
  };

  const handleConfirmMerge = (e) => {
    e.preventDefault();
    if (!mergeSource) return;
    if (!mergeTargetId) {
      setMergeError('Vui lòng chọn cơ sở đích đang hoạt động để kế thừa.');
      return;
    }
    const target = schoolById[mergeTargetId];
    if (!target || target.status !== 'active') {
      setMergeError('Cơ sở đích phải đang hoạt động.');
      return;
    }
    if (wouldCreateMergeCycle(schoolById, mergeSource.schoolId, target.schoolId)) {
      setMergeError('Không thể tự hợp nhất hoặc tạo vòng lặp kế thừa giữa hai cơ sở.');
      return;
    }

    const mergedAliases = Array.from(
      new Set([
        ...(target.aliases || []),
        mergeSource.schoolName,
        ...(mergeSource.aliases || []),
      ].filter((a) => a && a !== target.schoolName))
    );

    updateNodes((prev) =>
      prev.map((n) => {
        if (n.schoolId === mergeSource.schoolId) {
          return { ...n, status: 'archived', successorId: target.schoolId };
        }
        if (n.schoolId === target.schoolId) {
          return { ...n, aliases: mergedAliases };
        }
        return n;
      })
    );
    showBanner('success', `Đã hợp nhất "${mergeSource.schoolName}" vào "${target.schoolName}".`);
    setMergeSourceId(null);
  };

  return (
    <section aria-label="Cây danh mục Trường học">
      {feedback && (
        <div
          className={`admin-feedback-banner ${feedback.type === 'success' ? 'admin-feedback-banner--success' : 'admin-feedback-banner--info'}`}
          role="status"
        >
          <Check size={18} />
          <span>{feedback.message}</span>
        </div>
      )}

      <div className="admin-filter-bar" style={{ flexWrap: 'wrap', gap: 12 }}>
        <div className="admin-tabs" role="tablist" aria-label="Trạng thái cơ sở giáo dục">
          {SCHOOL_STATUS_TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={statusFilter === tab.id}
              className={`admin-tab ${statusFilter === tab.id ? 'is-active' : ''}`}
              onClick={() => setStatusFilter(tab.id)}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <select
          aria-label="Lọc theo cấp học / nhóm trường"
          className="admin-select"
          style={{ width: 'auto', minWidth: 220 }}
          value={groupFilter}
          onChange={(e) => setGroupFilter(e.target.value)}
        >
          <option value="all">Tất cả nhóm trường ({nodes.length})</option>
          {SCHOOL_TREE_GROUPS.map((g) => (
            <option key={g.id} value={g.id}>
              {g.label}
            </option>
          ))}
        </select>

        <label className="admin-filter-bar__search">
          <Search size={16} aria-hidden="true" />
          <input
            type="search"
            placeholder="Tìm tên trường, mã trường, quận/huyện, tên cũ..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />
        </label>

        <Button type="button" variant="primary" size="sm" onClick={openCreateDrawer}>
          + Thêm cơ sở giáo dục
        </Button>
      </div>

      <div className="admin-record-counter">
        {formatRecordCount(filteredSchools.length, nodes.length)}
      </div>

      <div className="admin-table-container admin-table-scroll" tabIndex={0} role="region" aria-label="Bảng cây danh mục trường học">
        <table className="admin-table admin-table--schools admin-table--api" style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '0.875rem', minWidth: 860 }}>
          <thead>
            <tr>
              <th>Tên trường / Cơ sở</th>
              <th>Nhóm trường</th>
              <th>Khu vực</th>
              <th>Tên gọi khác &amp; Kế thừa</th>
              <th>Trạng thái</th>
              <th>Thao tác</th>
            </tr>
          </thead>
          <tbody>
            {filteredSchools.length === 0 ? (
              <tr>
                <td colSpan={6} className="admin-table__empty">
                  <div className="admin-empty-wrap">
                    <TNMIcon name="empty_search" size={48} />
                    <p className="admin-empty-text">Không tìm thấy cơ sở giáo dục phù hợp.</p>
                  </div>
                </td>
              </tr>
            ) : (
              filteredSchools.map((node) => {
                const successor = node.successorId ? schoolById[node.successorId] : null;
                return (
                  <tr key={node.schoolId}>
                    <td>
                      <strong>{node.schoolName}</strong>
                      <div className="admin-api-muted" style={{ fontSize: '0.78rem' }}>
                        {node.schoolCode} · {node.schoolType}
                      </div>
                    </td>
                    <td>
                      <span className="admin-category-tag">
                        {groupLabelMap[node.institutionGroup] || node.institutionGroup}
                      </span>
                    </td>
                    <td>{node.administrativeArea}</td>
                    <td>
                      <div style={{ display: 'grid', gap: 4 }}>
                        {node.aliases?.length > 0 && (
                          <span style={{ fontSize: '0.82rem' }}>
                            Tên gọi khác: {node.aliases.join(', ')}
                          </span>
                        )}
                        {successor && (
                          <span style={{ fontSize: '0.82rem', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                            <GitBranch size={14} aria-hidden="true" />
                            Kế thừa bởi: <strong>{successor.schoolName}</strong> ({successor.schoolCode})
                          </span>
                        )}
                        {!node.aliases?.length && !successor && (
                          <span className="admin-api-muted" style={{ fontSize: '0.82rem' }}>Không có bí danh</span>
                        )}
                      </div>
                    </td>
                    <td>
                      <Badge tone={node.status === 'active' ? 'success' : 'warning'} dot>
                        {node.status === 'active' ? 'Đang hoạt động' : 'Đã lưu trữ'}
                      </Badge>
                    </td>
                    <td className="admin-table__actions-cell">
                      <div className="admin-row-actions admin-row-actions--text">
                        <Button
                          type="button"
                          size="sm"
                          variant="secondary"
                          onClick={() => setSelectedSchoolId(node.schoolId)}
                        >
                          Xem
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="secondary"
                          onClick={() => openEditDrawer(node)}
                        >
                          Sửa
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="secondary"
                          onClick={() => handleToggleArchive(node)}
                        >
                          {node.status === 'active' ? 'Lưu trữ' : 'Khôi phục'}
                        </Button>
                        {node.status === 'active' && (
                          <Button
                            type="button"
                            size="sm"
                            variant="secondary"
                            onClick={() => openMergeDrawer(node)}
                          >
                            Hợp nhất / Kế thừa
                          </Button>
                        )}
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
        open={Boolean(selectedSchool)}
        onClose={() => setSelectedSchoolId(null)}
        title={selectedSchool?.schoolName || 'Chi tiết cơ sở giáo dục'}
        subtitle={selectedSchool?.schoolCode}
        badge={
          selectedSchool && (
            <Badge tone={selectedSchool.status === 'active' ? 'success' : 'warning'} dot>
              {selectedSchool.status === 'active' ? 'Đang hoạt động' : 'Đã lưu trữ'}
            </Badge>
          )
        }
        footer={
          selectedSchool && (
            <div className="admin-drawer-actions">
              <Button
                type="button"
                size="sm"
                variant="secondary"
                onClick={() => {
                  const target = selectedSchool;
                  setSelectedSchoolId(null);
                  openEditDrawer(target);
                }}
              >
                Sửa
              </Button>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                onClick={() => handleToggleArchive(selectedSchool)}
              >
                {selectedSchool.status === 'active' ? 'Lưu trữ' : 'Khôi phục'}
              </Button>
              {selectedSchool.status === 'active' && (
                <Button
                  type="button"
                  size="sm"
                  variant="primary"
                  onClick={() => {
                    const target = selectedSchool;
                    setSelectedSchoolId(null);
                    openMergeDrawer(target);
                  }}
                >
                  Hợp nhất / Kế thừa
                </Button>
              )}
            </div>
          )
        }
      >
        {selectedSchool && (
          <div className="admin-drawer-detail">
            <div className="admin-detail-group">
              <h3 className="admin-detail-group__title">Thông tin chuẩn hóa</h3>
              <dl className="admin-detail-grid">
                <div>
                  <dt>Mã chuẩn</dt>
                  <dd>{selectedSchool.schoolCode}</dd>
                </div>
                <div>
                  <dt>Nhóm cây danh mục</dt>
                  <dd>{groupLabelMap[selectedSchool.institutionGroup] || selectedSchool.institutionGroup}</dd>
                </div>
                <div>
                  <dt>Loại hình</dt>
                  <dd>{selectedSchool.schoolType}</dd>
                </div>
                <div>
                  <dt>Cấp học</dt>
                  <dd>{(selectedSchool.schoolLevels || []).join(', ') || 'Chưa rõ'}</dd>
                </div>
                <div>
                  <dt>Địa bàn hành chính</dt>
                  <dd>{selectedSchool.administrativeArea}</dd>
                </div>
                <div>
                  <dt>Bí danh / Tên cũ</dt>
                  <dd>{selectedSchool.aliases?.length ? selectedSchool.aliases.join(', ') : 'Không có'}</dd>
                </div>
              </dl>
            </div>
            {selectedSchool.successorId && (
              <div className="admin-detail-group admin-detail-group--warning">
                <h3 className="admin-detail-group__title">Liên kết kế thừa / sáp nhập</h3>
                <p className="admin-detail-text">
                  Hồ sơ cũ này tự động đối chiếu về:{' '}
                  <strong>{schoolById[selectedSchool.successorId]?.schoolName || selectedSchool.successorId}</strong>{' '}
                  ({schoolById[selectedSchool.successorId]?.schoolCode || selectedSchool.successorId}).
                </p>
              </div>
            )}
          </div>
        )}
      </AdminSlideOver>

      <AdminSlideOver
        open={editorOpen}
        onClose={() => setEditorOpen(false)}
        title={editingSchoolId ? 'Chỉnh sửa cơ sở giáo dục' : 'Thêm cơ sở giáo dục mới'}
      >
        <form onSubmit={handleSaveSchool} style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          {editorError && (
            <div className="admin-callout admin-callout--danger" role="alert">
              {editorError}
            </div>
          )}

          <div>
            <label htmlFor="school-name-input" style={{ display: 'block', fontWeight: 600, fontSize: '0.875rem', marginBottom: 4 }}>
              Tên trường / Cơ sở giáo dục *
            </label>
            <input
              id="school-name-input"
              className="admin-input"
              style={{ width: '100%' }}
              value={schoolForm.schoolName}
              onChange={(e) => setSchoolForm((f) => ({ ...f, schoolName: e.target.value }))}
              placeholder="Ví dụ: Trường THPT Thực Hành Sài Gòn"
              required
            />
          </div>

          <div>
            <label htmlFor="school-code-input" style={{ display: 'block', fontWeight: 600, fontSize: '0.875rem', marginBottom: 4 }}>
              Mã chuẩn *
            </label>
            <input
              id="school-code-input"
              className="admin-input"
              style={{ width: '100%' }}
              value={schoolForm.schoolCode}
              onChange={(e) => setSchoolForm((f) => ({ ...f, schoolCode: e.target.value }))}
              placeholder="Ví dụ: HCM-THPT-009"
              required
            />
          </div>

          <div>
            <label htmlFor="school-group-select" style={{ display: 'block', fontWeight: 600, fontSize: '0.875rem', marginBottom: 4 }}>
              Nhóm trường
            </label>
            <select
              id="school-group-select"
              className="admin-select"
              value={schoolForm.institutionGroup}
              onChange={(e) => {
                const nextGroup = e.target.value;
                setSchoolForm((f) => ({
                  ...f,
                  institutionGroup: nextGroup,
                  schoolLevelsText: (DEFAULT_LEVELS_BY_GROUP[nextGroup] || []).join(', '),
                }));
              }}
            >
              {SCHOOL_TREE_GROUPS.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="school-type-select" style={{ display: 'block', fontWeight: 600, fontSize: '0.875rem', marginBottom: 4 }}>
              Loại hình
            </label>
            <select
              id="school-type-select"
              className="admin-select"
              value={schoolForm.schoolType}
              onChange={(e) => setSchoolForm((f) => ({ ...f, schoolType: e.target.value }))}
            >
              <option value="Công lập">Công lập</option>
              <option value="Tư thục">Tư thục</option>
              <option value="Quốc tế">Quốc tế</option>
              <option value="Dân lập">Dân lập</option>
            </select>
          </div>

          <div>
            <label htmlFor="school-levels-input" style={{ display: 'block', fontWeight: 600, fontSize: '0.875rem', marginBottom: 4 }}>
              Cấp học (phân cách bằng dấu phẩy)
            </label>
            <input
              id="school-levels-input"
              className="admin-input"
              style={{ width: '100%' }}
              value={schoolForm.schoolLevelsText}
              onChange={(e) => setSchoolForm((f) => ({ ...f, schoolLevelsText: e.target.value }))}
              placeholder="Ví dụ: THPT"
            />
          </div>

          <div>
            <label htmlFor="school-area-input" style={{ display: 'block', fontWeight: 600, fontSize: '0.875rem', marginBottom: 4 }}>
              Địa bàn *
            </label>
            <input
              id="school-area-input"
              className="admin-input"
              style={{ width: '100%' }}
              value={schoolForm.administrativeArea}
              onChange={(e) => setSchoolForm((f) => ({ ...f, administrativeArea: e.target.value }))}
              placeholder="Ví dụ: Quận 5, TP. Hồ Chí Minh"
              required
            />
          </div>

          <div>
            <label htmlFor="school-aliases-input" style={{ display: 'block', fontWeight: 600, fontSize: '0.875rem', marginBottom: 4 }}>
              Bí danh / Tên cũ (phân cách bằng dấu phẩy)
            </label>
            <input
              id="school-aliases-input"
              className="admin-input"
              style={{ width: '100%' }}
              value={schoolForm.aliasesText}
              onChange={(e) => setSchoolForm((f) => ({ ...f, aliasesText: e.target.value }))}
              placeholder="Ví dụ: THPT Thực Hành ĐHSP"
            />
          </div>

          <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 8 }}>
            <Button type="button" variant="secondary" onClick={() => setEditorOpen(false)}>
              Hủy
            </Button>
            <Button type="submit" variant="primary">
              {editingSchoolId ? 'Lưu thay đổi' : 'Tạo cơ sở giáo dục'}
            </Button>
          </div>
        </form>
      </AdminSlideOver>

      <AdminSlideOver
        open={Boolean(mergeSource)}
        onClose={() => setMergeSourceId(null)}
        title="Hợp nhất / Kế thừa cơ sở giáo dục"
        subtitle={mergeSource?.schoolName}
      >
        {mergeSource && (
          <form onSubmit={handleConfirmMerge} style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
            {mergeError && (
              <div className="admin-callout admin-callout--danger" role="alert">
                {mergeError}
              </div>
            )}
            <p className="admin-detail-text">
              Cơ sở nguồn <strong>{mergeSource.schoolName}</strong> ({mergeSource.schoolCode}) sẽ chuyển sang trạng thái{' '}
              <strong>Đã lưu trữ</strong>, giữ nguyên toàn bộ hồ sơ cũ và tự động chuyển tên + bí danh sang cơ sở đích được chọn.
            </p>
            <div>
              <label htmlFor="school-merge-target" style={{ display: 'block', fontWeight: 600, fontSize: '0.875rem', marginBottom: 4 }}>
                Chọn cơ sở đích đang hoạt động *
              </label>
              <select
                id="school-merge-target"
                className="admin-select"
                value={mergeTargetId}
                onChange={(e) => setMergeTargetId(e.target.value)}
                required
              >
                <option value="">-- Chọn cơ sở kế thừa --</option>
                {activeMergeCandidates.map((cand) => (
                  <option key={cand.schoolId} value={cand.schoolId}>
                    {cand.schoolName} ({cand.schoolCode})
                  </option>
                ))}
              </select>
            </div>
            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 8 }}>
              <Button type="button" variant="secondary" onClick={() => setMergeSourceId(null)}>
                Hủy
              </Button>
              <Button type="submit" variant="primary" disabled={!mergeTargetId}>
                Xác nhận hợp nhất
              </Button>
            </div>
          </form>
        )}
      </AdminSlideOver>
    </section>
  );
}

function normalizeApiSchoolRow(raw) {
  if (!raw || typeof raw !== 'object' || typeof raw.schoolId !== 'string') return null;
  return {
    schoolId: raw.schoolId,
    schoolCode: typeof raw.schoolCode === 'string' && raw.schoolCode.trim() ? raw.schoolCode : null,
    schoolName: typeof raw.schoolName === 'string' ? raw.schoolName : '',
    schoolLevels: Array.isArray(raw.schoolLevels) ? raw.schoolLevels : [],
    schoolType: raw.schoolType === 'PRIVATE' ? 'PRIVATE' : 'PUBLIC',
    administrativeArea: typeof raw.administrativeArea === 'string' ? raw.administrativeArea : '',
    revision: Number.isInteger(raw.revision) ? raw.revision : 0,
    status: raw.status === 'archived' ? 'archived' : 'active',
    sourceRef: typeof raw.sourceRef === 'string' ? raw.sourceRef : '',
    aliases: Array.isArray(raw.aliases) ? raw.aliases.filter((a) => typeof a === 'string' && a.trim()) : [],
    successorId: typeof raw.successorId === 'string' && raw.successorId.trim() ? raw.successorId : null,
    isSelectable: Boolean(raw.isSelectable),
  };
}

function sameStringArray(a, b) {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
  return a.every((item, idx) => item === b[idx]);
}

function AdminSchoolCatalogApiTab({ accountKey = '' }) {
  const [schools, setSchools] = useState([]);
  const [groups, setGroups] = useState([]);
  const [meta, setMeta] = useState({ page: 1, limit: 20, hasMore: false });
  const [knownById, setKnownById] = useState({});

  const [statusFilter, setStatusFilter] = useState('');
  const [groupFilter, setGroupFilter] = useState('');
  const [searchInput, setSearchInput] = useState('');
  const [committedSearch, setCommittedSearch] = useState('');
  const [areaInput, setAreaInput] = useState('');
  const [committedArea, setCommittedArea] = useState('');
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(20);

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [feedback, setFeedback] = useState(null);

  const [selectedSchool, setSelectedSchool] = useState(null);
  const [successorDetail, setSuccessorDetail] = useState(null);
  const [successorLoading, setSuccessorLoading] = useState(false);

  const [editorOpen, setEditorOpen] = useState(false);
  const [editingSchool, setEditingSchool] = useState(null);
  const [editorForm, setEditorForm] = useState({
    schoolName: '',
    schoolCode: '',
    schoolLevels: ['UPPER_SECONDARY'],
    schoolType: 'PUBLIC',
    administrativeArea: '',
    sourceRef: '',
    reason: '',
  });
  const [editorError, setEditorError] = useState('');
  const [editorConflict, setEditorConflict] = useState(false);

  const [archiveTarget, setArchiveTarget] = useState(null);
  const [archiveMode, setArchiveMode] = useState('archive');
  const [archiveSuccessorId, setArchiveSuccessorId] = useState('');
  const [archiveSourceRef, setArchiveSourceRef] = useState('');
  const [archiveReason, setArchiveReason] = useState('');
  const [archiveError, setArchiveError] = useState('');
  const [archiveConflict, setArchiveConflict] = useState(false);

  const [candidateQuery, setCandidateQuery] = useState('');
  const [committedCandidateQuery, setCommittedCandidateQuery] = useState('');
  const [candidates, setCandidates] = useState([]);
  const [candidatesLoading, setCandidatesLoading] = useState(false);
  const [candidatesError, setCandidatesError] = useState('');

  const [busy, setBusy] = useState(false);

  const listSeqRef = useRef(0);
  const listAbortRef = useRef(null);
  const successorSeqRef = useRef(0);
  const successorAbortRef = useRef(null);
  const candidateSeqRef = useRef(0);
  const candidateAbortRef = useRef(null);
  const inFlightRef = useRef(false);
  const pendingOpRef = useRef(null);
  const feedbackTimerRef = useRef(null);

  const showBanner = useCallback((type, message) => {
    if (feedbackTimerRef.current) clearTimeout(feedbackTimerRef.current);
    setFeedback({ type, message });
    feedbackTimerRef.current = setTimeout(() => {
      setFeedback(null);
      feedbackTimerRef.current = null;
    }, 5000);
  }, []);

  const resetForContextChange = useCallback(() => {
    listAbortRef.current?.abort();
    listAbortRef.current = null;
    successorAbortRef.current?.abort();
    successorAbortRef.current = null;
    candidateAbortRef.current?.abort();
    candidateAbortRef.current = null;
    listSeqRef.current += 1;
    successorSeqRef.current += 1;
    candidateSeqRef.current += 1;
    pendingOpRef.current = null;
    inFlightRef.current = false;
    setBusy(false);
    setSchools([]);
    setGroups([]);
    setKnownById({});
    setMeta({ page: 1, limit: 20, hasMore: false });
    setSelectedSchool(null);
    setSuccessorDetail(null);
    setEditorOpen(false);
    setEditingSchool(null);
    setEditorError('');
    setEditorConflict(false);
    setArchiveTarget(null);
    setArchiveError('');
    setArchiveConflict(false);
    setCandidates([]);
    setCandidatesError('');
    setLoadError('');
  }, []);

  const loadSchools = useCallback(async (overridePage = null) => {
    listAbortRef.current?.abort();
    const controller = new AbortController();
    listAbortRef.current = controller;
    const seq = ++listSeqRef.current;
    const targetPage = overridePage ?? page;

    setLoading(true);
    setLoadError('');

    const res = await listAdminSchools(
      {
        page: targetPage,
        limit,
        group: groupFilter || undefined,
        status: statusFilter || undefined,
        administrativeArea: committedArea || undefined,
        q: committedSearch || undefined,
      },
      { signal: controller.signal },
    );

    if (controller.signal.aborted || seq !== listSeqRef.current) return null;

    if (!res.ok) {
      setSchools([]);
      setMeta({ page: targetPage, limit, hasMore: false });
      setLoadError(adminCatalogErrorMessage(res, 'school'));
      setLoading(false);
      return null;
    }

    const rawRows = Array.isArray(res.data?.data) ? res.data.data : [];
    const normalized = rawRows.map(normalizeApiSchoolRow).filter(Boolean);
    const nextMeta = {
      page: Number.isInteger(res.data?.meta?.page) ? res.data.meta.page : targetPage,
      limit: Number.isInteger(res.data?.meta?.limit) ? res.data.meta.limit : limit,
      hasMore: Boolean(res.data?.meta?.hasMore),
    };
    const serverGroups = Array.isArray(res.data?.groups) ? res.data.groups : [];

    setSchools(normalized);
    setMeta(nextMeta);
    if (serverGroups.length > 0) setGroups(serverGroups);
    setKnownById((prev) => {
      const next = { ...prev };
      for (const row of normalized) next[row.schoolId] = row;
      return next;
    });
    setLoading(false);
    return { rows: normalized, meta: nextMeta };
  }, [page, limit, groupFilter, statusFilter, committedArea, committedSearch]);

  useEffect(() => {
    resetForContextChange();
  }, [accountKey, resetForContextChange]);

  useEffect(() => {
    loadSchools();
    return () => {
      listAbortRef.current?.abort();
    };
  }, [accountKey, loadSchools]);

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

  // Resolve successor school name for the opened detail drawer without exposing raw UUIDs.
  useEffect(() => {
    successorAbortRef.current?.abort();
    successorAbortRef.current = null;
    const seq = ++successorSeqRef.current;

    const successorId = selectedSchool?.successorId;
    if (!successorId) {
      setSuccessorDetail(null);
      setSuccessorLoading(false);
      return undefined;
    }

    if (knownById[successorId]) {
      setSuccessorDetail(knownById[successorId]);
      setSuccessorLoading(false);
      return undefined;
    }

    const controller = new AbortController();
    successorAbortRef.current = controller;
    setSuccessorDetail(null);
    setSuccessorLoading(true);

    listAdminSchools({ schoolId: successorId, limit: 1 }, { signal: controller.signal }).then((res) => {
      if (controller.signal.aborted || seq !== successorSeqRef.current) return;
      if (res.ok && Array.isArray(res.data?.data) && res.data.data[0]) {
        const found = normalizeApiSchoolRow(res.data.data[0]);
        if (found) {
          setSuccessorDetail(found);
          setKnownById((prev) => ({ ...prev, [found.schoolId]: found }));
        }
      }
      setSuccessorLoading(false);
    });

    return () => controller.abort();
  }, [selectedSchool?.schoolId, selectedSchool?.successorId, knownById]);

  // Search active successor candidates on the server when merging.
  useEffect(() => {
    candidateAbortRef.current?.abort();
    candidateAbortRef.current = null;
    const seq = ++candidateSeqRef.current;

    if (!archiveTarget || archiveMode !== 'merge') {
      setCandidates([]);
      setCandidatesLoading(false);
      setCandidatesError('');
      return undefined;
    }

    const controller = new AbortController();
    candidateAbortRef.current = controller;
    setCandidatesLoading(true);
    setCandidatesError('');

    listAdminSchools(
      {
        status: 'active',
        limit: 20,
        page: 1,
        q: committedCandidateQuery || undefined,
      },
      { signal: controller.signal },
    ).then((res) => {
      if (controller.signal.aborted || seq !== candidateSeqRef.current) return;
      if (!res.ok) {
        setCandidates([]);
        setCandidatesError(adminCatalogErrorMessage(res, 'school'));
        setCandidatesLoading(false);
        return;
      }
      const raw = Array.isArray(res.data?.data) ? res.data.data : [];
      const activeList = raw
        .map(normalizeApiSchoolRow)
        .filter((item) => item && item.status === 'active' && item.schoolId !== archiveTarget.schoolId);
      setCandidates(activeList);
      setKnownById((prev) => {
        const next = { ...prev };
        for (const item of activeList) next[item.schoolId] = item;
        return next;
      });
      setCandidatesLoading(false);
    });

    return () => controller.abort();
  }, [archiveTarget?.schoolId, archiveMode, committedCandidateQuery]);

  const groupOptions = useMemo(() => {
    if (groups.length > 0) {
      return groups.map((group) => ({ id: group.id, label: group.name }));
    }
    return SCHOOL_LEVEL_OPTIONS.map((item) => ({ id: item.id, label: item.label }));
  }, [groups]);

  const hasActiveFilters = Boolean(statusFilter || groupFilter || committedSearch || committedArea);

  const handleApplySearch = (e) => {
    e.preventDefault();
    setCommittedSearch(searchInput.trim());
    setCommittedArea(areaInput.trim());
    setPage(1);
  };

  const handleResetFilters = () => {
    setStatusFilter('');
    setGroupFilter('');
    setSearchInput('');
    setCommittedSearch('');
    setAreaInput('');
    setCommittedArea('');
    setPage(1);
  };

  const openCreateDrawer = () => {
    pendingOpRef.current = null;
    setEditingSchool(null);
    setEditorForm({
      schoolName: '',
      schoolCode: '',
      schoolLevels: ['UPPER_SECONDARY'],
      schoolType: 'PUBLIC',
      administrativeArea: '',
      sourceRef: '',
      reason: '',
    });
    setEditorError('');
    setEditorConflict(false);
    setEditorOpen(true);
  };

  const openEditDrawer = (school) => {
    pendingOpRef.current = null;
    setEditingSchool(school);
    setEditorForm({
      schoolName: school.schoolName || '',
      schoolCode: school.schoolCode || '',
      schoolLevels: normalizeSchoolLevels(school.schoolLevels),
      schoolType: school.schoolType === 'PRIVATE' ? 'PRIVATE' : 'PUBLIC',
      administrativeArea: school.administrativeArea || '',
      sourceRef: school.sourceRef || '',
      reason: '',
    });
    setEditorError('');
    setEditorConflict(false);
    setEditorOpen(true);
  };

  const closeEditorDrawer = () => {
    if (busy) return;
    pendingOpRef.current = null;
    setEditorOpen(false);
    setEditingSchool(null);
    setEditorError('');
    setEditorConflict(false);
  };

  const openArchiveDrawer = (school, mode = 'archive') => {
    pendingOpRef.current = null;
    setArchiveTarget(school);
    setArchiveMode(mode);
    setArchiveSuccessorId('');
    setArchiveSourceRef('');
    setArchiveReason('');
    setArchiveError('');
    setArchiveConflict(false);
    setCandidateQuery('');
    setCommittedCandidateQuery('');
  };

  const closeArchiveDrawer = () => {
    if (busy) return;
    pendingOpRef.current = null;
    setArchiveTarget(null);
    setArchiveError('');
    setArchiveConflict(false);
  };

  const toggleEditorLevel = (levelId) => {
    setEditorForm((prev) => {
      const exists = prev.schoolLevels.includes(levelId);
      if (exists) {
        return { ...prev, schoolLevels: prev.schoolLevels.filter((id) => id !== levelId) };
      }
      if (prev.schoolLevels.length >= 3) return prev;
      return { ...prev, schoolLevels: [...prev.schoolLevels, levelId] };
    });
    if (editorError) setEditorError('');
  };

  const refreshSingleSchoolAfterConflict = async (schoolId, targetKind) => {
    const seq = listSeqRef.current;
    const res = await listAdminSchools({ schoolId, limit: 1 });
    if (seq !== listSeqRef.current) return;
    await loadSchools();
    pendingOpRef.current = null;
    if (res.ok && Array.isArray(res.data?.data) && res.data.data[0]) {
      const fresh = normalizeApiSchoolRow(res.data.data[0]);
      if (!fresh) return;
      if (targetKind === 'editor') {
        setEditingSchool(fresh);
        setEditorForm((prev) => ({
          schoolName: fresh.schoolName,
          schoolCode: fresh.schoolCode || '',
          schoolLevels: normalizeSchoolLevels(fresh.schoolLevels),
          schoolType: fresh.schoolType,
          administrativeArea: fresh.administrativeArea,
          sourceRef: fresh.sourceRef,
          reason: prev.reason,
        }));
        setEditorConflict(false);
        setEditorError('');
      } else if (targetKind === 'archive') {
        if (fresh.status !== 'active') {
          setArchiveTarget(null);
          showBanner('info', `Cơ sở "${fresh.schoolName}" đã ở trạng thái lưu trữ trên máy chủ.`);
        } else {
          setArchiveTarget(fresh);
          setArchiveConflict(false);
          setArchiveError('');
        }
      }
    }
  };

  const handleSaveSchool = async (e) => {
    e.preventDefault();
    if (inFlightRef.current || busy) return;

    const schoolName = editorForm.schoolName.trim();
    const schoolCode = editorForm.schoolCode.trim();
    const schoolLevels = normalizeSchoolLevels(editorForm.schoolLevels);
    const schoolType = editorForm.schoolType;
    const administrativeArea = editorForm.administrativeArea.trim();
    const sourceRef = editorForm.sourceRef.trim();
    const reason = editorForm.reason.trim();

    if (!schoolName || schoolName.length > 250) {
      setEditorError('Vui lòng nhập tên trường / cơ sở giáo dục (tối đa 250 ký tự).');
      return;
    }
    if (schoolCode.length > 80) {
      setEditorError('Mã trường tối đa 80 ký tự.');
      return;
    }
    if (schoolLevels.length < 1 || schoolLevels.length > 3) {
      setEditorError('Vui lòng chọn từ 1 đến 3 cấp học hoặc loại cơ sở.');
      return;
    }
    if (hasMixedSchoolLevelCategories(schoolLevels)) {
      setEditorError('Cơ sở đại học / cao đẳng phải tách riêng, không ghép chung cấp học phổ thông.');
      return;
    }
    if (!administrativeArea || administrativeArea.length > 160) {
      setEditorError('Vui lòng nhập địa bàn hành chính (tối đa 160 ký tự).');
      return;
    }
    if (!isValidHttpsUrl(sourceRef, { disallowAuth: true })) {
      setEditorError('Liên kết nguồn chính thức phải bắt đầu bằng https:// và hợp lệ.');
      return;
    }
    if (!isValidAdminReason(reason)) {
      setEditorError('Lý do thực hiện cần có từ 10 đến 500 ký tự.');
      return;
    }

    const isEdit = Boolean(editingSchool);
    let payloadWithoutOp;
    if (isEdit) {
      if (!isValidSchoolRevision(editingSchool.revision)) {
        setEditorError('Phiên bản bản ghi không hợp lệ. Vui lòng tải lại danh sách.');
        return;
      }
      const patch = {};
      if (schoolName !== editingSchool.schoolName) patch.schoolName = schoolName;
      const nextCode = schoolCode || null;
      if (nextCode !== (editingSchool.schoolCode || null)) patch.schoolCode = nextCode;
      if (!sameStringArray(schoolLevels, normalizeSchoolLevels(editingSchool.schoolLevels))) {
        patch.schoolLevels = schoolLevels;
      }
      if (schoolType !== editingSchool.schoolType) patch.schoolType = schoolType;
      if (administrativeArea !== editingSchool.administrativeArea) patch.administrativeArea = administrativeArea;
      if (sourceRef !== editingSchool.sourceRef) patch.sourceRef = sourceRef;

      if (Object.keys(patch).length === 0) {
        setEditorError('Chưa có thông tin nào thay đổi so với bản ghi hiện tại.');
        return;
      }

      payloadWithoutOp = {
        expectedRevision: editingSchool.revision,
        reason,
        ...patch,
      };
    } else {
      payloadWithoutOp = {
        reason,
        schoolName,
        schoolLevels,
        schoolType,
        administrativeArea,
        sourceRef,
        ...(schoolCode ? { schoolCode } : {}),
      };
    }

    const opKey = JSON.stringify([isEdit ? 'schools.update' : 'schools.create', editingSchool?.schoolId || 'new', payloadWithoutOp]);
    if (pendingOpRef.current?.key !== opKey) {
      pendingOpRef.current = { key: opKey, id: crypto.randomUUID() };
    }

    const seqAtStart = listSeqRef.current;
    inFlightRef.current = true;
    setBusy(true);
    setEditorError('');
    setEditorConflict(false);

    try {
      const res = isEdit
        ? await updateAdminSchool(editingSchool.schoolId, { ...payloadWithoutOp, operationId: pendingOpRef.current.id })
        : await createAdminSchool({ ...payloadWithoutOp, operationId: pendingOpRef.current.id });

      if (seqAtStart !== listSeqRef.current) return;

      if (res.ok) {
        pendingOpRef.current = null;
        setEditorOpen(false);
        setEditingSchool(null);
        setSelectedSchool(null);
        showBanner(
          'success',
          isEdit
            ? `Đã cập nhật cơ sở "${schoolName}" trên máy chủ.`
            : `Đã bổ sung cơ sở "${schoolName}" vào cây danh mục.`,
        );
        await loadSchools();
      } else {
        if (res.status > 0 && res.status < 500) {
          pendingOpRef.current = null;
        }
        if (res.status === 409 && isEdit) {
          setEditorConflict(true);
        }
        setEditorError(adminCatalogErrorMessage(res, 'school'));
      }
    } finally {
      inFlightRef.current = false;
      setBusy(false);
    }
  };

  const handleConfirmArchiveOrMerge = async (e) => {
    e.preventDefault();
    if (!archiveTarget || inFlightRef.current || busy) return;

    const reason = archiveReason.trim();
    const sourceRef = archiveSourceRef.trim();

    if (!isValidSchoolRevision(archiveTarget.revision)) {
      setArchiveError('Phiên bản bản ghi không hợp lệ. Vui lòng tải lại danh sách.');
      return;
    }
    if (archiveMode === 'merge') {
      if (!archiveSuccessorId) {
        setArchiveError('Vui lòng chọn cơ sở kế thừa đang hoạt động.');
        return;
      }
      if (archiveSuccessorId === archiveTarget.schoolId) {
        setArchiveError('Không thể hợp nhất một cơ sở giáo dục vào chính nó.');
        return;
      }
    }
    if (sourceRef && !isValidHttpsUrl(sourceRef, { disallowAuth: true })) {
      setArchiveError('Liên kết nguồn chính thức phải bắt đầu bằng https:// và hợp lệ.');
      return;
    }
    if (!isValidAdminReason(reason)) {
      setArchiveError('Lý do thực hiện cần có từ 10 đến 500 ký tự.');
      return;
    }

    const payloadWithoutOp = {
      expectedRevision: archiveTarget.revision,
      reason,
      ...(archiveMode === 'merge' ? { successorId: archiveSuccessorId } : {}),
      ...(sourceRef ? { sourceRef } : {}),
    };

    const opKey = JSON.stringify(['schools.archive', archiveTarget.schoolId, payloadWithoutOp]);
    if (pendingOpRef.current?.key !== opKey) {
      pendingOpRef.current = { key: opKey, id: crypto.randomUUID() };
    }

    const seqAtStart = listSeqRef.current;
    inFlightRef.current = true;
    setBusy(true);
    setArchiveError('');
    setArchiveConflict(false);

    try {
      const res = await archiveAdminSchool(archiveTarget.schoolId, {
        ...payloadWithoutOp,
        operationId: pendingOpRef.current.id,
      });

      if (seqAtStart !== listSeqRef.current) return;

      if (res.ok) {
        const sourceName = archiveTarget.schoolName;
        const targetCandidate = archiveMode === 'merge'
          ? (candidates.find((c) => c.schoolId === archiveSuccessorId) || knownById[archiveSuccessorId])
          : null;
        pendingOpRef.current = null;
        setArchiveTarget(null);
        setSelectedSchool(null);
        showBanner(
          'success',
          archiveMode === 'merge'
            ? `Đã hợp nhất "${sourceName}" vào "${targetCandidate?.schoolName || 'cơ sở kế thừa'}".`
            : `Đã lưu trữ "${sourceName}" (ngừng chọn mới, bảo toàn hồ sơ cũ).`,
        );
        const reloaded = await loadSchools();
        if (reloaded && reloaded.rows.length === 0 && page > 1) {
          setPage((prev) => Math.max(1, prev - 1));
        }
      } else {
        if (res.status > 0 && res.status < 500) {
          pendingOpRef.current = null;
        }
        if (res.status === 409) {
          setArchiveConflict(true);
        }
        setArchiveError(adminCatalogErrorMessage(res, 'school'));
      }
    } finally {
      inFlightRef.current = false;
      setBusy(false);
    }
  };

  const editorReasonLen = editorForm.reason.trim().length;
  const archiveReasonLen = archiveReason.trim().length;

  return (
    <section aria-label="Quản trị cây danh mục Trường học">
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
        <div className="admin-tabs" role="tablist" aria-label="Trạng thái cơ sở giáo dục">
          {SCHOOL_STATUS_OPTIONS.map((tab) => (
            <button
              key={tab.id || 'all'}
              type="button"
              role="tab"
              aria-selected={statusFilter === tab.id}
              className={`admin-tab ${statusFilter === tab.id ? 'is-active' : ''}`}
              onClick={() => {
                setStatusFilter(tab.id);
                setPage(1);
              }}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <select
          aria-label="Lọc theo nhóm cấp học / loại cơ sở"
          className="admin-select"
          style={{ width: 'auto', minWidth: 210 }}
          value={groupFilter}
          onChange={(e) => {
            setGroupFilter(e.target.value);
            setPage(1);
          }}
        >
          <option value="">Tất cả nhóm cơ sở (chỉ lọc)</option>
          {groupOptions.map((group) => (
            <option key={group.id} value={group.id}>
              {group.label}
            </option>
          ))}
        </select>

        <Button type="button" variant="primary" size="sm" disabled={busy} onClick={openCreateDrawer}>
          <Plus size={15} aria-hidden="true" /> Thêm cơ sở giáo dục
        </Button>
      </div>

      <form
        className="admin-filter-bar"
        onSubmit={handleApplySearch}
        style={{ flexWrap: 'wrap', gap: 10, marginTop: 8 }}
        aria-label="Tìm kiếm và lọc cây danh mục trường học"
      >
        <label className="admin-filter-bar__search" style={{ flex: '1 1 260px' }}>
          <Search size={16} aria-hidden="true" />
          <input
            type="search"
            aria-label="Tìm tên trường, mã trường hoặc tên gọi khác"
            placeholder="Tìm tên trường, mã trường, tên gọi khác..."
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            maxLength={120}
          />
        </label>

        <input
          type="text"
          className="admin-input"
          aria-label="Lọc chính xác địa bàn hành chính"
          placeholder="Địa bàn hành chính (VD: Quận 5, TP. Hồ Chí Minh)"
          value={areaInput}
          onChange={(e) => setAreaInput(e.target.value)}
          maxLength={160}
          style={{ minWidth: 240 }}
        />

        <Button type="submit" size="sm" variant="secondary" disabled={loading}>
          Tìm kiếm
        </Button>

        {hasActiveFilters && (
          <Button type="button" size="sm" variant="secondary" disabled={loading} onClick={handleResetFilters}>
            Xóa lọc
          </Button>
        )}

        <Button type="button" size="sm" variant="secondary" disabled={loading || busy} onClick={() => loadSchools()}>
          <RefreshCw size={15} aria-hidden="true" /> Tải lại
        </Button>
      </form>

      <div className="admin-record-counter" role="status" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
        <span>
          {loading
            ? 'Đang tải cây danh mục trường học từ máy chủ…'
            : `Trang ${meta.page} · Hiển thị ${schools.length} cơ sở giáo dục${meta.hasMore ? ' (còn trang tiếp theo)' : ''}`}
        </span>
        <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: '0.82rem' }}>
          <span>Số dòng mỗi trang</span>
          <select
            aria-label="Số dòng mỗi trang"
            className="admin-select"
            style={{ width: 'auto', minHeight: 32, padding: '2px 8px' }}
            value={limit}
            onChange={(e) => {
              setLimit(Number(e.target.value));
              setPage(1);
            }}
          >
            <option value={10}>10</option>
            <option value={20}>20</option>
            <option value={50}>50</option>
          </select>
        </label>
      </div>

      <div
        className="admin-table-container admin-table-scroll"
        tabIndex={0}
        role="region"
        aria-label="Bảng cây danh mục trường học từ máy chủ"
      >
        <table
          className="admin-table admin-table--schools admin-table--api"
          style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '0.875rem', minWidth: 920 }}
        >
          <thead>
            <tr>
              <th>Tên trường / Cơ sở</th>
              <th>Cấp học / Loại cơ sở</th>
              <th>Địa bàn hành chính</th>
              <th>Tên gọi khác &amp; Kế thừa</th>
              <th>Trạng thái</th>
              <th>Thao tác</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={6} className="admin-table__empty">
                  <p className="admin-empty-text" role="status">Đang tải dữ liệu từ máy chủ…</p>
                </td>
              </tr>
            ) : schools.length === 0 ? (
              <tr>
                <td colSpan={6} className="admin-table__empty">
                  <div className="admin-empty-wrap">
                    <TNMIcon name="empty_search" size={48} />
                    <p className="admin-empty-text">
                      {hasActiveFilters
                        ? 'Không tìm thấy cơ sở giáo dục phù hợp điều kiện lọc.'
                        : 'Chưa có cơ sở giáo dục nào trong danh mục trên máy chủ.'}
                    </p>
                  </div>
                </td>
              </tr>
            ) : (
              schools.map((node) => {
                const knownSuccessor = node.successorId ? knownById[node.successorId] : null;
                return (
                  <tr key={node.schoolId} data-school-id={node.schoolId} data-revision={node.revision}>
                    <td>
                      <strong>{node.schoolName}</strong>
                      <div className="admin-api-muted" style={{ fontSize: '0.78rem' }}>
                        {node.schoolCode ? `${node.schoolCode} · ` : ''}
                        {schoolTypeLabel(node.schoolType)} · Phiên bản {node.revision}
                      </div>
                    </td>
                    <td>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                        {node.schoolLevels.map((lvl) => (
                          <span key={lvl} className="admin-category-tag">
                            {schoolLevelLabel(lvl, groups)}
                          </span>
                        ))}
                      </div>
                    </td>
                    <td>{node.administrativeArea}</td>
                    <td>
                      <div style={{ display: 'grid', gap: 4 }}>
                        {node.aliases.length > 0 && (
                          <span style={{ fontSize: '0.82rem' }}>
                            Tên gọi khác: {node.aliases.join(', ')}
                          </span>
                        )}
                        {node.successorId && (
                          <span style={{ fontSize: '0.82rem', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                            <GitBranch size={14} aria-hidden="true" />
                            Kế thừa bởi:{' '}
                            <strong>{knownSuccessor ? knownSuccessor.schoolName : 'Cơ sở kế thừa (mở Xem để tra cứu)'}</strong>
                          </span>
                        )}
                        {node.aliases.length === 0 && !node.successorId && (
                          <span className="admin-api-muted" style={{ fontSize: '0.82rem' }}>Không có tên gọi khác</span>
                        )}
                      </div>
                    </td>
                    <td>
                      <Badge tone={node.status === 'active' ? 'success' : 'warning'} dot>
                        {schoolStatusLabel(node.status)}
                      </Badge>
                    </td>
                    <td className="admin-table__actions-cell">
                      <div className="admin-row-actions admin-row-actions--text">
                        <Button
                          type="button"
                          size="sm"
                          variant="secondary"
                          onClick={() => setSelectedSchool(node)}
                        >
                          Xem
                        </Button>
                        {node.status === 'active' && (
                          <>
                            <Button
                              type="button"
                              size="sm"
                              variant="secondary"
                              disabled={busy}
                              onClick={() => openEditDrawer(node)}
                            >
                              Sửa
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              variant="secondary"
                              disabled={busy}
                              onClick={() => openArchiveDrawer(node, 'archive')}
                            >
                              Lưu trữ
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              variant="secondary"
                              disabled={busy}
                              onClick={() => openArchiveDrawer(node, 'merge')}
                            >
                              Hợp nhất / Kế thừa
                            </Button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      <div
        className="admin-section__filter"
        style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '12px 4px', marginTop: 8 }}
        aria-label="Phân trang cây danh mục trường học"
      >
        <Button
          type="button"
          size="sm"
          variant="secondary"
          disabled={page <= 1 || loading}
          onClick={() => setPage((p) => Math.max(1, p - 1))}
        >
          Trang trước
        </Button>
        <span className="admin-api-muted" style={{ fontSize: '0.875rem', fontWeight: 600 }}>
          Trang {meta.page}
        </span>
        <Button
          type="button"
          size="sm"
          variant="secondary"
          disabled={!meta.hasMore || loading}
          onClick={() => setPage((p) => p + 1)}
        >
          Trang sau
        </Button>
      </div>

      <AdminSlideOver
        open={Boolean(selectedSchool)}
        onClose={() => setSelectedSchool(null)}
        title={selectedSchool?.schoolName || 'Chi tiết cơ sở giáo dục'}
        subtitle={selectedSchool?.schoolCode || 'Chưa có mã trường'}
        badge={
          selectedSchool && (
            <Badge tone={selectedSchool.status === 'active' ? 'success' : 'warning'} dot>
              {schoolStatusLabel(selectedSchool.status)}
            </Badge>
          )
        }
        footer={
          selectedSchool && selectedSchool.status === 'active' && (
            <div className="admin-drawer-actions">
              <Button
                type="button"
                size="sm"
                variant="secondary"
                disabled={busy}
                onClick={() => {
                  const target = selectedSchool;
                  setSelectedSchool(null);
                  openEditDrawer(target);
                }}
              >
                Sửa
              </Button>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                disabled={busy}
                onClick={() => {
                  const target = selectedSchool;
                  setSelectedSchool(null);
                  openArchiveDrawer(target, 'archive');
                }}
              >
                Lưu trữ
              </Button>
              <Button
                type="button"
                size="sm"
                variant="primary"
                disabled={busy}
                onClick={() => {
                  const target = selectedSchool;
                  setSelectedSchool(null);
                  openArchiveDrawer(target, 'merge');
                }}
              >
                Hợp nhất / Kế thừa
              </Button>
            </div>
          )
        }
      >
        {selectedSchool && (
          <div className="admin-drawer-detail">
            <div className="admin-detail-group">
              <h3 className="admin-detail-group__title">Thông tin cơ sở giáo dục</h3>
              <dl className="admin-detail-grid">
                <div>
                  <dt>Mã trường</dt>
                  <dd>{selectedSchool.schoolCode || 'Chưa có mã trường'}</dd>
                </div>
                <div>
                  <dt>Loại hình</dt>
                  <dd>{schoolTypeLabel(selectedSchool.schoolType)}</dd>
                </div>
                <div>
                  <dt>Cấp học / Loại cơ sở</dt>
                  <dd>{selectedSchool.schoolLevels.map((lvl) => schoolLevelLabel(lvl, groups)).join(', ') || 'Chưa xác định'}</dd>
                </div>
                <div>
                  <dt>Địa bàn hành chính</dt>
                  <dd>{selectedSchool.administrativeArea}</dd>
                </div>
                <div>
                  <dt>Phiên bản dữ liệu</dt>
                  <dd>Lần {selectedSchool.revision}</dd>
                </div>
                <div>
                  <dt>Trạng thái lựa chọn mới</dt>
                  <dd>{selectedSchool.isSelectable ? 'Được chọn trên biểu mẫu' : 'Ngừng chọn mới (giữ bản lưu cũ)'}</dd>
                </div>
                <div>
                  <dt>Tên gọi khác / Tên cũ</dt>
                  <dd>{selectedSchool.aliases.length > 0 ? selectedSchool.aliases.join(', ') : 'Không có'}</dd>
                </div>
                <div>
                  <dt>Nguồn chính thức</dt>
                  <dd>
                    {safeHttpsHostname(selectedSchool.sourceRef) ? (
                      <a
                        href={selectedSchool.sourceRef}
                        target="_blank"
                        rel="noopener noreferrer"
                        style={{ display: 'inline-flex', alignItems: 'center', gap: 4, color: 'var(--brand-primary, #d83d2e)', fontWeight: 600 }}
                        title={selectedSchool.sourceRef}
                      >
                        <span>{safeHttpsHostname(selectedSchool.sourceRef)}</span>
                        <ExternalLink size={13} aria-hidden="true" />
                      </a>
                    ) : (
                      'Chưa có liên kết hợp lệ'
                    )}
                  </dd>
                </div>
              </dl>
            </div>

            {selectedSchool.successorId && (
              <div className="admin-detail-group admin-detail-group--warning">
                <h3 className="admin-detail-group__title">Liên kết kế thừa / Sáp nhập</h3>
                <p className="admin-detail-text">
                  {successorLoading
                    ? 'Đang tra cứu thông tin cơ sở kế thừa…'
                    : successorDetail
                      ? (
                        <>
                          Cơ sở đã được hợp nhất sang:{' '}
                          <strong>{successorDetail.schoolName}</strong>
                          {successorDetail.schoolCode ? ` (${successorDetail.schoolCode})` : ''}
                          {successorDetail.administrativeArea ? ` — ${successorDetail.administrativeArea}` : ''}.
                        </>
                      )
                      : 'Cơ sở đã được chuyển tiếp sang một cơ sở kế thừa hợp lệ trên hệ thống.'}
                </p>
              </div>
            )}
          </div>
        )}
      </AdminSlideOver>

      <AdminSlideOver
        open={editorOpen}
        onClose={closeEditorDrawer}
        title={editingSchool ? 'Chỉnh sửa cơ sở giáo dục' : 'Thêm cơ sở giáo dục mới'}
        subtitle={editingSchool ? `${editingSchool.schoolName} · Phiên bản ${editingSchool.revision}` : undefined}
      >
        <form onSubmit={handleSaveSchool} style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }} noValidate>
          {editorError && (
            <div className="admin-callout admin-callout--danger" role="alert" style={{ flexDirection: 'column', gap: 8 }}>
              <span>{editorError}</span>
              {editorConflict && editingSchool && (
                <div>
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    disabled={busy || loading}
                    onClick={() => refreshSingleSchoolAfterConflict(editingSchool.schoolId, 'editor')}
                  >
                    <RefreshCw size={14} aria-hidden="true" /> Tải phiên bản mới nhất
                  </Button>
                </div>
              )}
            </div>
          )}

          <div>
            <label htmlFor="api-school-name" style={{ display: 'block', fontWeight: 600, fontSize: '0.875rem', marginBottom: 4 }}>
              Tên trường / Cơ sở giáo dục *
            </label>
            <input
              id="api-school-name"
              type="text"
              className="admin-input"
              style={{ width: '100%' }}
              value={editorForm.schoolName}
              onChange={(e) => {
                setEditorForm((prev) => ({ ...prev, schoolName: e.target.value }));
                if (editorError) setEditorError('');
              }}
              placeholder="Ví dụ: Trường THPT Chuyên Lê Hồng Phong"
              maxLength={250}
              disabled={busy}
              required
            />
          </div>

          <div>
            <label htmlFor="api-school-code" style={{ display: 'block', fontWeight: 600, fontSize: '0.875rem', marginBottom: 4 }}>
              Mã trường chính thức (nếu có)
            </label>
            <input
              id="api-school-code"
              type="text"
              className="admin-input"
              style={{ width: '100%' }}
              value={editorForm.schoolCode}
              onChange={(e) => {
                setEditorForm((prev) => ({ ...prev, schoolCode: e.target.value }));
                if (editorError) setEditorError('');
              }}
              placeholder="Ví dụ: HCM-THPT-001 (để trống nếu chưa có)"
              maxLength={80}
              disabled={busy}
            />
          </div>

          <fieldset style={{ border: '1px solid var(--border-default-color, #e8e4dc)', borderRadius: 12, padding: '10px 12px', margin: 0 }}>
            <legend style={{ fontWeight: 600, fontSize: '0.875rem', padding: '0 6px' }}>
              Cấp học / Loại cơ sở * (chọn 1–3 mục)
            </legend>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 8 }}>
              {SCHOOL_LEVEL_OPTIONS.map((option) => {
                const checked = editorForm.schoolLevels.includes(option.id);
                const disableUnchecked = !checked && editorForm.schoolLevels.length >= 3;
                return (
                  <label
                    key={option.id}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 8,
                      fontSize: '0.85rem',
                      cursor: busy || disableUnchecked ? 'not-allowed' : 'pointer',
                      opacity: disableUnchecked ? 0.6 : 1,
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      disabled={busy || disableUnchecked}
                      onChange={() => toggleEditorLevel(option.id)}
                    />
                    <span>{schoolLevelLabel(option.id, groups)}</span>
                  </label>
                );
              })}
            </div>
            <small className="admin-api-muted" style={{ display: 'block', marginTop: 6 }}>
              Trường liên cấp phổ thông có thể chọn nhiều cấp phổ thông; cơ sở đại học / cao đẳng tách riêng với trường phổ thông.
            </small>
          </fieldset>

          <div>
            <label htmlFor="api-school-type" style={{ display: 'block', fontWeight: 600, fontSize: '0.875rem', marginBottom: 4 }}>
              Loại hình *
            </label>
            <select
              id="api-school-type"
              className="admin-select"
              style={{ width: '100%' }}
              value={editorForm.schoolType}
              onChange={(e) => {
                setEditorForm((prev) => ({ ...prev, schoolType: e.target.value }));
                if (editorError) setEditorError('');
              }}
              disabled={busy}
              required
            >
              {SCHOOL_TYPE_OPTIONS.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="api-school-area" style={{ display: 'block', fontWeight: 600, fontSize: '0.875rem', marginBottom: 4 }}>
              Địa bàn hành chính *
            </label>
            <input
              id="api-school-area"
              type="text"
              className="admin-input"
              style={{ width: '100%' }}
              value={editorForm.administrativeArea}
              onChange={(e) => {
                setEditorForm((prev) => ({ ...prev, administrativeArea: e.target.value }));
                if (editorError) setEditorError('');
              }}
              placeholder="Ví dụ: Quận 5, TP. Hồ Chí Minh"
              maxLength={160}
              disabled={busy}
              required
            />
          </div>

          <div>
            <label htmlFor="api-school-source-ref" style={{ display: 'block', fontWeight: 600, fontSize: '0.875rem', marginBottom: 4 }}>
              Liên kết nguồn chính thức (https://) *
            </label>
            <input
              id="api-school-source-ref"
              type="url"
              className="admin-input"
              style={{ width: '100%' }}
              value={editorForm.sourceRef}
              onChange={(e) => {
                setEditorForm((prev) => ({ ...prev, sourceRef: e.target.value }));
                if (editorError) setEditorError('');
              }}
              placeholder="https://moet.gov.vn/..."
              maxLength={2048}
              disabled={busy}
              required
            />
          </div>

          {editingSchool && editingSchool.aliases.length > 0 && (
            <p className="admin-api-muted" style={{ margin: 0, fontSize: '0.82rem' }}>
              Tên gọi khác hiện có: <strong>{editingSchool.aliases.join(', ')}</strong> (hệ thống tự động lưu tên cũ khi đổi tên hoặc hợp nhất).
            </p>
          )}

          <div>
            <label htmlFor="api-school-reason" style={{ display: 'block', fontWeight: 600, fontSize: '0.875rem', marginBottom: 4 }}>
              {editingSchool ? 'Lý do cập nhật * (10–500 ký tự)' : 'Lý do bổ sung * (10–500 ký tự)'}
            </label>
            <textarea
              id="api-school-reason"
              className="admin-input"
              style={{ width: '100%', minHeight: 88, resize: 'vertical' }}
              value={editorForm.reason}
              onChange={(e) => {
                setEditorForm((prev) => ({ ...prev, reason: e.target.value }));
                if (editorError) setEditorError('');
              }}
              placeholder="Nêu rõ nguồn xác minh hoặc căn cứ thêm / điều chỉnh cơ sở giáo dục..."
              minLength={10}
              maxLength={500}
              disabled={busy}
              required
            />
            <small className="admin-api-muted" style={{ display: 'block', marginTop: 4 }}>
              {editorReasonLen}/500 ký tự (tối thiểu 10 ký tự)
            </small>
          </div>

          <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 8 }}>
            <Button type="button" variant="secondary" disabled={busy} onClick={closeEditorDrawer}>
              Hủy
            </Button>
            <Button type="submit" variant="primary" disabled={busy}>
              {busy ? 'Đang lưu…' : editingSchool ? 'Lưu thay đổi' : 'Tạo cơ sở giáo dục'}
            </Button>
          </div>
        </form>
      </AdminSlideOver>

      <AdminSlideOver
        open={Boolean(archiveTarget)}
        onClose={closeArchiveDrawer}
        title={archiveMode === 'merge' ? 'Hợp nhất / Kế thừa cơ sở giáo dục' : 'Lưu trữ cơ sở giáo dục'}
        subtitle={archiveTarget ? `${archiveTarget.schoolName} · Phiên bản ${archiveTarget.revision}` : undefined}
      >
        {archiveTarget && (
          <form onSubmit={handleConfirmArchiveOrMerge} style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }} noValidate>
            {archiveError && (
              <div className="admin-callout admin-callout--danger" role="alert" style={{ flexDirection: 'column', gap: 8 }}>
                <span>{archiveError}</span>
                {archiveConflict && (
                  <div>
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      disabled={busy || loading}
                      onClick={() => refreshSingleSchoolAfterConflict(archiveTarget.schoolId, 'archive')}
                    >
                      <RefreshCw size={14} aria-hidden="true" /> Tải phiên bản mới nhất
                    </Button>
                  </div>
                )}
              </div>
            )}

            <p className="admin-detail-text" style={{ margin: 0 }}>
              Hệ thống không xóa vật lý bản ghi đã tham chiếu. Cơ sở <strong>{archiveTarget.schoolName}</strong> sẽ ngừng chọn mới nhưng các hồ sơ và hợp đồng cũ vẫn giữ nguyên bản lưu.
            </p>

            <fieldset style={{ border: '1px solid var(--border-default-color, #e8e4dc)', borderRadius: 12, padding: '10px 12px', margin: 0 }}>
              <legend style={{ fontWeight: 600, fontSize: '0.875rem', padding: '0 6px' }}>
                Hình thức xử lý
              </legend>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.86rem', cursor: 'pointer' }}>
                  <input
                    type="radio"
                    name="school-archive-mode"
                    value="archive"
                    checked={archiveMode === 'archive'}
                    disabled={busy}
                    onChange={() => {
                      setArchiveMode('archive');
                      setArchiveError('');
                    }}
                  />
                  <span>Chỉ lưu trữ (ngừng sử dụng, không gộp sang trường khác)</span>
                </label>
                <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.86rem', cursor: 'pointer' }}>
                  <input
                    type="radio"
                    name="school-archive-mode"
                    value="merge"
                    checked={archiveMode === 'merge'}
                    disabled={busy}
                    onChange={() => {
                      setArchiveMode('merge');
                      setArchiveError('');
                    }}
                  />
                  <span>Hợp nhất / chuyển tiếp sang cơ sở kế thừa đang hoạt động</span>
                </label>
              </div>
            </fieldset>

            {archiveMode === 'merge' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <label htmlFor="api-merge-candidate-search" style={{ fontWeight: 600, fontSize: '0.875rem' }}>
                  Tìm cơ sở kế thừa đang hoạt động
                </label>
                <div style={{ display: 'flex', gap: 8 }}>
                  <input
                    id="api-merge-candidate-search"
                    type="search"
                    className="admin-input"
                    style={{ flex: 1 }}
                    value={candidateQuery}
                    onChange={(e) => setCandidateQuery(e.target.value)}
                    placeholder="Nhập tên trường hoặc mã trường để tìm..."
                    maxLength={120}
                    disabled={busy}
                  />
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    disabled={busy || candidatesLoading}
                    onClick={() => setCommittedCandidateQuery(candidateQuery.trim())}
                  >
                    Tìm
                  </Button>
                </div>

                {candidatesError && (
                  <p className="auth-message auth-message--error" role="alert" style={{ margin: 0 }}>
                    {candidatesError}
                  </p>
                )}

                <label htmlFor="api-merge-successor-select" style={{ fontWeight: 600, fontSize: '0.875rem' }}>
                  Chọn cơ sở kế thừa *
                </label>
                <select
                  id="api-merge-successor-select"
                  className="admin-select"
                  style={{ width: '100%' }}
                  value={archiveSuccessorId}
                  onChange={(e) => {
                    setArchiveSuccessorId(e.target.value);
                    if (archiveError) setArchiveError('');
                  }}
                  disabled={busy || candidatesLoading}
                  required
                >
                  <option value="">
                    {candidatesLoading ? 'Đang tìm cơ sở đang hoạt động…' : '-- Chọn cơ sở kế thừa --'}
                  </option>
                  {candidates.map((cand) => (
                    <option key={cand.schoolId} value={cand.schoolId}>
                      {cand.schoolName}
                      {cand.schoolCode ? ` (${cand.schoolCode})` : ''}
                      {cand.administrativeArea ? ` — ${cand.administrativeArea}` : ''}
                    </option>
                  ))}
                </select>
                {!candidatesLoading && !candidatesError && candidates.length === 0 && (
                  <small className="admin-api-muted">
                    Không tìm thấy cơ sở đang hoạt động phù hợp. Hãy thử từ khóa khác.
                  </small>
                )}
              </div>
            )}

            <div>
              <label htmlFor="api-archive-source-ref" style={{ display: 'block', fontWeight: 600, fontSize: '0.875rem', marginBottom: 4 }}>
                Liên kết nguồn chính thức (tùy chọn, https://)
              </label>
              <input
                id="api-archive-source-ref"
                type="url"
                className="admin-input"
                style={{ width: '100%' }}
                value={archiveSourceRef}
                onChange={(e) => {
                  setArchiveSourceRef(e.target.value);
                  if (archiveError) setArchiveError('');
                }}
                placeholder="https://moet.gov.vn/... (để trống nếu giữ nguồn cũ)"
                maxLength={2048}
                disabled={busy}
              />
            </div>

            <div>
              <label htmlFor="api-archive-reason" style={{ display: 'block', fontWeight: 600, fontSize: '0.875rem', marginBottom: 4 }}>
                Lý do ngừng sử dụng / hợp nhất * (10–500 ký tự)
              </label>
              <textarea
                id="api-archive-reason"
                className="admin-input"
                style={{ width: '100%', minHeight: 88, resize: 'vertical' }}
                value={archiveReason}
                onChange={(e) => {
                  setArchiveReason(e.target.value);
                  if (archiveError) setArchiveError('');
                }}
                placeholder="Nêu rõ quyết định sáp nhập, đổi tên hoặc ngừng hoạt động..."
                minLength={10}
                maxLength={500}
                disabled={busy}
                required
              />
              <small className="admin-api-muted" style={{ display: 'block', marginTop: 4 }}>
                {archiveReasonLen}/500 ký tự (tối thiểu 10 ký tự)
              </small>
            </div>

            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 8 }}>
              <Button type="button" variant="secondary" disabled={busy} onClick={closeArchiveDrawer}>
                Hủy
              </Button>
              <Button
                type="submit"
                variant="primary"
                disabled={busy || (archiveMode === 'merge' && !archiveSuccessorId)}
              >
                {busy
                  ? 'Đang xử lý…'
                  : archiveMode === 'merge'
                    ? 'Xác nhận hợp nhất'
                    : 'Xác nhận lưu trữ'}
              </Button>
            </div>
          </form>
        )}
      </AdminSlideOver>
    </section>
  );
}

export default function AdminSubjectsPage() {
  return isApiMode() ? <AdminSubjectsPageApi /> : <AdminSubjectsPageDemo />;
}

function AdminSubjectsPageApi() {
  const { user } = useDemoAuth();
  const accountKey = `${user?.id || ''}:${user?.context || ''}:${user?.role || ''}`;
  const [sectionTab, setSectionTab] = useState('subjects');
  const [searchQuery, setSearchQuery] = useState('');
  const [schemeFilter, setSchemeFilter] = useState('all');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [disciplines, setDisciplines] = useState([]);
  const [educationLevels, setEducationLevels] = useState([]);
  const [skillLevels, setSkillLevels] = useState([]);
  const [reloadVersion, setReloadVersion] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    setLoading(true);
    setError('');
    Promise.all([
      apiClient('/api/catalog/disciplines', { signal: controller.signal }),
      apiClient('/api/catalog/education-levels', { signal: controller.signal }),
      apiClient('/api/catalog/skill-levels', { signal: controller.signal }),
    ]).then(([dRes, eRes, sRes]) => {
      if (!active || controller.signal.aborted) return;
      if (!dRes.ok) {
        setError(adminCatalogErrorMessage(dRes, 'general'));
        setDisciplines([]);
      } else {
        setDisciplines(Array.isArray(dRes.data) ? dRes.data : []);
      }
      setEducationLevels(eRes.ok && Array.isArray(eRes.data) ? eRes.data : []);
      setSkillLevels(sRes.ok && Array.isArray(sRes.data) ? sRes.data : []);
      setLoading(false);
    });
    return () => {
      active = false;
      controller.abort();
    };
  }, [reloadVersion, accountKey]);

  const filteredDisciplines = useMemo(() => {
    const q = searchQuery.trim().toLocaleLowerCase('vi-VN');
    return disciplines.filter((item) => {
      const curriculumType = item.level_scheme === 'skill' ? 'arts_sports_skills' : 'general_curriculum';
      if (schemeFilter !== 'all' && curriculumType !== schemeFilter) return false;
      if (!q) return true;
      return `${item.name || ''}`.toLocaleLowerCase('vi-VN').includes(q);
    });
  }, [disciplines, schemeFilter, searchQuery]);

  return (
    <AdminShell title="Danh mục Giáo dục & Trường học">
      <div className="admin-page-container">
        <div className="admin-page-header">
          <div className="admin-page-head__title-group">
            <div className="admin-header-icon-box">
              <TNMIcon name="graduation_books" size={30} />
            </div>
            <div>
              <span className="eyebrow">CHUẨN HÓA HỌC THUẬT</span>
              <h1 className="admin-page-title">Danh mục Giáo dục &amp; Trường học</h1>
              <p className="admin-page-subtitle">
                Tra cứu danh mục môn học công khai, quản trị phân loại nội dung giáo dục và cây danh mục trường học chuẩn từ máy chủ.
              </p>
            </div>
          </div>
          {sectionTab === 'subjects' && (
            <Button variant="secondary" size="sm" disabled={loading} onClick={() => setReloadVersion((v) => v + 1)}>
              <RefreshCw size={15} aria-hidden="true" /> Tải lại danh mục
            </Button>
          )}
        </div>

        <div className="admin-tabs" role="tablist" aria-label="Phân mục danh mục giáo dục" style={{ marginBottom: 16 }}>
          <button
            type="button"
            role="tab"
            aria-selected={sectionTab === 'subjects'}
            className={`admin-tab ${sectionTab === 'subjects' ? 'is-active' : ''}`}
            onClick={() => setSectionTab('subjects')}
          >
            Danh mục môn học &amp; cấp học
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={sectionTab === 'education-content'}
            className={`admin-tab ${sectionTab === 'education-content' ? 'is-active' : ''}`}
            onClick={() => setSectionTab('education-content')}
          >
            Phân loại nội dung giáo dục
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={sectionTab === 'schools'}
            className={`admin-tab ${sectionTab === 'schools' ? 'is-active' : ''}`}
            onClick={() => setSectionTab('schools')}
          >
            Cây danh mục Trường học
          </button>
        </div>

        {sectionTab === 'subjects' ? (
          <>
            <div className="admin-info-callout" style={{ marginBottom: 16 }}>
              <BookOpen size={20} aria-hidden="true" />
              <div>
                <strong>Dữ liệu danh mục công khai từ máy chủ</strong>
                <p>
                  Thẻ này hiển thị danh mục môn học, bậc học và trình độ kỹ năng đang áp dụng công khai. Để cập nhật phân loại nội dung giáo dục hoặc quản trị cây trường học, hãy chuyển sang các thẻ quản trị tương ứng.
                </p>
              </div>
            </div>

            {error && <p className="auth-message auth-message--error" role="alert">{error}</p>}
            {loading && <p role="status">Đang tải danh mục môn học và cấp học…</p>}

            {!loading && (
              <>
                <div className="admin-filter-bar">
                  <div className="admin-tabs" role="tablist" aria-label="Lọc theo phân loại nội dung">
                    {[
                      { id: 'all', label: 'Tất cả' },
                      { id: 'general_curriculum', label: 'Phổ thông' },
                      { id: 'arts_sports_skills', label: 'Năng khiếu / Kỹ năng' },
                    ].map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        role="tab"
                        aria-selected={schemeFilter === item.id}
                        className={`admin-tab ${schemeFilter === item.id ? 'is-active' : ''}`}
                        onClick={() => setSchemeFilter(item.id)}
                      >
                        {item.label}
                      </button>
                    ))}
                  </div>
                  <label className="admin-filter-bar__search">
                    <Search size={16} aria-hidden="true" />
                    <input
                      type="search"
                      aria-label="Tìm môn học theo tên"
                      placeholder="Tìm môn học theo tên..."
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                    />
                  </label>
                </div>

                <div className="admin-record-counter">
                  {formatRecordCount(filteredDisciplines.length, disciplines.length)}
                </div>

                <div className="admin-table-container admin-table-scroll" tabIndex={0} role="region" aria-label="Bảng môn học từ máy chủ">
                  <table className="admin-table admin-table--subjects" style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '0.875rem', minWidth: 620 }}>
                    <thead>
                      <tr>
                        <th>Môn học / Lĩnh vực</th>
                        <th>Phân loại nội dung</th>
                        <th>Lọc theo độ tuổi</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredDisciplines.length === 0 ? (
                        <tr>
                          <td colSpan={3} className="admin-table__empty">
                            <div className="admin-empty-wrap">
                              <TNMIcon name="empty_search" size={48} />
                              <p className="admin-empty-text">Không có môn học phù hợp.</p>
                            </div>
                          </td>
                        </tr>
                      ) : (
                        filteredDisciplines.map((d) => {
                          const curriculumType = d.level_scheme === 'skill' ? 'arts_sports_skills' : 'general_curriculum';
                          return (
                            <tr key={d.id} data-discipline-id={d.id}>
                              <td><strong>{d.name}</strong></td>
                              <td>{curriculumBadge(curriculumType)}</td>
                              <td>{d.supports_age_filter ? 'Có hỗ trợ' : 'Không áp dụng'}</td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>

                <div className="admin-grid" style={{ marginTop: 20 }}>
                  <section className="admin-card" aria-label="Cấp học phổ thông và đại học">
                    <h2 style={{ marginTop: 0, fontSize: '1rem' }}>Cấp học / Khối lớp ({educationLevels.length})</h2>
                    {educationLevels.length === 0 ? (
                      <p className="admin-empty-text">Chưa có dữ liệu cấp học.</p>
                    ) : (
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                        {educationLevels.map((lvl) => (
                          <Badge key={lvl.id} tone={lvl.is_selectable ? 'info' : 'neutral'}>
                            {lvl.name}
                          </Badge>
                        ))}
                      </div>
                    )}
                  </section>
                  <section className="admin-card" aria-label="Trình độ kỹ năng và năng khiếu">
                    <h2 style={{ marginTop: 0, fontSize: '1rem' }}>Trình độ kỹ năng / năng khiếu ({skillLevels.length})</h2>
                    {skillLevels.length === 0 ? (
                      <p className="admin-empty-text">Chưa có dữ liệu trình độ kỹ năng.</p>
                    ) : (
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                        {skillLevels.map((sk) => (
                          <Badge key={sk.id} tone="success">
                            {sk.name}
                          </Badge>
                        ))}
                      </div>
                    )}
                  </section>
                </div>
              </>
            )}
          </>
        ) : sectionTab === 'education-content' ? (
          <AdminEducationContent accountKey={accountKey} />
        ) : (
          <AdminSchoolCatalogApiTab accountKey={accountKey} />
        )}
      </div>
    </AdminShell>
  );
}

function AdminSubjectsPageDemo() {
  const { subjects = [], addSubject, updateSubject, toggleSubjectStatus } = useDemoDomain();

  const [sectionTab, setSectionTab] = useState('subjects');
  const [activeTab, setActiveTab] = useState('Tất cả');
  const [searchQuery, setSearchQuery] = useState('');
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [editingSubject, setEditingSubject] = useState(null);
  const [formData, setFormData] = useState({
    name: '',
    category: 'Khoa học tự nhiên',
    curriculumType: 'general_curriculum',
    isActive: true,
  });
  const [feedback, setFeedback] = useState(null);
  const [formError, setFormError] = useState('');

  const filteredSubjects = useMemo(() => {
    return subjects.filter((s) => {
      if (activeTab === 'Đang áp dụng' && !s.isActive) return false;
      if (activeTab === 'Tạm dừng' && s.isActive) return false;

      if (!searchQuery.trim()) return true;
      const q = searchQuery.trim().toLowerCase();
      return (
        s.name.toLowerCase().includes(q) ||
        (s.category && s.category.toLowerCase().includes(q))
      );
    });
  }, [subjects, activeTab, searchQuery]);

  const handleOpenCreate = () => {
    setEditingSubject(null);
    setFormData({
      name: '',
      category: 'Khoa học tự nhiên',
      curriculumType: 'general_curriculum',
      isActive: true,
    });
    setFormError('');
    setDrawerOpen(true);
  };

  const handleOpenEdit = (sub) => {
    setEditingSubject(sub);
    setFormData({
      name: sub.name,
      category: sub.category || 'Khác',
      curriculumType: classifySubjectCurriculum(sub.name, [sub]),
      isActive: sub.isActive,
    });
    setFormError('');
    setDrawerOpen(true);
  };

  const handleSave = (e) => {
    e.preventDefault();
    if (!formData.name.trim()) {
      setFormError('Vui lòng nhập tên môn học.');
      return;
    }

    if (editingSubject) {
      updateSubject(editingSubject.id, {
        name: formData.name.trim(),
        category: formData.category.trim(),
        curriculumType: formData.curriculumType,
        isActive: formData.isActive,
      });
      setFeedback({ type: 'success', message: `Đã cập nhật môn "${formData.name.trim()}" thành công!` });
    } else {
      addSubject({
        name: formData.name.trim(),
        category: formData.category.trim(),
        curriculumType: formData.curriculumType,
        isActive: formData.isActive,
      });
      setFeedback({ type: 'success', message: `Đã thêm môn "${formData.name.trim()}" vào hệ thống!` });
    }

    setDrawerOpen(false);
    setTimeout(() => setFeedback(null), 4000);
  };

  const handleToggle = (sub) => {
    toggleSubjectStatus(sub.id);
    const nextStatus = !sub.isActive ? 'áp dụng' : 'tạm dừng';
    setFeedback({
      type: 'info',
      message: `Đã chuyển môn "${sub.name}" sang trạng thái ${nextStatus}.`,
    });
    setTimeout(() => setFeedback(null), 3500);
  };

  return (
    <AdminShell title="Danh mục Giáo dục & Trường học">
      <div className="admin-page-container">
        <div className="admin-page-header">
          <div className="admin-page-head__title-group">
            <div className="admin-header-icon-box">
              <TNMIcon name="graduation_books" size={30} />
            </div>
            <div>
              <span className="eyebrow">CHUẨN HÓA HỌC THUẬT</span>
              <h1 className="admin-page-title">Danh mục Giáo dục &amp; Trường học</h1>
              <p className="admin-page-subtitle">
                Chuẩn hóa danh mục môn học theo nhóm Phổ thông / Năng khiếu và quản lý cây danh mục trường học toàn sàn.
              </p>
            </div>
          </div>
          {sectionTab === 'subjects' && (
            <Button variant="primary" icon={Plus} onClick={handleOpenCreate}>
              Thêm môn học mới
            </Button>
          )}
        </div>

        <div className="admin-tabs" role="tablist" aria-label="Phân mục danh mục giáo dục" style={{ marginBottom: 16 }}>
          <button
            type="button"
            role="tab"
            aria-selected={sectionTab === 'subjects'}
            className={`admin-tab ${sectionTab === 'subjects' ? 'is-active' : ''}`}
            onClick={() => setSectionTab('subjects')}
          >
            Môn học &amp; Phân loại nội dung
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={sectionTab === 'schools'}
            className={`admin-tab ${sectionTab === 'schools' ? 'is-active' : ''}`}
            onClick={() => setSectionTab('schools')}
          >
            Cây danh mục Trường học
          </button>
        </div>

        {feedback && (
          <div
            className={`admin-feedback-banner ${feedback.type === 'success' ? 'admin-feedback-banner--success' : 'admin-feedback-banner--info'}`}
            role="status"
          >
            <Check size={18} />
            <span>{feedback.message}</span>
          </div>
        )}

        {sectionTab === 'subjects' ? (
          <>
            <div className="admin-filter-bar">
              <div className="admin-tabs">
                {SUBJECT_TABS.map((tab) => (
                  <button
                    key={tab}
                    type="button"
                    className={`admin-tab ${activeTab === tab ? 'is-active' : ''}`}
                    onClick={() => setActiveTab(tab)}
                  >
                    {tab}
                  </button>
                ))}
              </div>

              <label className="admin-filter-bar__search">
                <Search size={16} aria-hidden="true" />
                <input
                  type="search"
                  placeholder="Tìm kiếm môn học, phân loại..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                />
              </label>
            </div>

            <div className="admin-record-counter">
              {formatRecordCount(filteredSubjects.length, subjects.length)}
            </div>

            <div className="admin-table-container admin-table-scroll" tabIndex={0} role="region" aria-label="Bảng môn học">
              <table className="admin-table admin-table--subjects" style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '0.875rem', minWidth: 780 }}>
                <thead>
                  <tr>
                    <th>Môn học</th>
                    <th>Phân loại nội dung</th>
                    <th>Nhóm chuyên môn</th>
                    <th>Trạng thái</th>
                    <th>Ngày thêm</th>
                    <th style={{ textAlign: 'right' }}>Thao tác</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredSubjects.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="admin-table__empty">
                        <div className="admin-empty-wrap">
                          <TNMIcon name="empty_search" size={48} />
                          <p className="admin-empty-text">Không tìm thấy môn học nào phù hợp.</p>
                        </div>
                      </td>
                    </tr>
                  ) : (
                    filteredSubjects.map((sub) => {
                      const curriculumType = classifySubjectCurriculum(sub.name, subjects);
                      return (
                        <tr key={sub.id}>
                          <td style={{ fontWeight: 600 }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                              <div className="admin-subject-icon">
                                <BookOpen size={16} aria-hidden="true" />
                              </div>
                              <span>{sub.name}</span>
                            </div>
                          </td>
                          <td>{curriculumBadge(curriculumType)}</td>
                          <td>
                            <span className="admin-category-tag">
                              {sub.category}
                            </span>
                          </td>
                          <td>
                            <Badge tone={sub.isActive ? 'success' : 'neutral'}>
                              {sub.isActive ? 'Đang áp dụng' : 'Tạm dừng'}
                            </Badge>
                          </td>
                          <td style={{ color: 'var(--color-text-muted)' }}>
                            {sub.createdAt ? new Date(sub.createdAt).toLocaleDateString('vi-VN') : 'Mặc định'}
                          </td>
                          <td style={{ textAlign: 'right' }}>
                            <div className="admin-row-actions" style={{ justifyContent: 'flex-end' }}>
                              <button
                                type="button"
                                onClick={() => handleOpenEdit(sub)}
                                title="Chỉnh sửa môn học"
                                aria-label={`Chỉnh sửa môn học ${sub.name}`}
                              >
                                <Edit2 size={15} />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleToggle(sub)}
                                title={sub.isActive ? 'Tạm dừng áp dụng' : 'Kích hoạt áp dụng'}
                                aria-label={sub.isActive ? `Tạm dừng áp dụng môn ${sub.name}` : `Kích hoạt áp dụng môn ${sub.name}`}
                              >
                                {sub.isActive ? <X size={15} /> : <Check size={15} />}
                              </button>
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
              open={drawerOpen}
              onClose={() => setDrawerOpen(false)}
              title={editingSubject ? 'Chỉnh sửa Môn học' : 'Thêm Môn học Mới'}
            >
              <form onSubmit={handleSave} style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
                {formError && (
                  <div className="admin-callout admin-callout--danger" role="alert">
                    {formError}
                  </div>
                )}

                <div>
                  <label htmlFor="admin-subject-name" style={{ display: 'block', fontWeight: 600, fontSize: '0.875rem', marginBottom: '0.35rem' }}>
                    Tên môn học *
                  </label>
                  <input
                    id="admin-subject-name"
                    className="admin-input"
                    type="text"
                    placeholder="Ví dụ: Toán nâng cao, Piano (Năng khiếu)..."
                    value={formData.name}
                    onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                    style={{ width: '100%' }}
                  />
                </div>

                <div>
                  <label htmlFor="admin-subject-curriculum" style={{ display: 'block', fontWeight: 600, fontSize: '0.875rem', marginBottom: '0.35rem' }}>
                    Phân loại nội dung đào tạo
                  </label>
                  <select
                    id="admin-subject-curriculum"
                    className="admin-select"
                    value={formData.curriculumType}
                    onChange={(e) => setFormData({ ...formData, curriculumType: e.target.value })}
                  >
                    <option value="general_curriculum">Phổ thông (áp dụng giới hạn cấp Tiểu học)</option>
                    <option value="arts_sports_skills">Năng khiếu / Kỹ năng (Nghệ thuật, Thể thao, Kỹ năng sống)</option>
                  </select>
                </div>

                <div>
                  <label htmlFor="admin-subject-category" style={{ display: 'block', fontWeight: 600, fontSize: '0.875rem', marginBottom: '0.35rem' }}>
                    Nhóm chuyên môn
                  </label>
                  <select
                    id="admin-subject-category"
                    className="admin-select"
                    value={formData.category}
                    onChange={(e) => setFormData({ ...formData, category: e.target.value })}
                  >
                    <option value="Khoa học tự nhiên">Khoa học tự nhiên (Toán, Lý, Hóa, Sinh)</option>
                    <option value="Khoa học xã hội">Khoa học xã hội (Văn, Sử, Địa)</option>
                    <option value="Ngoại ngữ">Ngoại ngữ (Tiếng Anh, Tiếng Trung, Tiếng Nhật)</option>
                    <option value="Chứng chỉ ngoại ngữ">Chứng chỉ ngoại ngữ (IELTS, TOEIC, SAT)</option>
                    <option value="Công nghệ">Công nghệ (Lập trình, Tin học văn phòng)</option>
                    <option value="Năng khiếu">Năng khiếu (Âm nhạc, Mỹ thuật, Thể thao)</option>
                    <option value="Kỹ năng mềm">Kỹ năng mềm &amp; Nghệ thuật</option>
                    <option value="Khác">Khác</option>
                  </select>
                </div>

                <div>
                  <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontWeight: 600, fontSize: '0.875rem', cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={formData.isActive}
                      onChange={(e) => setFormData({ ...formData, isActive: e.target.checked })}
                    />
                    <span>Kích hoạt áp dụng ngay trên sàn</span>
                  </label>
                  <small className="admin-api-muted" style={{ display: 'block', marginTop: '0.25rem' }}>
                    Nếu bỏ chọn, môn học sẽ tạm ẩn khỏi form đăng ký và tìm kiếm mới của học viên.
                  </small>
                </div>

                <div style={{ marginTop: '1.5rem', display: 'flex', gap: '0.75rem', justifyContent: 'flex-end' }}>
                  <Button type="button" variant="secondary" onClick={() => setDrawerOpen(false)}>
                    Hủy bỏ
                  </Button>
                  <Button type="submit" variant="primary">
                    {editingSubject ? 'Lưu cập nhật' : 'Tạo môn học'}
                  </Button>
                </div>
              </form>
            </AdminSlideOver>
          </>
        ) : (
          <SchoolCatalogTab apiMode={false} />
        )}
      </div>
    </AdminShell>
  );
}
