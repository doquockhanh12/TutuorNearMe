import { trackStagingEvent } from '../analytics/staging-events.js';
import { useEffect, useMemo, useState } from 'react';
import { ArrowRight, MapPin, Search, SlidersHorizontal, Sparkles, X } from 'lucide-react';
import { Link, useSearchParams } from 'react-router-dom';
import Button from '../../components/Button.jsx';
import Brand from '../../components/Brand.jsx';
import SearchInput from '../../components/SearchInput.jsx';
import TNMIcon from '../../design-system/TNMIcon.jsx';
import { ScrollReveal, StaggerGroup, StaggerItem } from '../../design-system/motion/MotionSystem.jsx';
import LearnerHeader from './LearnerHeader.jsx';
import { CheckboxFilter } from './SearchFilters.jsx';
import TutorCard from './TutorCard.jsx';
import { useScheduledTutors } from '../tutor/TutorWorkspaceState.jsx';
import useDemoDomain, { useSavedTutors } from '../domain/DemoDomainContext.jsx';
import useDialogFocus from '../../hooks/useDialogFocus.js';
import { isApiMode } from '../../api/mode.js';
import { catalogSearchIntent, tutorSearchQuery } from '../../api/search-query.js';
import {
  canonicalAvailabilityOptions,
  canonicalCategoryPills,
  canonicalFilterLabels,
  canonicalTutorOfferings,
} from '../../data/canonicalDemoData.js';
import './search.css';
import './learner-stitch.css';

const availabilityOptions = canonicalAvailabilityOptions;

export const CATEGORY_OPTIONS = canonicalCategoryPills;

export const CATEGORY_ICONS = Object.fromEntries(
  canonicalCategoryPills.map((cat) => [cat.id, cat.iconName || 'find_tutor'])
);

