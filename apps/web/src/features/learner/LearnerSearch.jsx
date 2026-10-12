import { useMemo, useState } from 'react';
import { ArrowRight, MapPin, Search, SlidersHorizontal, X } from 'lucide-react';
import { Link } from 'react-router-dom';
import Button from '../../components/Button.jsx';
import Brand from '../../components/Brand.jsx';
import SearchInput from '../../components/SearchInput.jsx';
import LearnerHeader from './LearnerHeader.jsx';
import { CheckboxFilter } from './SearchFilters.jsx';
import TutorCard from './TutorCard.jsx';
import { useScheduledTutors } from '../tutor/TutorWorkspaceState.jsx';
import useDemoDomain, { useSavedTutors } from '../domain/DemoDomainContext.jsx';
import { availabilityOptions } from '../../data/tutors.js';
import useDialogFocus from '../../hooks/useDialogFocus.js';
import './search.css';
import './learner-stitch.css';

export default function LearnerSearch() {
  const tutors = useScheduledTutors();
  const { subjects } = useDemoDomain();
  const [query, setQuery] = useState('');
  const [selectedSubjects, setSubjects] = useState([]);
  const [levels, setLevels] = useState([]);
  const [availability, setAvailability] = useState([]);
  const [format, setFormat] = useState('all');
  const [maxPrice, setMaxPrice] = useState('all');
  const [sortBy, setSortBy] = useState('recommended');
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [savedIds, setSavedIds] = useSavedTutors();
  const filterRef = useDialogFocus(() => setFiltersOpen(false), filtersOpen);
  const subjectOptions = ['Tất cả môn', ...subjects.filter(item => item.isActive !== false).map(item => item.name)];
  const levelOptions = ['Tất cả cấp độ', ...new Set(tutors.flatMap(tutor => tutor.levels || []))];
  const results = useMemo(() => {
    const name = query.trim().toLocaleLowerCase('vi-VN');
    return tutors.filter(tutor => (!name || tutor.name.toLocaleLowerCase('vi-VN').includes(name))
      && (!selectedSubjects.length || selectedSubjects.some(subject => tutor.subjects.includes(subject)))
      && (!levels.length || levels.some(level => (tutor.levels || []).includes(level)))
      && (!availability.length || availability.some(time => tutor.availability.includes(time)))
      && (format === 'all' || (tutor.formats || []).includes(format))
      && (maxPrice === 'all' || tutor.price <= Number(maxPrice)))
      .sort((a, b) => sortBy === 'price' ? a.price - b.price : sortBy === 'rating'
        ? (b.rating || 0) - (a.rating || 0) : Number(b.featured) - Number(a.featured));
  }, [tutors, query, selectedSubjects, levels, availability, format, maxPrice, sortBy]);
  const clearFilters = () => { setQuery(''); setSubjects([]); setLevels([]); setAvailability([]); setFormat('all'); setMaxPrice('all'); };
  const activeFilterCount = selectedSubjects.length + levels.length + availability.length + Number(format !== 'all') + Number(maxPrice !== 'all');
  const toggleSave = id => setSavedIds(ids => ids.includes(id) ? ids.filter(value => value !== id) : [...ids, id]);

  return <div className="public-page public-page--learner learner-page learner-search-page learner-stitch density-comfortable">
    <LearnerHeader stitch />
    <main id="main-content" className="stitch-search-main learner-container">
      <form className="stitch-search-bar" role="search" aria-label="Tìm kiếm gia sư" onSubmit={event => { event.preventDefault(); document.getElementById('ket-qua')?.focus(); }}>
        <label className="stitch-search-query">Tên gia sư<SearchInput id="tutor-search" value={query} onChange={setQuery} placeholder="Nhập tên gia sư cần tìm..." /></label>
        <label>Bán kính<select disabled aria-describedby="area-blocked"><option>Chưa hỗ trợ</option></select></label>
        <label>Hình thức<select value={format} onChange={event => setFormat(event.target.value)}><option value="all">Tất cả hình thức</option>{[...new Set(tutors.flatMap(tutor => tutor.formats || []))].map(value => <option key={value}>{value}</option>)}</select></label>
        <label>Học phí / buổi<select value={maxPrice} onChange={event => setMaxPrice(event.target.value)}><option value="all">Tất cả mức phí</option><option value="160000">Đến 160.000đ</option><option value="200000">Đến 200.000đ</option><option value="300000">Đến 300.000đ</option></select></label>
        <Button type="submit" aria-label="Tìm gia sư"><Search size={20} /><span>Tìm kiếm</span></Button>
      </form>
      <p className="stitch-demo-notice">Bản demo giao diện · Hồ sơ, đánh giá và học phí là dữ liệu minh họa. Chưa kết nối API/KYC.</p>
      <div className="stitch-search-summary" id="ket-qua" tabIndex={-1}>
        <h1 aria-live="polite">Tìm thấy <span>{results.length}</span> gia sư phù hợp</h1>
        <div className="stitch-search-sort"><Button variant="secondary" size="sm" onClick={() => setFiltersOpen(true)}><SlidersHorizontal size={17} /> Bộ lọc{activeFilterCount ? ` (${activeFilterCount})` : ''}</Button><label htmlFor="sort-tutors">Sắp xếp</label><select id="sort-tutors" value={sortBy} onChange={event => setSortBy(event.target.value)}><option value="recommended">Đề xuất</option><option value="rating">Đánh giá cao</option><option value="price">Học phí thấp</option></select></div>
      </div>
      <div className="stitch-subject-tags" aria-label="Lọc theo môn">{subjectOptions.slice(1).map(subject => <button type="button" key={subject} aria-pressed={selectedSubjects.includes(subject)} onClick={() => setSubjects(values => values.includes(subject) ? values.filter(value => value !== subject) : [...values, subject])}>{subject}</button>)}{activeFilterCount > 0 && <button type="button" className="stitch-clear-filters" onClick={clearFilters}>Xóa bộ lọc <X size={14} /></button>}</div>
      {results.length ? <section className="tutor-results-grid" aria-label="Kết quả tìm gia sư">{results.map(tutor => <TutorCard key={tutor.id} tutor={tutor} saved={savedIds.includes(tutor.id)} onSave={toggleSave} />)}</section>
        : <section className="learner-empty"><Search size={28} /><h2>Chưa tìm thấy gia sư phù hợp</h2><p>Thử tên khác hoặc bỏ bớt bộ lọc.</p><Button variant="secondary" onClick={clearFilters}>Đặt lại bộ lọc</Button></section>}
      <section className="stitch-search-banner"><div><h2>Tìm người đồng hành cho mục tiêu học tập</h2><p>Đăng lớp với một mức học phí cố định mỗi buổi. Gia sư sẽ ứng tuyển trong bản demo.</p></div><Link className="button button--secondary" to="/learner/post-class">Đăng tin tìm gia sư <ArrowRight size={17} /></Link></section>
      <p className="stitch-area-notice" id="area-blocked"><MapPin size={18} /> Bản đồ, khu vực và bán kính đang chờ dữ liệu công khai từ API. Chưa có tọa độ hoặc khoảng cách thực tế.</p>
    </main>
    <footer className="learner-footer"><div className="learner-container"><Brand compact /><p>Kết nối đúng người. Học theo cách của bạn.</p><span>Giao diện minh họa · TutorNearMe</span></div></footer>
    {filtersOpen && <><button className="filter-scrim stitch-filter-scrim" type="button" onClick={() => setFiltersOpen(false)} aria-label="Đóng bộ lọc" /><aside ref={filterRef} tabIndex={-1} role="dialog" aria-modal="true" aria-label="Bộ lọc gia sư" className="filter-panel stitch-filter-panel is-open"><div className="filter-panel__heading"><h2>Bộ lọc gia sư</h2><Button variant="ghost" aria-label="Đóng bộ lọc" onClick={() => setFiltersOpen(false)}><X size={20} /></Button></div><CheckboxFilter title="Môn học" options={subjectOptions} selected={selectedSubjects} onChange={setSubjects} /><CheckboxFilter title="Cấp độ học" options={levelOptions} selected={levels} onChange={setLevels} /><CheckboxFilter title="Thời gian rảnh (demo)" options={availabilityOptions} selected={availability} onChange={setAvailability} /><Button onClick={() => setFiltersOpen(false)}>Xem {results.length} gia sư</Button></aside></>}
  </div>;
}
