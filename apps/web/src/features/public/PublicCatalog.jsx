import { useEffect, useId, useState } from 'react';
import { AuthLink } from '../auth/AuthNavigation.jsx';
import { SectionHead } from './PublicChrome.jsx';

async function readCatalog(path, signal) {
  try {
    const response = await fetch(path, {
      credentials: 'omit', cache: 'no-store', signal, headers: { Accept: 'application/json' },
    });
    const data = await response.json();
    return response.ok ? { data } : { requestId: data?.requestId || response.headers.get('X-Request-Id') };
  } catch {
    return {};
  }
}

function CatalogError({ children, requestId }) {
  return <p role="status">{children}{requestId && <> Mã yêu cầu {requestId}.</>}</p>;
}

export default function PublicCatalog({ id, resultsId, destination, accent = 'blue' }) {
  const label = useId();
  const [catalog, setCatalog] = useState(null);
  const [disciplineId, setDiscipline] = useState('');
  const [educationLevelId, setEducationLevel] = useState('');
  const [schoolInput, setSchoolInput] = useState('');
  const [schoolQuery, setSchoolQuery] = useState({ q: '', page: 1 });
  const [schoolResult, setSchoolResult] = useState(null);

  useEffect(() => {
    const controller = new AbortController();
    Promise.all(['/api/catalog/disciplines', '/api/catalog/education-levels', '/api/catalog/skill-levels']
      .map(path => readCatalog(path, controller.signal)))
      .then(results => { if (!controller.signal.aborted) setCatalog(results); });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const { page, q } = schoolQuery;
    const params = new URLSearchParams({ page, limit: '20' });
    if (q) params.set('q', q);
    readCatalog(`/api/catalog/schools?${params}`, controller.signal).then(result => {
      if (!controller.signal.aborted) setSchoolResult({ query: schoolQuery, ...result });
    });
    return () => controller.abort();
  }, [schoolQuery]);

  const failed = catalog?.find(result => !Array.isArray(result.data));
  const [disciplines, levels, skills] = catalog && !failed ? catalog.map(result => result.data) : [[], [], []];
  const filters = new URLSearchParams();
  if (disciplineId) filters.set('disciplineId', disciplineId);
  if (educationLevelId) filters.set('educationLevelId', educationLevelId);
  const target = filters.size ? `${destination}?${filters}` : destination;
  const schools = schoolResult?.query === schoolQuery ? schoolResult : null;
  const schoolRows = schools?.data?.data;

  return (
    <section className="public-section" id={id} aria-label="Danh mục học tập">
      <div className="public-wrap">
        <div id={resultsId}><SectionHead title="Danh mục học tập" /></div>
        {!catalog && <p role="status" className="public-catalog__status">Đang tải danh mục…</p>}
        {failed && <CatalogError requestId={failed.requestId}>Không tải được danh mục.</CatalogError>}
        {catalog && !failed && !disciplines.length && <p role="status" className="public-catalog__status">Danh mục chưa có môn học.</p>}
        <div className="public-finder__fields public-catalog__fields">
          <label>
            <span id={`${label}-discipline`}>Môn học</span>
            <select aria-labelledby={`${label}-discipline`} value={disciplineId} onChange={event => setDiscipline(event.target.value)} disabled={!catalog || Boolean(failed)}>
              <option value="">Tất cả môn</option>
              {disciplines.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
            </select>
          </label>
          <label>
            <span id={`${label}-education`}>Cấp học</span>
            <select aria-labelledby={`${label}-education`} value={educationLevelId} onChange={event => setEducationLevel(event.target.value)} disabled={!catalog || Boolean(failed)}>
              <option value="">Tất cả cấp học</option>
              {levels.filter(item => item.is_selectable).map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
            </select>
          </label>
          <AuthLink to={target} className={`public-btn public-btn--${accent}`}>Xem kết quả</AuthLink>
        </div>
        {skills.length > 0 && <div className="public-catalog__details">
          <h3>Trình độ kỹ năng</h3>
          <ul className="public-catalog__skills" aria-label="Trình độ kỹ năng">{skills.map(item => <li key={item.id}>{item.name}</li>)}</ul>
        </div>}
        <div className="public-catalog__details">
          <h3>Tra cứu trường học</h3>
          <form className="public-finder__fields public-catalog__school-form" onSubmit={event => {
            event.preventDefault();
            setSchoolQuery({ q: schoolInput.trim(), page: 1 });
          }}>
            <label>Tên trường<input type="search" value={schoolInput} onChange={event => setSchoolInput(event.target.value)} maxLength={120} /></label>
            <button type="submit" className={`public-btn public-btn--${accent}`}>Tìm trường</button>
          </form>
          {!schools && <p role="status" className="public-catalog__status">Đang tải danh sách trường…</p>}
          {schools && !Array.isArray(schoolRows) && <CatalogError requestId={schools.requestId}>Không tải được danh sách trường.</CatalogError>}
          {schoolRows?.length === 0 && <p role="status" className="public-catalog__status">Không tìm thấy trường.</p>}
          {schoolRows?.length > 0 && <ul className="public-catalog__schools" aria-label="Trường học">
            {schoolRows.map(item => <li key={item.schoolId}>{item.schoolName}</li>)}
          </ul>}
          {(schoolQuery.page > 1 || schools?.data?.meta?.hasMore) && <div className="public-catalog__pagination">
            <button type="button" className="public-btn public-btn--outline-blue" disabled={schoolQuery.page === 1 || !schools}
              onClick={() => setSchoolQuery(query => ({ ...query, page: query.page - 1 }))}>Trang trước</button>
            <button type="button" className="public-btn public-btn--outline-blue" disabled={!schools?.data?.meta?.hasMore}
              onClick={() => setSchoolQuery(query => ({ ...query, page: query.page + 1 }))}>Trang sau</button>
          </div>}
        </div>
      </div>
    </section>
  );
}
