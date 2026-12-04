import { useEffect, useMemo, useState } from 'react';
import { Search, Check, X, Edit2, BookOpen, GitBranch, RefreshCw, Plus } from 'lucide-react';
import Badge from '../../components/Badge.jsx';
import Button from '../../components/Button.jsx';
import TNMIcon from '../../design-system/TNMIcon.jsx';
import AdminShell from './AdminShell.jsx';
import AdminSlideOver from './AdminSlideOver.jsx';
import useDemoDomain from '../domain/DemoDomainContext.jsx';
import { formatRecordCount } from './AdminTutorsPage.jsx';
import { apiClient } from '../../api/client.js';
import { isApiMode } from '../../api/mode.js';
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

function loadInitialSchoolNodes(apiMode) {
  if (!apiMode && typeof localStorage !== 'undefined') {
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

function SchoolCatalogTab({ apiMode = false }) {
  const [nodes, setNodes] = useState(() => loadInitialSchoolNodes(apiMode));
  const [loadingApi, setLoadingApi] = useState(false);
  const [busy, setBusy] = useState(false);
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
  const [statusNotice, setStatusNotice] = useState('');

  useEffect(() => {
    if (!apiMode) return;
    let active = true;
    setLoadingApi(true);
    apiClient('/api/admin/schools').then((res) => {
      if (!active) return;
      if (res.ok) {
        const list = Array.isArray(res.data?.data)
          ? res.data.data
          : Array.isArray(res.data?.schools)
            ? res.data.schools
            : Array.isArray(res.data)
              ? res.data
              : null;
        if (list) {
          const normalized = list.map(normalizeSchoolNode).filter(Boolean);
          if (normalized.length > 0) setNodes(normalized);
        }
      } else if (![404, 501].includes(res.status)) {
        setStatusNotice(res.error || 'Chưa đồng bộ được danh sách cơ sở giáo dục từ máy chủ; đang hiển thị danh mục chuẩn.');
      }
      setLoadingApi(false);
    });
    return () => { active = false; };
  }, [apiMode]);

  const schoolById = useMemo(
    () => Object.fromEntries(nodes.map((n) => [n.schoolId, n])),
    [nodes]
  );

  const selectedSchool = selectedSchoolId ? schoolById[selectedSchoolId] || null : null;
  const mergeSource = mergeSourceId ? schoolById[mergeSourceId] || null : null;

  const updateNodes = (updater) => {
    setNodes((prev) => {
      const next = typeof updater === 'function' ? updater(prev) : updater;
      if (!apiMode) persistDemoSchoolNodes(next);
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

  const handleSaveSchool = async (e) => {
    e.preventDefault();
    if (busy) return;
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

    if (apiMode) {
      setBusy(true);
      setEditorError('');
      setStatusNotice('');
      const endpoint = editingSchoolId
        ? `/api/admin/schools/${encodeURIComponent(editingSchoolId)}`
        : '/api/admin/schools';
      const res = await apiClient(endpoint, {
        method: editingSchoolId ? 'PATCH' : 'POST',
        body: payload,
      });
      setBusy(false);
      if (res.ok) {
        const returned = normalizeSchoolNode(res.data?.school || res.data?.data || res.data);
        if (editingSchoolId) {
          updateNodes((prev) =>
            prev.map((n) => (n.schoolId === editingSchoolId ? returned || { ...n, ...payload } : n))
          );
          showBanner('success', `Đã cập nhật cơ sở "${schoolName}".`);
        } else {
          const created = returned || {
            ...payload,
            schoolId: `sch-${institutionGroup}-${Date.now().toString(36)}`,
            status: 'active',
            successorId: null,
          };
          updateNodes((prev) => [created, ...prev]);
          showBanner('success', `Đã thêm cơ sở "${schoolName}" vào cây danh mục.`);
        }
        setEditorOpen(false);
      } else if ([403, 404, 501].includes(res.status)) {
        setStatusNotice(
          res.status === 403
            ? 'Tài khoản chưa được cấp quyền cập nhật danh mục trường học trên máy chủ.'
            : 'Endpoint ghi danh mục trường học trên máy chủ hiện chưa kích hoạt.'
        );
        setEditorOpen(false);
      } else {
        setEditorError(res.error || 'Không lưu được thông tin cơ sở giáo dục.');
      }
      return;
    }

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

  const handleToggleArchive = async (node) => {
    if (busy) return;
    const nextStatus = node.status === 'active' ? 'archived' : 'active';
    const nextSuccessorId = nextStatus === 'active' ? null : node.successorId;

    if (apiMode) {
      setBusy(true);
      setStatusNotice('');
      const res = await apiClient(`/api/admin/schools/${encodeURIComponent(node.schoolId)}/archive`, {
        method: 'POST',
        body: { status: nextStatus, archived: nextStatus === 'archived' },
      });
      setBusy(false);
      if (res.ok) {
        const returned = normalizeSchoolNode(res.data?.school || res.data?.data || res.data);
        updateNodes((prev) =>
          prev.map((n) =>
            n.schoolId === node.schoolId
              ? returned || { ...n, status: nextStatus, successorId: nextSuccessorId }
              : n
          )
        );
        showBanner(
          'info',
          nextStatus === 'archived'
            ? `Đã lưu trữ "${node.schoolName}" (bảo toàn toàn bộ hồ sơ liên kết).`
            : `Đã khôi phục "${node.schoolName}" về trạng thái hoạt động.`
        );
      } else if ([403, 404, 501].includes(res.status)) {
        setStatusNotice(
          res.status === 403
            ? 'Tài khoản chưa có quyền lưu trữ / khôi phục cơ sở giáo dục.'
            : 'Endpoint lưu trữ cơ sở giáo dục trên máy chủ chưa kích hoạt.'
        );
      } else {
        setStatusNotice(res.error || 'Không thể cập nhật trạng thái cơ sở giáo dục.');
      }
      return;
    }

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

  const handleConfirmMerge = async (e) => {
    e.preventDefault();
    if (!mergeSource || busy) return;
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

    if (apiMode) {
      setBusy(true);
      setMergeError('');
      setStatusNotice('');
      const res = await apiClient(`/api/admin/schools/${encodeURIComponent(mergeSource.schoolId)}/merge`, {
        method: 'POST',
        body: { targetSchoolId: target.schoolId },
      });
      setBusy(false);
      if (res.ok) {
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
      } else if ([403, 404, 501].includes(res.status)) {
        setStatusNotice(
          res.status === 403
            ? 'Tài khoản chưa có quyền hợp nhất cơ sở giáo dục.'
            : 'Endpoint hợp nhất / kế thừa cơ sở giáo dục trên máy chủ chưa kích hoạt.'
        );
        setMergeSourceId(null);
      } else {
        setMergeError(res.error || 'Không thể hợp nhất cơ sở giáo dục.');
      }
      return;
    }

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

      {statusNotice && (
        <div className="admin-info-callout" role="status" style={{ marginBottom: 16 }}>
          <div>
            <strong>Trạng thái đồng bộ cây trường học</strong>
            <p>{statusNotice}</p>
          </div>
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
        {loadingApi ? 'Đang đồng bộ danh mục trường học…' : formatRecordCount(filteredSchools.length, nodes.length)}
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
                          disabled={busy}
                          onClick={() => handleToggleArchive(node)}
                        >
                          {node.status === 'active' ? 'Lưu trữ' : 'Khôi phục'}
                        </Button>
                        {node.status === 'active' && (
                          <Button
                            type="button"
                            size="sm"
                            variant="secondary"
                            disabled={busy}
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
                disabled={busy}
                onClick={() => handleToggleArchive(selectedSchool)}
              >
                {selectedSchool.status === 'active' ? 'Lưu trữ' : 'Khôi phục'}
              </Button>
              {selectedSchool.status === 'active' && (
                <Button
                  type="button"
                  size="sm"
                  variant="primary"
                  disabled={busy}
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
            <Button type="button" variant="secondary" disabled={busy} onClick={() => setEditorOpen(false)}>
              Hủy
            </Button>
            <Button type="submit" variant="primary" disabled={busy}>
              {busy ? 'Đang lưu…' : editingSchoolId ? 'Lưu thay đổi' : 'Tạo cơ sở giáo dục'}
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
              <Button type="button" variant="secondary" disabled={busy} onClick={() => setMergeSourceId(null)}>
                Hủy
              </Button>
              <Button type="submit" variant="primary" disabled={busy || !mergeTargetId}>
                {busy ? 'Đang xử lý…' : 'Xác nhận hợp nhất'}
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
    let active = true;
    setLoading(true);
    setError('');
    Promise.all([
      apiClient('/api/catalog/disciplines'),
      apiClient('/api/catalog/education-levels'),
      apiClient('/api/catalog/skill-levels'),
    ]).then(([dRes, eRes, sRes]) => {
      if (!active) return;
      if (!dRes.ok) {
        setError(dRes.error || 'Không tải được danh mục môn học từ máy chủ.');
      } else {
        setDisciplines(Array.isArray(dRes.data) ? dRes.data : []);
      }
      if (eRes.ok) setEducationLevels(Array.isArray(eRes.data) ? eRes.data : []);
      if (sRes.ok) setSkillLevels(Array.isArray(sRes.data) ? sRes.data : []);
      setLoading(false);
    });
    return () => {
      active = false;
    };
  }, [reloadVersion]);

  const filteredDisciplines = useMemo(() => {
    const q = searchQuery.trim().toLocaleLowerCase('vi-VN');
    return disciplines.filter((item) => {
      const curriculumType = item.level_scheme === 'skill' ? 'arts_sports_skills' : 'general_curriculum';
      if (schemeFilter !== 'all' && curriculumType !== schemeFilter) return false;
      if (!q) return true;
      return `${item.name || ''} ${item.slug || ''}`.toLocaleLowerCase('vi-VN').includes(q);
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
                Tra cứu danh mục môn học, bậc học, trình độ kỹ năng trực tiếp từ máy chủ và cây danh mục trường học chuẩn.
              </p>
            </div>
          </div>
          {sectionTab === 'subjects' && (
            <Button variant="secondary" size="sm" disabled={loading} onClick={() => setReloadVersion((v) => v + 1)}>
              <RefreshCw size={15} /> Tải lại danh mục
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

        {sectionTab === 'subjects' ? (
          <>
            <div className="admin-info-callout" role="status" style={{ marginBottom: 16 }}>
              <BookOpen size={20} aria-hidden="true" />
              <div>
                <strong>Dữ liệu danh mục trực tiếp từ máy chủ</strong>
                <p>
                  Danh mục đang hiển thị dữ liệu thật từ hệ thống Catalog. Thao tác thêm/sửa danh mục từ giao diện quản trị chưa mở trên backend hiện tại.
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
                      placeholder="Tìm môn học theo tên hoặc mã..."
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                    />
                  </label>
                </div>

                <div className="admin-record-counter">
                  {formatRecordCount(filteredDisciplines.length, disciplines.length)}
                </div>

                <div className="admin-table-container admin-table-scroll" tabIndex={0} role="region" aria-label="Bảng môn học từ máy chủ">
                  <table className="admin-table admin-table--subjects" style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '0.875rem', minWidth: 680 }}>
                    <thead>
                      <tr>
                        <th>Môn học / Lĩnh vực</th>
                        <th>Mã định danh</th>
                        <th>Phân loại nội dung</th>
                        <th>Lọc theo độ tuổi</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredDisciplines.length === 0 ? (
                        <tr>
                          <td colSpan={4} className="admin-table__empty">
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
                            <tr key={d.id}>
                              <td><strong>{d.name}</strong></td>
                              <td><code>{d.slug}</code></td>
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
        ) : (
          <SchoolCatalogTab apiMode />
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
