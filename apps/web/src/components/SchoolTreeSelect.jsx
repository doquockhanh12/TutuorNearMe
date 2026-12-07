import { useEffect, useMemo, useState } from 'react';
import { Check, ChevronDown, ChevronRight, Search, X } from 'lucide-react';
import {
  SCHOOL_CATALOG_NODES,
  findSchoolById,
  getSchoolTreeByGroups,
} from '../data/schoolCatalog.js';
import './legal-compliance.css';

/**
 * Cây danh mục trường/cơ sở giáo dục dùng chung (API 4.19.1):
 * - Ô tìm kiếm chỉ lọc nút lá (leaf schools); không tạo mã trường tự do.
 * - Nút nhóm phân loại (Tiểu học, THCS, THPT, Liên cấp, Đại học, Cao đẳng) chỉ đóng/mở nhánh, KHÔNG cho chọn.
 * - Hỗ trợ chọn 1 trường (multiple=false) hoặc nhiều trường (multiple=true cho Giáo viên công tác).
 */
export default function SchoolTreeSelect({
  allowedGroups = null,
  multiple = false,
  value = '',
  values = [],
  onChange,
  placeholder = 'Tìm theo tên trường, mã trường hoặc quận/tỉnh...',
  ariaLabel = 'Cây danh mục trường học toàn quốc',
}) {
  const [query, setQuery] = useState('');
  const groups = useMemo(
    () => getSchoolTreeByGroups(allowedGroups, query, SCHOOL_CATALOG_NODES),
    [allowedGroups, query],
  );

  const [expanded, setExpanded] = useState(() => {
    const initial = {};
    const first = getSchoolTreeByGroups(allowedGroups, '', SCHOOL_CATALOG_NODES)[0];
    if (first) initial[first.id] = true;
    return initial;
  });

  useEffect(() => {
    const first = groups[0];
    if (!first) return;
    setExpanded((prev) => {
      const anyVisibleOpen = groups.some((g) => prev[g.id]);
      return anyVisibleOpen ? prev : { ...prev, [first.id]: true };
    });
  }, [groups]);

  const selectedIds = useMemo(() => {
    if (multiple) return Array.isArray(values) ? values.filter(Boolean) : [];
    return value ? [value] : [];
  }, [multiple, value, values]);

  const selectedNodes = useMemo(
    () => selectedIds.map((id) => findSchoolById(id)).filter(Boolean),
    [selectedIds],
  );

  const toggleGroup = (groupId) => {
    setExpanded((prev) => ({ ...prev, [groupId]: !prev[groupId] }));
  };

  const handleSelectSchool = (schoolId) => {
    if (multiple) {
      const exists = selectedIds.includes(schoolId);
      const next = exists ? selectedIds.filter((id) => id !== schoolId) : [...selectedIds, schoolId];
      onChange?.(next);
      return;
    }
    onChange?.(schoolId === value ? '' : schoolId);
  };

  const handleRemoveChip = (schoolId) => {
    if (multiple) {
      onChange?.(selectedIds.filter((id) => id !== schoolId));
    } else {
      onChange?.('');
    }
  };

  return (
    <div className="lgc-tree" role="region" aria-label={ariaLabel} data-testid="school-tree-select">
      <div className="lgc-tree__header">
        <div className="lgc-tree__search-wrap">
          <Search size={15} className="lgc-tree__search-icon" aria-hidden="true" />
          <input
            type="search"
            className="lgc-tree__search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={placeholder}
            aria-label="Tìm kiếm trong cây danh mục trường học"
          />
        </div>

        {selectedNodes.length > 0 && (
          <div className="lgc-tree__chips" aria-label="Trường đã chọn">
            {selectedNodes.map((node) => (
              <span key={node.schoolId} className="lgc-tree__chip">
                <span data-school-code={node.schoolCode}>
                  {node.schoolName}
                </span>
                <button
                  type="button"
                  className="lgc-tree__chip-remove"
                  onClick={() => handleRemoveChip(node.schoolId)}
                  aria-label={`Bỏ chọn ${node.schoolName}`}
                >
                  <X size={13} />
                </button>
              </span>
            ))}
          </div>
        )}
      </div>

      <div className="lgc-tree__body">
        {groups.length === 0 ? (
          <div className="lgc-tree__empty">
            Không tìm thấy trường đang hoạt động khớp từ khóa “{query}”. Ô tìm kiếm chỉ dùng để lọc danh mục chuẩn, không nhập tự do thay mã trường.
          </div>
        ) : (
          groups.map((group) => {
            const isOpen = query.trim().length > 0 || Boolean(expanded[group.id]);
            return (
              <div key={group.id} className="lgc-tree__group">
                <button
                  type="button"
                  className="lgc-tree__group-toggle"
                  onClick={() => toggleGroup(group.id)}
                  aria-expanded={isOpen}
                  data-school-group={group.id}
                >
                  <span className="lgc-tree__group-left">
                    {isOpen ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
                    <span>
                      {group.label} ({group.items.length})
                    </span>
                  </span>
                  <span className="lgc-tree__group-tag">Nhóm phân loại · không chọn</span>
                </button>

                {isOpen && (
                  <ul className="lgc-tree__items">
                    {group.items.map((school) => {
                      const isSelected = selectedIds.includes(school.schoolId);
                      return (
                        <li key={school.schoolId}>
                          <button
                            type="button"
                            className={`lgc-tree__item-btn ${isSelected ? 'is-selected' : ''}`}
                            onClick={() => handleSelectSchool(school.schoolId)}
                            aria-pressed={isSelected}
                            data-school-id={school.schoolId}
                            data-school-code={school.schoolCode}
                          >
                            <span className="lgc-tree__item-main">
                              <span className="lgc-tree__item-name">{school.schoolName}</span>
                              <span className="lgc-tree__item-meta">
                                {school.schoolType} · {school.administrativeArea}
                              </span>
                            </span>
                            <span className="lgc-tree__item-check" aria-hidden="true">
                              {isSelected && <Check size={13} />}
                            </span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            );
          })
        )}
      </div>

      <div className="lgc-tree__footer">
        Trường chưa có trong cây danh mục? Hệ thống không cho nhập tên trường tự do thay mã danh mục chuẩn — vui lòng gửi yêu cầu bổ sung trường tới Quản trị viên.
      </div>
    </div>
  );
}
