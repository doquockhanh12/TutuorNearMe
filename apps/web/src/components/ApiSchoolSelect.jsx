import { useEffect, useState } from 'react';
import { apiClient } from '../api/client.js';

const SCHOOL_GROUPS = { PRIMARY: 'Tiểu học', LOWER_SECONDARY: 'THCS', UPPER_SECONDARY: 'THPT', UNIVERSITY: 'Đại học', COLLEGE: 'Cao đẳng' };
export const STUDENT_SCHOOL_GROUPS = {
  PRIMARY: ['PRIMARY'],
  MIDDLE: ['LOWER_SECONDARY'],
  HIGH: ['UPPER_SECONDARY'],
  UNIVERSITY: ['UNIVERSITY', 'COLLEGE'],
};
export const schoolGroupFor = (level, levels) => levels.find(item => item.id === level?.parent_id)?.code;
export const TUTOR_GROUPS = { student: ['UNIVERSITY', 'COLLEGE'], university_lecturer: ['UNIVERSITY'], school_teacher: ['PRIMARY', 'LOWER_SECONDARY', 'UPPER_SECONDARY'] };

export default function ApiSchoolSelect({ groups, value, onChange, selectedName,
  selectionLabel = 'Chọn trường', required = true, onSelect }) {
  const [group, setGroup] = useState(groups[0]);
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const [results, setResults] = useState(null);
  useEffect(() => {
    const ctrl = new AbortController();
    const params = new URLSearchParams({ group, page });
    if (query.trim()) params.set('q', query.trim());
    apiClient(`/api/catalog/schools?${params}`, { signal: ctrl.signal }).then(result => {
      if (!ctrl.signal.aborted) setResults(result);
    });
    return () => ctrl.abort();
  }, [group, query, page]);
  const schools = results?.data?.data || [];
  return <fieldset>
    <legend>Trường đang theo học hoặc công tác</legend>
    {groups.length > 1 && <label className="auth-field">Bậc trường<select value={group} onChange={event => {
      setGroup(event.target.value); setPage(1); setResults(null); onChange('');
    }}>{groups.map(id => <option key={id} value={id}>{SCHOOL_GROUPS[id]}</option>)}</select></label>}
    <label className="auth-field">Tìm trường<input type="search" value={query} maxLength={120} onChange={event => {
      setQuery(event.target.value); setPage(1); setResults(null);
    }} /></label>
    <label className="auth-field">{selectionLabel}<select required={required} value={value} onChange={event => {
      const next = event.target.value;
      onChange(next);
      onSelect?.(schools.find(school => school.schoolId === next));
    }}>
      <option value="">Chọn từ danh mục</option>
      {selectedName && value && !schools.some(school => school.schoolId === value) && <option value={value}>{selectedName}</option>}
      {schools.map(school => <option key={school.schoolId} value={school.schoolId}>{school.schoolName} · {school.administrativeArea}</option>)}
    </select></label>
    {results && !results.ok && <p>Chưa tải được danh mục trường. Hãy thử tìm lại.</p>}
    {results?.ok && !schools.length && <p role="status">Không tìm thấy trường phù hợp. Hãy kiểm tra tên trường và bậc học.</p>}
    {page > 1 && <button type="button" onClick={() => { setPage(page - 1); setResults(null); }}>Trang trước</button>}
    {results?.data?.meta?.hasMore && <button type="button" onClick={() => { setPage(page + 1); setResults(null); }}>Trang sau</button>}
  </fieldset>;
}