export default function LearnerSearch({ mapView = false }) {
  const [searchParams] = useSearchParams();
  const initialSubjectParam = (searchParams.get('subject') || '').trim();
  const initialCategory = useMemo(() => {
    if (!initialSubjectParam) return 'all';
    const lower = initialSubjectParam.toLocaleLowerCase('vi-VN');
    const found = CATEGORY_OPTIONS.find(
      (cat) =>
        cat.id === lower ||
        cat.name.toLocaleLowerCase('vi-VN').includes(lower) ||
        cat.keywords?.some((kw) => lower.includes(kw)),
    );
    return found ? found.id : 'all';
  }, [initialSubjectParam]);

  const apiTutors = useScheduledTutors();
  const { subjects, educationLevels = [], tutorOfferings = [], profiles = [], setListQuery, listMeta = {}, loading, tutorSearchError, refresh } = useDemoDomain();
  const approvedProfileIds = useMemo(
    () =>
      new Set(
        (profiles || [])
          .filter((p) => (p.moderationStatus || 'approved') === 'approved')
          .map((p) => p.id),
      ),
    [profiles],
  );
  const rawDemoOfferings = tutorOfferings.length ? tutorOfferings : canonicalTutorOfferings;
  const tutors = isApiMode()
    ? apiTutors
    : rawDemoOfferings.filter(
        (item) =>
          item.published !== false &&
          (item.moderationStatus || 'approved') === 'approved' &&
          (!approvedProfileIds.size || approvedProfileIds.has(item.tutorId)),
      );
  const apiMode = isApiMode();
  const catalogIntent = apiMode ? catalogSearchIntent(searchParams) : null;
  const [page, setPage] = useState(1);
  const [submittedQuery, setSubmittedQuery] = useState(catalogIntent);
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState(initialCategory);
  const [selectedSubjects, setSubjects] = useState([]);
  const [levels, setLevels] = useState([]);
  const [availability, setAvailability] = useState([]);
  const [format, setFormat] = useState('all');
  const [maxPrice, setMaxPrice] = useState('all');
  const [maxDistanceKm, setMaxDistanceKm] = useState('');
  const [sortBy, setSortBy] = useState('recommended');
  const selectedSubjectName = subjects.find(item => item.id === catalogIntent?.disciplineIds)?.name;
  const selectedLevelName = educationLevels.find(item => item.id === catalogIntent?.educationLevelIds && item.is_selectable)?.name;
  useEffect(() => {
    if (selectedSubjectName) setSubjects([selectedSubjectName]);
  }, [selectedSubjectName]);
  useEffect(() => {
    if (selectedLevelName) setLevels([selectedLevelName]);
  }, [selectedLevelName]);
  const [appliedDemoFilters, setAppliedDemoFilters] = useState(() => ({
    query: '',
    category: initialCategory,
    selectedSubjects: [],
    levels: [],
    availability: [],
    format: 'all',
    maxPrice: 'all',
    sortBy: 'recommended',
  }));
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [savedIds, setSavedIds] = useSavedTutors();
  const filterRef = useDialogFocus(() => setFiltersOpen(false), filtersOpen);
  const activeSubjectNames = subjects.filter((item) => item.isActive !== false).map((item) => item.name);
  const subjectOptions = [
    canonicalFilterLabels.allSubjects,
    ...(apiMode
      ? activeSubjectNames
      : [...new Set([...activeSubjectNames, ...tutors.flatMap((tutor) => tutor.subjects || [])])]),
  ];
  const levelOptions = [
    'Tất cả cấp độ',
    ...(apiMode ? educationLevels.map((level) => level.name) : new Set(tutors.flatMap((tutor) => tutor.levels || []))),
  ];

  const submitSearch = (event) => {
    event.preventDefault();
    document.getElementById('ket-qua')?.focus();
    if (!apiMode) {
      setAppliedDemoFilters({
        query,
        category,
        selectedSubjects,
        levels,
        availability,
        format,
        maxPrice,
        sortBy,
      });
      return;
    }
    trackStagingEvent('tutor_search');
    const nextQuery = tutorSearchQuery(
      { query, category, selectedSubjects, levels, format, maxPrice, sortBy, maxDistanceKm },
      { subjects, educationLevels }
    );
    setPage(1);
    setSubmittedQuery(nextQuery);
    setListQuery('tutors', nextQuery);
  };

  const changePage = (next) => {
    const nextQuery = { ...submittedQuery, page: next };
    setPage(next);
    setSubmittedQuery(nextQuery);
    setListQuery('tutors', nextQuery);
  };

  const tutorMeta = listMeta.tutors || { page, hasMore: false };
  const results = useMemo(() => {
    if (apiMode) return tutors;
    const q = appliedDemoFilters.query.trim().toLocaleLowerCase('vi-VN');
    return tutors
      .filter((tutor) => {
        const matchesQuery =
          !q ||
          tutor.name.toLocaleLowerCase('vi-VN').includes(q) ||
          (tutor.classTitle || '').toLocaleLowerCase('vi-VN').includes(q) ||
          (tutor.subjects || []).some((subject) => subject.toLocaleLowerCase('vi-VN').includes(q)) ||
          (tutor.intro || '').toLocaleLowerCase('vi-VN').includes(q);

        const matchesCategory = (() => {
          if (!appliedDemoFilters.category || appliedDemoFilters.category === 'all') return true;
          const catDef = CATEGORY_OPTIONS.find((c) => c.id === appliedDemoFilters.category);
          if (!catDef || !catDef.keywords.length) return true;
          const tutorSubs = (tutor.subjects || []).map((s) => s.toLocaleLowerCase('vi-VN'));
          return catDef.keywords.some((kw) => tutorSubs.some((sub) => sub.includes(kw)));
        })();

        const matchesSubjects =
          !appliedDemoFilters.selectedSubjects.length ||
          appliedDemoFilters.selectedSubjects.some((subject) => (tutor.subjects || []).includes(subject));

        const matchesLevels =
          !appliedDemoFilters.levels.length ||
          appliedDemoFilters.levels.some((level) => (tutor.levels || []).includes(level));

        const matchesAvailability =
          !appliedDemoFilters.availability.length ||
          appliedDemoFilters.availability.some((time) => (tutor.availability || []).includes(time));

        const matchesFormat = appliedDemoFilters.format === 'all' || (tutor.formats || []).includes(appliedDemoFilters.format);

        const matchesPrice =
          appliedDemoFilters.maxPrice === 'all' ||
          !appliedDemoFilters.maxPrice ||
          tutor.price <= Number(appliedDemoFilters.maxPrice);

        return (
          matchesQuery &&
          matchesCategory &&
          matchesSubjects &&
          matchesLevels &&
          matchesAvailability &&
          matchesFormat &&
          matchesPrice
        );
      })
      .sort((a, b) =>
        appliedDemoFilters.sortBy === 'price'
          ? a.price - b.price
          : appliedDemoFilters.sortBy === 'rating'
          ? (b.rating || 0) - (a.rating || 0)
          : Number(b.featured) - Number(a.featured)
      );
  }, [apiMode, tutors, appliedDemoFilters]);

  const clearFilters = () => {
    setQuery('');
    setCategory('all');
    setSubjects([]);
    setLevels([]);
    setAvailability([]);
    setFormat('all');
    setMaxPrice('all');
    setMaxDistanceKm('');
    setSortBy('recommended');
    if (!apiMode) {
      setAppliedDemoFilters({
        query: '',
        category: 'all',
        selectedSubjects: [],
        levels: [],
        availability: [],
        format: 'all',
        maxPrice: 'all',
        sortBy: 'recommended',
      });
      return;
    }
    const resetQuery = tutorSearchQuery(
      {
        query: '',
        category: 'all',
        selectedSubjects: [],
        levels: [],
        format: 'all',
        maxPrice: 'all',
        sortBy: 'recommended',
        maxDistanceKm: '',
      },
      { subjects, educationLevels }
    );
    setPage(1);
    setSubmittedQuery(resetQuery);
    setListQuery('tutors', resetQuery);
  };

  const activeFilterCount =
    (category !== 'all' ? 1 : 0) +
    selectedSubjects.length +
    levels.length +
    availability.length +
    Number(format !== 'all') +
    Number(maxPrice !== 'all' && Boolean(maxPrice)) +
    Number(Boolean(maxDistanceKm) && !['online', 'Trực tuyến'].includes(format)) +
    Number(Boolean(query.trim()));

  const toggleSave = (id) =>
    setSavedIds((ids) => (ids.includes(id) ? ids.filter((value) => value !== id) : [...ids, id]));

  const selectCategoryPill = (catId) => {
    setCategory(catId);
    if (apiMode) return;
    setAppliedDemoFilters({
      query,
      category: catId,
      selectedSubjects,
      levels,
      availability,
      format,
      maxPrice,
      sortBy,
    });
  };

  return (
    <div className="public-page public-page--learner learner-page learner-search-page learner-stitch density-comfortable">
      <LearnerHeader stitch />
      <main id="main-content" className="stitch-search-main learner-container">
        {/* Playful Premium Discovery Hero */}
        {mapView ? (
          <section className="learner-empty" aria-labelledby="learner-map-title">
            <MapPin size={32} aria-hidden="true" />
            <h1 id="learner-map-title">Bản đồ gia sư gần bạn</h1>
            <h2>Bản đồ đang chờ dữ liệu khu vực công khai</h2>
            <p>Để tìm theo khoảng cách đường đi, hãy dùng bộ lọc bên dưới.</p>
            <Link className="button button--secondary" to="/learner/search">Tìm gia sư</Link>
          </section>
        ) : <ScrollReveal variant="fade-up" delay={0.04}>
          <section className="stitch-discovery-hero" aria-label="Giới thiệu tìm gia sư">
            <div className="stitch-discovery-hero__text">
              <div className="stitch-discovery-hero__kicker">
                <TNMIcon name="find_tutor" size={32} animated />
                <span>Gia sư gần bạn · Học tập tận tâm</span>
              </div>
              <h1>Khám phá gia sư giỏi, nâng tầm kết quả học tập</h1>
              <p>
                Tìm kiếm theo môn học, cấp độ, khu vực và khung thời gian phù hợp nhất với kế hoạch của bạn.
              </p>
            </div>
            <div className="stitch-discovery-hero__badges">
              <div className="stitch-hero-badge">
                <TNMIcon name="certificate_verified" size={36} confirmed={true} animated decorative />
                <div>
                  <strong>Hồ sơ minh bạch</strong>
                  <span>Trạng thái xác minh hiển thị riêng theo từng gia sư</span>
                </div>
              </div>
              <div className="stitch-hero-badge">
                <TNMIcon name="fixed_price" size={36} animated decorative />
                <div>
                  <strong>Học phí cố định</strong>
                  <span>Minh bạch từng buổi</span>
                </div>
              </div>
            </div>
          </section>
        </ScrollReveal>}

        {/* Search Bar Form */}
        <ScrollReveal variant="fade-up" delay={0.08}>
          <form className="stitch-search-bar" role="search" aria-label="Tìm kiếm gia sư" onSubmit={submitSearch}>
            <label className="stitch-search-query">
              Tên môn học
              <SearchInput
                id="tutor-search"
                value={query}
                onChange={setQuery}
                placeholder="Nhập tên môn học cần tìm..."
              />
            </label>
            <label className="stitch-search-category">
              Danh mục
              <select
                id="category-select"
                value={category}
                onChange={(event) => selectCategoryPill(event.target.value)}
              >
                {CATEGORY_OPTIONS.map((cat) => (
                  <option key={cat.id} value={cat.id}>
                    {cat.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Bán kính
              <select
                value={maxDistanceKm}
                onChange={(event) => setMaxDistanceKm(event.target.value)}
                disabled={!apiMode || ['online', 'Trực tuyến'].includes(format)}
                aria-describedby="area-blocked"
              >
                <option value="">Không giới hạn</option>
                {[2, 5, 10, 20, 50, 100, 200].map((km) => (
                  <option key={km} value={km}>
                    {km} km
                  </option>
                ))}
              </select>
            </label>
            <label>
              Hình thức
              <select value={format} onChange={(event) => setFormat(event.target.value)}>
                <option value="all">Tất cả hình thức</option>
                {(apiMode
                  ? ['Trực tuyến', 'Tại nhà']
                  : [...new Set(tutors.flatMap((tutor) => tutor.formats || []))]
                ).map((value) => (
                  <option key={value}>{value}</option>
                ))}
              </select>
            </label>
            <label className="stitch-search-price">
              Học phí / buổi
              <input
                type="number"
                id="max-price-input"
                className="stitch-price-input"
                value={maxPrice === 'all' ? '' : maxPrice}
                onChange={(event) =>
                  setMaxPrice(
                    event.target.value === '' ? 'all' : apiMode ? event.target.value : Number(event.target.value)
                  )
                }
                placeholder="Tối đa (VNĐ)"
                min="0"
                step="10000"
              />
            </label>
            <Button type="submit" aria-label="Tìm gia sư">
              <Search size={20} />
              <span>Tìm kiếm</span>
            </Button>
          </form>
        </ScrollReveal>

        {/* Coral Bloom Subject Pills Rail */}
        <ScrollReveal variant="fade-up" delay={0.12}>
          <div className="stitch-category-rail" role="region" aria-label="Danh mục môn học">
            <div className="stitch-category-track">
              {CATEGORY_OPTIONS.map((cat) => {
                const isSelected = category === cat.id;
                const iconName = CATEGORY_ICONS[cat.id] || 'find_tutor';
                return (
                  <button
                    key={cat.id}
                    type="button"
                    className={`stitch-category-pill ${isSelected ? 'is-selected' : ''}`}
                    onClick={() => selectCategoryPill(cat.id)}
                    aria-pressed={isSelected}
                  >
                    <TNMIcon name={iconName} size={32} animated={isSelected} />
                    <span>{cat.name}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </ScrollReveal>

        <p className="stitch-demo-notice">
          {isApiMode()
            ? 'Xác minh danh tính để xem hồ sơ chi tiết và lịch đề xuất của gia sư.'
            : 'Bản demo giao diện · Hồ sơ, đánh giá và học phí là dữ liệu minh họa. Chưa kết nối API/KYC.'}
        </p>

        <div className="stitch-search-summary" id="ket-qua" tabIndex={-1}>
          <h2 aria-live="polite" className="stitch-search-count">
            {apiMode && (loading || tutorSearchError) ? 'Kết quả tìm gia sư' : <>
              Tìm thấy <span>{apiMode && !submittedQuery ? 0 : results.length}</span>{' '}
              {apiMode ? 'gói dạy phù hợp trong trang hiện tại' : 'lớp học phù hợp'}
            </>}
          </h2>
          <div className="stitch-search-sort">
            {activeFilterCount > 0 && (
              <Button variant="ghost" size="sm" onClick={clearFilters} className="stitch-clear-filters-btn">
                Xóa bộ lọc <X size={14} />
              </Button>
            )}
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setFiltersOpen(true)}
              aria-label="Bộ lọc"
            >
              <SlidersHorizontal size={17} />
              <span>Bộ lọc</span>
              {activeFilterCount > 0 && <span className="stitch-filter-badge">({activeFilterCount})</span>}
            </Button>
            <label htmlFor="sort-tutors">Sắp xếp</label>
            <select id="sort-tutors" value={sortBy} onChange={(event) => setSortBy(event.target.value)}>
              <option value="recommended">{apiMode ? 'Mới nhất' : 'Đề xuất'}</option>
              <option value="rating" disabled={apiMode}>
                Đánh giá cao{apiMode ? ' · Chưa hỗ trợ' : ''}
              </option>
              <option value="price">Học phí thấp</option>
              {apiMode && <option value="distance">Khoảng cách gần nhất</option>}
            </select>
          </div>
        </div>

        {apiMode && !submittedQuery ? (
          <p className="learner-empty">Bạn chưa thiết lập bộ lọc gia sư</p>
        ) : loading && apiMode ? (
          <p role="status">Đang tìm gia sư…</p>
        ) : apiMode && tutorSearchError ? (
          <section className="learner-empty">
            <p role="status">
              Không tải được kết quả tìm kiếm.
              {tutorSearchError.requestId && <> Mã yêu cầu: {tutorSearchError.requestId}</>}
            </p>
            <Button variant="secondary" onClick={() => refresh()}>Thử lại</Button>
          </section>
        ) : results.length ? (
          <StaggerGroup
            as="section"
            className="tutor-results-grid"
            aria-label={apiMode ? 'Kết quả tìm gói dạy' : 'Kết quả tìm gia sư'}
          >
            {results.map((tutor) => (
              <StaggerItem key={tutor.id} className="tutor-grid-cell">
                <TutorCard
                  tutor={tutor}
                  saved={savedIds.includes(
                    apiMode ? tutor.selectedOffering?.id || tutor.offerings?.[0]?.id : (tutor.tutorId || tutor.id)
                  )}
                  onSave={toggleSave}
                />
              </StaggerItem>
            ))}
          </StaggerGroup>
        ) : (
          <ScrollReveal variant="scale-up">
            <section className="learner-empty">
              <TNMIcon name="empty_search" size={120} animated decorative />
              <h2>Chưa tìm thấy gia sư phù hợp</h2>
              <p>Thử tên khác hoặc bỏ bớt bộ lọc.</p>
              <Button variant="secondary" onClick={clearFilters}>
                Đặt lại bộ lọc
              </Button>
            </section>
          </ScrollReveal>
        )}

        {apiMode && submittedQuery && (
          <nav className="learner-search-pagination" aria-label="Phân trang gia sư">
            <Button variant="secondary" size="sm" disabled={page <= 1} onClick={() => changePage(page - 1)}>
              Trang trước
            </Button>
            <span> Trang {tutorMeta.page || page} </span>
            <Button
              variant="secondary"
              size="sm"
              disabled={!tutorMeta.hasMore}
              onClick={() => changePage(page + 1)}
            >
              Trang sau
            </Button>
          </nav>
        )}

        {/* Feature / Banner */}
        <ScrollReveal variant="fade-up" delay={0.1}>
          <section className="stitch-search-banner">
            <div className="stitch-search-banner__content">
              <TNMIcon name="goal_target" size={128} animated className="stitch-search-banner__icon" />
              <div>
                <h2>Tìm người đồng hành cho mục tiêu học tập</h2>
                <p>
                  Đăng lớp với một mức học phí cố định mỗi buổi.{' '}
                  {isApiMode()
                    ? 'Gia sư có thể ứng tuyển khi lớp đủ điều kiện trên máy chủ.'
                    : 'Gia sư sẽ ứng tuyển trong bản demo.'}
                </p>
              </div>
            </div>
            <Link className="button button--secondary" to="/learner/post-class">
              Đăng tin tìm gia sư <ArrowRight size={17} />
            </Link>
          </section>
        </ScrollReveal>

        <p className="stitch-area-notice" id="area-blocked">
          <MapPin size={18} /> Khoảng cách đường đi Tutor → địa chỉ mặc định của bạn được tính bằng HERE khi có tọa độ
          phù hợp. Địa chỉ riêng tư không xuất hiện trong kết quả. Hãy lưu địa chỉ đầy đủ trong hồ sơ trước khi tìm
          theo bán kính.
        </p>
      </main>

      <footer className="learner-footer">
        <div className="learner-container">
          <Brand compact />
          <p>Kết nối đúng người. Học theo cách của bạn.</p>
          <span>{isApiMode() ? 'API local · TutorNearMe' : 'Giao diện minh họa · TutorNearMe'}</span>
        </div>
      </footer>

      {filtersOpen && (
        <>
          <button
            className="filter-scrim stitch-filter-scrim"
            type="button"
            onClick={() => setFiltersOpen(false)}
            aria-label="Đóng bộ lọc"
          />
          <aside
            ref={filterRef}
            tabIndex={-1}
            role="dialog"
            aria-modal="true"
            aria-label="Bộ lọc gia sư"
            className="filter-panel stitch-filter-panel is-open"
          >
            <div className="filter-panel__heading">
              <div className="filter-panel__heading-title">
                <TNMIcon name="search_filters" size={32} animated decorative />
                <h2>Bộ lọc gia sư</h2>
              </div>
              <Button variant="ghost" aria-label="Đóng bộ lọc" onClick={() => setFiltersOpen(false)}>
                <X size={20} />
              </Button>
            </div>
            <CheckboxFilter
              title="Môn học"
              options={subjectOptions}
              selected={selectedSubjects}
              onChange={setSubjects}
            />
            <CheckboxFilter
              title="Cấp độ học"
              options={levelOptions}
              selected={levels}
              onChange={setLevels}
            />
            {isApiMode() ? (
              <p>Xem lịch đề xuất riêng trong từng lớp của gia sư.</p>
            ) : (
              <CheckboxFilter
                title="Thời gian rảnh (demo)"
                options={availabilityOptions}
                selected={availability}
                onChange={setAvailability}
              />
            )}
            <Button onClick={() => setFiltersOpen(false)}>
              {apiMode ? 'Đóng bộ lọc' : `Xem ${results.length} gia sư`}
            </Button>
          </aside>
        </>
      )}
    </div>
  );
}
