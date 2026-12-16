import { trackStagingEvent } from '../analytics/staging-events.js';
import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  CalendarDays,
  CheckCircle2,
  MapPin,
  Search,
  Send,
  ShieldAlert,
  Users,
  X,
} from 'lucide-react';
import Avatar from '../../components/Avatar.jsx';
import Badge from '../../components/Badge.jsx';
import Button from '../../components/Button.jsx';
import { TutorShell } from './TutorPages.jsx';
import useTutorWorkspace from './TutorWorkspaceState.jsx';
import ApplicationListError from '../domain/ApplicationListError.jsx';
import useDemoAuth from '../auth/DemoAuthContext.jsx';
import { feeBounds, formatFee } from '../../data/tutorClassSearch.js';
import { canonicalCategoryPills } from '../../data/canonicalDemoData.js';
import useDialogFocus from '../../hooks/useDialogFocus.js';
import { apiClient } from '../../api/client.js';
import { isApiMode } from '../../api/mode.js';
import { catalogSearchIntent, classSearchQuery } from '../../api/search-query.js';
import { distanceLabel } from '../../api/distance.js';
import { isTutorRestrictionError, tutorMoney } from '../../api/tutor.js';
import TNMIcon from '../../design-system/TNMIcon.jsx';
import {
  ScrollReveal,
  StaggerGroup,
  StaggerItem,
} from '../../design-system/motion/MotionSystem.jsx';
import './class-search.css';

const feeLabel = (value) => (isApiMode() ? tutorMoney(value) : formatFee(value));

const fixedFee = (post) =>
  isApiMode()
    ? post?.feePerSessionMinor ?? null
    : post.budgetMode === 'fixed' &&
        Number.isFinite(post.budgetAmount) &&
        post.budgetAmount > 0
      ? post.budgetAmount
      : null;

const shortDate = (date) =>
  date
    ? new Date(date).toLocaleDateString('vi-VN', {
        day: '2-digit',
        month: '2-digit',
      })
    : 'Chưa có ngày đăng';

function getSubjectIconName(subjectName = '') {
  const s = String(subjectName).toLowerCase();
  if (s.includes('toán')) return 'mathematics';
  if (s.includes('anh')) return 'english';
  if (s.includes('văn')) return 'literature';
  if (s.includes('lý') || s.includes('vật')) return 'physics';
  if (s.includes('hóa')) return 'chemistry';
  if (s.includes('sinh')) return 'biology';
  if (s.includes('tin') || s.includes('lập trình')) return 'computer_science';
  if (s.includes('sử')) return 'subject_history';
  if (s.includes('địa')) return 'geography';
  if (s.includes('nhạc')) return 'music';
  if (s.includes('mỹ thuật') || s.includes('vẽ')) return 'art';
  return 'classroom_lesson';
}

function getInitials(name = '') {
  const parts = String(name).trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return 'HV';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts.at(-1)[0]}`.toUpperCase();
}

function inferWeeklySessions(scheduleDesc = '') {
  const text = String(scheduleDesc).toLowerCase();
  const matches = text.match(/thứ\s*[2-7]|chủ\s*nhật|\bcn\b|\bt[2-7]\b/g);
  return matches ? Math.max(1, matches.length) : 2;
}

function fourWeekSessionsCount(post) {
  if (Number.isFinite(post?.totalSessions) && post.totalSessions > 0) {
    return post.totalSessions;
  }
  if (Number.isFinite(post?.sessionsCount) && post.sessionsCount > 0) {
    return post.sessionsCount;
  }
  if (Array.isArray(post?.weeklySlots) && post.weeklySlots.length > 0) {
    return post.weeklySlots.length * 4;
  }
  if (Number.isFinite(post?.sessionsPerWeek) && post.sessionsPerWeek > 0) {
    return post.sessionsPerWeek * 4;
  }
  return inferWeeklySessions(post?.scheduleDesc) * 4;
}

export default function TutorClassSearch() {
  const { user } = useDemoAuth();
  const {
    tutorId,
    classPosts = [],
    proposals = [],
    issues = [],
    submitProposal,
    withdrawProposal,
    reportSuspiciousClass,
    subjects = [],
    educationLevels = [],
    setListQuery,
    refresh,
    listMeta = {},
    classListError,
    applicationListError,
    loading,
  } = useTutorWorkspace();
  const apiMode = isApiMode();
  const [searchParams, setSearchParams] = useSearchParams();
  const catalogIntent = apiMode ? catalogSearchIntent(searchParams) : null;
  const [page, setPage] = useState(1);
  const [applicationPage, setApplicationPage] = useState(1);
  const [submittedQuery, setSubmittedQuery] = useState(catalogIntent);
  const currentTutorId = user?.id || tutorId;
  const activeTab =
    searchParams.get('tab') === 'applications' ? 'my-proposals' : 'marketplace';
  const setActiveTab = (tab) =>
    setSearchParams(tab === 'my-proposals' ? { tab: 'applications' } : {});

  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('all');
  const [selectedSubjects, setSelectedSubjects] = useState(catalogIntent?.disciplineIds ? [catalogIntent.disciplineIds] : []);
  const [selectedAreas, setSelectedAreas] = useState([]);
  const [addressQuery, setAddressQuery] = useState('');
  const [maxDistanceKm, setMaxDistanceKm] = useState('');
  const [minFee, setMinFee] = useState(feeBounds.min);
  const [grade, setGrade] = useState(catalogIntent?.educationLevelIds || '');
  const [format, setFormat] = useState('');
  const [maxFee, setMaxFee] = useState(feeBounds.max);
  const [sort, setSort] = useState('newest');
  const [selectedPost, setSelectedPost] = useState(null);
  const [coverNote, setCoverNote] = useState('');
  const [error, setError] = useState('');
  const [restricted, setRestricted] = useState(false);
  const [applying, setApplying] = useState(false);
  const [message, setMessage] = useState('');
  const [reportPost, setReportPost] = useState(null);
  const [reportReason, setReportReason] = useState('');
  const [reportError, setReportError] = useState('');
  const [reportUnavailable, setReportUnavailable] = useState(false);
  const [reportDetail, setReportDetail] = useState(null);
  const [reportSubmitting, setReportSubmitting] = useState(false);
  const [reportedApiIds, setReportedApiIds] = useState([]);

  const closeApplication = () => {
    setSelectedPost(null);
    setError('');
    setRestricted(false);
  };
  const closeReport = () => {
    setReportPost(null);
    setReportError('');
    setReportUnavailable(false);
    setReportDetail(null);
  };
  const applicationRef = useDialogFocus(
    closeApplication,
    Boolean(selectedPost),
  );
  const reportRef = useDialogFocus(closeReport, Boolean(reportPost));

  const reportId = reportPost?.id;
  useEffect(() => {
    if (!apiMode || !reportId) return;
    const controller = new AbortController();
    apiClient(`/api/classes/${encodeURIComponent(reportId)}`, { cache: 'no-store', signal: controller.signal }).then(result => {
      if (controller.signal.aborted) return;
      const revision = result.data?.publicRevision;
      if (!result.ok || result.data?.id !== reportId || typeof revision !== 'string' || !/^[1-9][0-9]{0,19}$/.test(revision)) {
        setReportError('Không tải được nội dung tin lớp để báo cáo.');
        setReportUnavailable(true);
        return;
      }
      setReportDetail({ id: reportId, title: result.data.title, goal: result.data.learning_goal, expectedRevision: revision, operationId: crypto.randomUUID() });
    });
    return () => controller.abort();
  }, [apiMode, reportId]);

  const openPosts = apiMode
    ? classPosts
    : classPosts.filter(
        (post) => post.status === 'open' && post.moderationStatus !== 'rejected',
      );
  const myProposals = apiMode
    ? proposals
    : proposals.filter((proposal) => proposal.tutorId === currentTutorId);

  const subjectChoices = apiMode
    ? subjects.map((item) => ({ value: item.id, label: item.name }))
    : [...new Set(openPosts.map((post) => post.subject))].map((value) => ({
        value,
        label: value,
      }));

  const gradeChoices = apiMode
    ? educationLevels.map((item) => ({ value: item.id, label: item.name }))
    : [...new Set(openPosts.map((post) => post.grade))].map((value) => ({
        value,
        label: value,
      }));

  const areaChoices = [
    ...new Set(openPosts.map((post) => post.location).filter(Boolean)),
  ];

  const resolveApiSubjectsForCategory = (catId) => {
    if (catId === 'all') return selectedSubjects;
    const catDef = canonicalCategoryPills.find((item) => item.id === catId);
    if (!catDef || !catDef.keywords?.length) return selectedSubjects;
    return subjects
      .filter((subj) => {
        const lower = String(subj.name || '').toLocaleLowerCase('vi');
        return catDef.keywords.some((kw) => lower.includes(kw));
      })
      .map((subj) => subj.id);
  };

  const submitSearch = (event) => {
    event.preventDefault();
    if (!apiMode) return;
    const effectiveSubjects =
      selectedSubjects.length > 0
        ? selectedSubjects
        : resolveApiSubjectsForCategory(category);
    const nextQuery = classSearchQuery(
      {
        query,
        selectedSubjects: effectiveSubjects,
        grade,
        format,
        minFee,
        maxFee,
        sort,
        maxDistanceKm,
      },
      { subjects, educationLevels },
    );
    setPage(1);
    setSubmittedQuery(nextQuery);
    setListQuery('classes', nextQuery);
  };

  const selectCategoryPill = (catId) => {
    setCategory(catId);
    if (apiMode) {
      const effectiveSubjects = resolveApiSubjectsForCategory(catId);
      const nextQuery = classSearchQuery(
        {
          query,
          selectedSubjects: effectiveSubjects,
          grade,
          format,
          minFee,
          maxFee,
          sort,
          maxDistanceKm,
        },
        { subjects, educationLevels },
      );
      setPage(1);
      setSubmittedQuery(nextQuery);
      setListQuery('classes', nextQuery);
    }
  };

  useEffect(() => {
    if (apiMode && activeTab === 'my-proposals') {
      setListQuery('applications', { page: applicationPage, limit: 20 });
    }
  }, [apiMode, activeTab, applicationPage, setListQuery]);

  const changePage = (next) => {
    setPage(next);
    setListQuery('classes', { ...submittedQuery, page: next });
  };

  const filteredPosts = apiMode
    ? submittedQuery
      ? openPosts
      : []
    : openPosts
        .filter((post) => {
          const text =
            `${post.subject} ${post.grade} ${post.learnerName || ''} ${post.learningGoal || ''} ${post.location || ''}`.toLocaleLowerCase(
              'vi',
            );
          const matchesCategory = (() => {
            if (!category || category === 'all') return true;
            const catDef = canonicalCategoryPills.find((c) => c.id === category);
            if (!catDef || !catDef.keywords?.length) return true;
            const subj = String(post.subject || '').toLocaleLowerCase('vi');
            return catDef.keywords.some((kw) => subj.includes(kw));
          })();
          return (
            (!query || text.includes(query.trim().toLocaleLowerCase('vi'))) &&
            matchesCategory &&
            (!selectedSubjects.length ||
              selectedSubjects.includes(post.subject)) &&
            (!selectedAreas.length || selectedAreas.includes(post.location)) &&
            (!addressQuery.trim() ||
              String(post.address || post.location || '')
                .toLocaleLowerCase('vi')
                .includes(addressQuery.trim().toLocaleLowerCase('vi'))) &&
            (!grade || post.grade === grade) &&
            (!format || post.format === format) &&
            (fixedFee(post) === null
              ? minFee === feeBounds.min && maxFee === feeBounds.max
              : fixedFee(post) >= minFee && fixedFee(post) <= maxFee)
          );
        })
        .sort((a, b) =>
          sort === 'fee'
            ? (fixedFee(b) || 0) - (fixedFee(a) || 0)
            : String(b.createdAt || '').localeCompare(String(a.createdAt || '')),
        );

  const resetFilters = () => {
    setQuery('');
    setCategory('all');
    setSelectedSubjects([]);
    setSelectedAreas([]);
    setAddressQuery('');
    setMaxDistanceKm('');
    setMinFee(feeBounds.min);
    setGrade('');
    setFormat('');
    setMaxFee(feeBounds.max);
  };

  const openApplication = (post) => {
    if (applying) return;
    setSelectedPost(post);
    setError('');
    setRestricted(false);
    setCoverNote(
      `Chào phụ huynh, tôi là ${user?.fullName || 'gia sư'}. Tôi mong được đồng hành cùng học viên môn ${post.subject}.`,
    );
  };

  const apply = async (event) => {
    event.preventDefault();
    if (applying || restricted) return;
    const fee = fixedFee(selectedPost);
    if (fee === null || !coverNote.trim()) {
      setError('Vui lòng kiểm tra học phí cố định và viết lời giới thiệu.');
      return;
    }
    setApplying(true);
    try {
      const result = await submitProposal({
        classPostId: selectedPost.id,
        ...(apiMode ? {} : { proposedFee: fee }),
        coverNote: coverNote.trim(),
      });
      if (isTutorRestrictionError(result)) {
        setRestricted(true);
        setError('Tài khoản gia sư đang bị hạn chế nhận lớp mới.');
        return;
      }
      if (result?.error) {
        setError(result.error);
        return;
      }
      if (apiMode && result?.ok) trackStagingEvent('class_apply');
      setMessage(`Ứng tuyển thành công cho lớp ${selectedPost.subject} - ${selectedPost.grade}`);
      closeApplication();
      setActiveTab('my-proposals');
    } finally { setApplying(false); }
  };

  const mapReportApiError = (status) => {
    if ([404, 405, 501, 503].includes(status)) {
      return 'Chưa thể gửi báo cáo tin lớp. Bạn có thể mở Hỗ trợ & Kháng cáo để được trợ giúp.';
    }
    if ([401, 403].includes(status)) {
      return 'Phiên làm việc hoặc quyền gửi báo cáo chưa hợp lệ. Vui lòng đăng nhập lại.';
    }
    if ([400, 422].includes(status)) {
      return 'Báo cáo chưa hợp lệ. Hãy đóng và mở lại tin lớp trước khi gửi.';
    }
    return 'Không thể gửi báo cáo lúc này. Vui lòng thử lại hoặc chuyển sang Hỗ trợ & Kháng cáo.';
  };

  const report = async (event) => {
    event.preventDefault();
    if (apiMode) {
      if (reportSubmitting || !reportDetail || reportDetail.id !== reportId) return;
      setReportSubmitting(true);
      try {
        const { operationId, expectedRevision } = reportDetail;
        const res = await apiClient(`/api/classes/${encodeURIComponent(reportId)}/reports`, {
          method: 'POST',
          body: { operationId, expectedRevision },
        });
        if (res?.ok !== true) {
          const status = Number(res?.status || 0);
          if (status === 409) {
            setReportDetail(null);
            setReportError('Tin lớp đã thay đổi. Hãy đóng và mở lại để xem phiên bản mới.');
            return;
          }
          setReportUnavailable(![400, 401, 403, 422].includes(status));
          setReportError(mapReportApiError(status));
          return;
        }
        setReportedApiIds((prev) => (prev.includes(reportId) ? prev : [...prev, reportId]));
        setMessage('Đã gửi báo cáo tin lớp đến bộ phận kiểm duyệt.');
        closeReport();
        if (res.data?.state === 'hidden') await refresh();
        return;
      } catch {
        setReportUnavailable(true);
        setReportError(mapReportApiError(0));
        return;
      } finally { setReportSubmitting(false); }
    }
    if (!reportReason.trim()) {
      setReportUnavailable(false);
      setReportError('Vui lòng mô tả lý do báo cáo tin lớp.');
      return;
    }
    const result = reportSuspiciousClass({
      classPostId: reportPost.id,
      reason: reportReason.trim(),
    });
    if (result?.error) {
      setReportError(result.error);
      return;
    }
    setMessage(`Đã gửi báo cáo ${result.issueId} đến Admin.`);
    closeReport();
  };

  return (
    <TutorShell
      title="Tìm lớp mới"
      subtitle="Kết nối với học viên và phụ huynh theo lịch khóa 4 tuần gắn trực tiếp từng lớp."
    >
      <div className="tutor-find">
        <ScrollReveal variant="fade-up" delay={0.04}>
          <section className="tutor-find__hero" aria-label="Giới thiệu tìm lớp mới">
            <div className="tutor-find__hero-text">
              <div className="tutor-find__hero-kicker">
                <TNMIcon name="find_tutor" size={26} animated />
                <span>Đăng ký lớp của người học · Khóa 4 tuần</span>
              </div>
              <h2>Khám phá lớp học phù hợp với chuyên môn của bạn</h2>
              <p>
                {!classListError && <>{openPosts.length} tin lớp {apiMode ? 'trong trang hiện tại từ máy chủ' : 'đang mở tuyển gia sư'}.{' '}</>}
                Học phí và lịch học khóa 4 tuần gắn trực tiếp theo từng lớp do người học đăng.
              </p>
            </div>
            <div className="tutor-find__hero-badges">
              <div className="tutor-find__hero-badge">
                <TNMIcon name="schedule" size={34} animated decorative />
                <div>
                  <strong>100% Lịch gắn theo lớp</strong>
                  <span>Chu kỳ 4 tuần · Tự kết thúc</span>
                </div>
              </div>
              <div className="tutor-find__hero-badge">
                <TNMIcon name="fixed_price" size={34} animated decorative />
                <div>
                  <strong>Học phí cố định</strong>
                  <span>Minh bạch từng buổi</span>
                </div>
              </div>
            </div>
          </section>
        </ScrollReveal>

        <div
          className="tutor-find__tabs"
          role="tablist"
          aria-label="Bảng tin lớp và ứng tuyển"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'marketplace'}
            className={activeTab === 'marketplace' ? 'is-active' : ''}
            onClick={() => setActiveTab('marketplace')}
          >
            Bảng tin Lớp học Mới{!classListError && ` (${openPosts.length})`}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'my-proposals'}
            className={activeTab === 'my-proposals' ? 'is-active' : ''}
            onClick={() => setActiveTab('my-proposals')}
          >
            Đơn ứng tuyển của tôi
            {(!apiMode || (activeTab === 'my-proposals' && !applicationListError)) && ` (${myProposals.length})`}
          </button>
          <Link className="tutor-find__secondary tutor-find__tabs-link" to="/tutor/timetable">
            <CalendarDays size={16} />
            Thời khóa biểu của tôi
          </Link>
        </div>

        {message && (
          <p className="tutor-find__report-success" role="status">
            <CheckCircle2 size={18} />
            {message}
          </p>
        )}

        {activeTab === 'marketplace' ? (
          <>
            <ScrollReveal
              as="form"
              onSubmit={submitSearch}
              className="tutor-find__search-panel"
              aria-label="Bộ lọc tìm lớp"
            >
              <div className="tutor-find__search-bar">
                <label className="tutor-find__search-field tutor-find__search-field--query">
                  <span>Tìm lớp học</span>
                  <div className="tutor-find__search">
                    <Search size={18} />
                    <input
                      type="search"
                      aria-label="Tìm lớp học"
                      placeholder="Nhập môn học, cấp học hoặc khu vực..."
                      value={query}
                      onChange={(event) => setQuery(event.target.value)}
                    />
                  </div>
                </label>
                <label className="tutor-find__search-field">
                  <span>Môn học</span>
                  <select
                    aria-label="Môn học"
                    value={
                      selectedSubjects.length === 1 ? selectedSubjects[0] : ''
                    }
                    onChange={(event) => {
                      setCategory('all');
                      setSelectedSubjects(
                        event.target.value ? [event.target.value] : [],
                      );
                    }}
                  >
                    <option value="">Tất cả môn học</option>
                    {subjectChoices.map(({ value, label }) => (
                      <option key={value} value={value}>
                        {label}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="tutor-find__search-field">
                  <span>Cấp học</span>
                  <select
                    aria-label="Cấp học"
                    value={grade}
                    onChange={(event) => setGrade(event.target.value)}
                  >
                    <option value="">Tất cả cấp học</option>
                    {gradeChoices.map(({ value, label }) => (
                      <option key={value} value={value}>
                        {label}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="tutor-find__search-field">
                  <span>Hình thức</span>
                  <select
                    aria-label="Hình thức"
                    value={format}
                    onChange={(event) => setFormat(event.target.value)}
                  >
                    <option value="">Tất cả hình thức</option>
                    <option value="offline">Trực tiếp</option>
                    <option value="online">Trực tuyến</option>
                  </select>
                </label>
                <label className="tutor-find__search-field">
                  <span>Học phí tối đa / buổi</span>
                  <select
                    aria-label="Học phí tối đa / buổi"
                    value={maxFee}
                    onChange={(event) => {
                      const value = Number(event.target.value);
                      setMaxFee(value);
                      setMinFee(Math.min(minFee, value));
                    }}
                  >
                    {[100000, 150000, 200000, 300000, 500000].map((value) => (
                      <option key={value} value={value}>
                        {feeLabel(value)}
                      </option>
                    ))}
                  </select>
                </label>
                <Button type="submit" className="tutor-find__search-submit">
                  <Search size={17} /> Tìm kiếm
                </Button>
              </div>

              <details className="tutor-find__advanced">
                <summary>Bộ lọc nâng cao · Chọn nhiều môn và khu vực</summary>
                <div className="tutor-find__advanced-body">
                  <fieldset>
                    <legend>Môn học · Có thể chọn nhiều</legend>
                    {subjectChoices.map(({ value, label }) => (
                      <label key={value}>
                        <input
                          type="checkbox"
                          checked={selectedSubjects.includes(value)}
                          onChange={() => {
                            setCategory('all');
                            setSelectedSubjects((current) =>
                              current.includes(value)
                                ? current.filter((item) => item !== value)
                                : [...current, value],
                            );
                          }}
                        />
                        <span>{label}</span>
                      </label>
                    ))}
                  </fieldset>
                  <fieldset>
                    <legend>Khu vực · Có thể chọn nhiều</legend>
                    {areaChoices.map((area) => (
                      <label key={area}>
                        <input
                          type="checkbox"
                          checked={selectedAreas.includes(area)}
                          onChange={() =>
                            setSelectedAreas((current) =>
                              current.includes(area)
                                ? current.filter((item) => item !== area)
                                : [...current, area],
                            )
                          }
                        />
                        <span>{area}</span>
                      </label>
                    ))}
                  </fieldset>
                  <div className="tutor-find__advanced-extra">
                    <label className="tutor-find__min-fee">
                      <span>Học phí tối thiểu: {feeLabel(minFee)}</span>
                      <input
                        type="range"
                        aria-label="Học phí tối thiểu"
                        aria-valuetext={`${feeLabel(minFee)} mỗi buổi`}
                        min={feeBounds.min}
                        max={maxFee}
                        step={feeBounds.step}
                        value={minFee}
                        onChange={(event) =>
                          setMinFee(Number(event.target.value))
                        }
                      />
                    </label>
                    <label className="tutor-find__address-field">
                      <span>Tìm theo địa chỉ cụ thể</span>
                      <input
                        type="search"
                        value={addressQuery}
                        disabled={apiMode}
                        onChange={(event) => setAddressQuery(event.target.value)}
                        placeholder="Số nhà, đường, phường/xã..."
                        aria-label="Tìm lớp theo địa chỉ cụ thể"
                      />
                      {apiMode && (
                        <small>
                          HERE tính khoảng cách từ địa chỉ gốc trong hồ sơ của bạn. Địa chỉ Learner được giữ riêng tư.
                        </small>
                      )}
                    </label>
                    {apiMode && (
                      <label className="tutor-find__distance-field">
                        <span>Bán kính di chuyển</span>
                        <select
                          value={maxDistanceKm}
                          disabled={format === 'online'}
                          onChange={(e) => setMaxDistanceKm(e.target.value)}
                        >
                          <option value="">Không giới hạn</option>
                          {[2, 5, 10, 20, 50, 100, 200].map((km) => (
                            <option key={km} value={km}>
                              {km} km
                            </option>
                          ))}
                        </select>
                      </label>
                    )}
                  </div>
                </div>
              </details>

              <div className="tutor-find__filter-foot">
                <span>
                  <MapPin size={15} />
                  Lọc bán kính chưa khả dụng: chưa có dữ liệu tọa độ được xác
                  minh.
                </span>
                <button type="button" onClick={resetFilters}>
                  Xóa bộ lọc
                </button>
              </div>
            </ScrollReveal>

            {/* Category Pills Rail — mirrored 1:1 from LearnerSearch */}
            <ScrollReveal variant="fade-up" delay={0.1}>
              <div
                className="tutor-find__category-rail"
                role="region"
                aria-label="Danh mục môn học"
              >
                <div className="tutor-find__category-track">
                  {canonicalCategoryPills.map((cat) => {
                    const isSelected = category === cat.id;
                    return (
                      <button
                        key={cat.id}
                        type="button"
                        className={`tutor-find__category-pill ${isSelected ? 'is-selected' : ''}`}
                        onClick={() => selectCategoryPill(cat.id)}
                        aria-pressed={isSelected}
                      >
                        <TNMIcon
                          name={cat.iconName || 'find_tutor'}
                          size={28}
                          animated={isSelected}
                        />
                        <span>{cat.name}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </ScrollReveal>

            <div className="tutor-find__result-heading">
              <h2>
                Lớp học đang tuyển gia sư{' '}
                {!classListError && <span>
                  {filteredPosts.length} lớp
                  {apiMode ? ' trong trang hiện tại' : ''}
                </span>}
              </h2>
              <label>
                Sắp xếp
                <select
                  value={sort}
                  onChange={(event) => setSort(event.target.value)}
                >
                  <option value="newest">Mới nhất</option>
                  {apiMode && (
                    <option value="distance">Khoảng cách gần nhất</option>
                  )}
                  <option value="fee">Học phí cao nhất</option>
                </select>
              </label>
            </div>

            <StaggerGroup
              as="section"
              className="tutor-find__list tutor-find__grid"
              aria-label="Danh sách lớp học mở"
            >
              {filteredPosts.map((post) => {
                const fee = fixedFee(post);
                const applied = apiMode ? post.viewerHasActiveApplication : proposals.some(
                  (proposal) =>
                    proposal.classPostId === post.id &&
                    proposal.tutorId === currentTutorId &&
                    proposal.status !== 'withdrawn',
                );
                const reported =
                  reportedApiIds.includes(post.id) ||
                  issues.some(
                    (issue) =>
                      issue.relatedClassPostId === post.id &&
                      issue.reporterId === currentTutorId &&
                      ['new', 'in_progress'].includes(issue.status),
                  );
                const iconName = getSubjectIconName(post.subject);
                const isOnline = ['online', 'Online'].includes(post.format);
                const sessionsCount = fourWeekSessionsCount(post);
                const learnerDisplay = post.learnerName || 'Chưa có tên';
                const areaDisplay =
                  post.districtLabel || post.location || 'Toàn quốc';

                return (
                  <StaggerItem
                    as="article"
                    className="tutor-find__class"
                    key={post.id}
                  >
                    <div className="tutor-find__card-person">
                      <Avatar
                        initials={
                          post.learnerInitials || getInitials(learnerDisplay)
                        }
                        name={learnerDisplay}
                        tone="coral"
                        size="md"
                      />
                      <div className="tutor-find__person-info">
                        <strong className="tutor-find__learner">
                          {learnerDisplay}
                        </strong>
                        <p className="tutor-find__learner-sub">
                          {post.grade || 'Chưa rõ cấp'} · {areaDisplay}
                        </p>
                      </div>
                      <small className="tutor-find__code">Mã #{post.id}</small>
                    </div>

                    <div className="tutor-find__pills">
                      <span className="tutor-find__subject">
                        <TNMIcon name={iconName} size={18} animated />
                        {post.subject}
                      </span>
                      <span
                        className={`tutor-find__format-pill ${
                          isOnline ? 'is-online' : 'is-inperson'
                        }`}
                      >
                        {isOnline ? 'Trực tuyến' : 'Trực tiếp'}
                      </span>
                      <span className="tutor-find__applicants-pill">
                        <Users size={13} />
                        {post.proposalCount || 0} đã ứng tuyển
                      </span>
                    </div>

                    <h3>
                      {post.subject} – {post.grade}
                    </h3>

                    <div className="tutor-find__schedule-box">
                      <CalendarDays size={16} />
                      <div>
                        <strong>Lịch khóa 4 tuần:</strong>{' '}
                        {post.scheduleDesc || 'Chưa có lịch học'} ·{' '}
                        {sessionsCount} buổi / 4 tuần
                      </div>
                    </div>

                    {(post.address || isOnline) && (
                      <p className="tutor-find__address">
                        <MapPin size={14} />
                        <span>{post.address || 'Học trực tuyến'}</span>
                      </p>
                    )}

                    <p className="tutor-find__goal">
                      {post.learningGoal || 'Chưa có mục tiêu học tập.'}
                    </p>

                    <div className="tutor-find__price">
                      {apiMode && (
                        <span className="tutor-find__distance">
                          {distanceLabel(post, isOnline)}
                        </span>
                      )}
                      <span>Học phí cố định</span>
                      <strong>
                        {fee === null
                          ? 'Chưa có học phí cố định'
                          : feeLabel(fee)}
                        <small>{fee !== null && '/ buổi'}</small>
                      </strong>
                    </div>

                    <div className="tutor-find__class-actions">
                      <button
                        className="tutor-find__secondary"
                        type="button"
                        disabled={reported}
                        onClick={() => {
                          if (reportSubmitting) return;
                          setReportPost(post);
                          setReportReason('');
                          setReportError('');
                          setReportUnavailable(false);
                          setReportDetail(null);
                        }}
                      >
                        <ShieldAlert size={15} />
                        {reported ? 'Đã gửi báo cáo' : 'Báo cáo tin đáng ngờ'}
                      </button>
                      <button
                        type="button"
                        className="tutor-find__primary"
                        disabled={applied || fee === null}
                        onClick={() => openApplication(post)}
                      >
                        {applied
                          ? 'Đã nộp đơn ứng tuyển'
                          : 'Ứng tuyển nhận lớp'}
                        <Send size={15} />
                      </button>
                    </div>

                    <small className="tutor-find__posted">
                      Đăng lúc: {shortDate(post.createdAt)}
                      {fee === null &&
                        ' · Tin cũ cần bổ sung học phí cố định trước khi ứng tuyển.'}
                    </small>
                  </StaggerItem>
                );
              })}
            </StaggerGroup>

            {apiMode && submittedQuery && !classListError && (
              <nav aria-label="Phân trang lớp học">
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={page <= 1}
                  onClick={() => changePage(page - 1)}
                >
                  Trang trước
                </Button>
                <span> Trang {listMeta.classes?.page || page} </span>
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={!listMeta.classes?.hasMore}
                  onClick={() => changePage(page + 1)}
                >
                  Trang sau
                </Button>
              </nav>
            )}

            {classListError ? (
              <div className="tutor-find__empty">
                <p role="alert">
                  {classListError.message || 'Không tải được danh sách lớp.'}
                  {classListError.requestId && ` Mã yêu cầu: ${classListError.requestId}`}
                </p>
                <Button type="button" variant="secondary" disabled={loading} onClick={() => refresh()}>
                  Thử lại
                </Button>
              </div>
            ) : !filteredPosts.length && (
              <div className="tutor-find__empty">
                <TNMIcon
                  name="empty_search"
                  size={80}
                  animated
                  style={{ margin: '0 auto 0.75rem' }}
                />
                <h3>
                  {apiMode && !submittedQuery
                    ? 'Bạn chưa thiết lập bộ lọc lớp học'
                    : 'Chưa có lớp phù hợp với bộ lọc'}
                </h3>
                <p>Thử điều chỉnh môn học, cấp học hoặc học phí.</p>
                <Button variant="secondary" onClick={resetFilters}>
                  Đặt lại bộ lọc
                </Button>
              </div>
            )}

            <ScrollReveal as="section" className="tutor-find__safety">
              <span className="tutor-find__eyebrow">An toàn giảng dạy</span>
              <h2>An tâm giảng dạy cùng TutorNearMe</h2>
              <StaggerGroup
                as="div"
                className="tutor-find__safety-grid"
              >
                <StaggerItem as="article">
                  <TNMIcon name="trusted_support" size={36} animated />
                  <h3>Không chuyển phí giữ chỗ</h3>
                  <p>
                    Không chuyển tiền nhận lớp ngoài ứng dụng. Báo cáo ngay tin
                    đăng đáng ngờ.
                  </p>
                </StaggerItem>
                <StaggerItem as="article">
                  <TNMIcon name="schedule" size={36} animated />
                  <h3>Lịch khóa 4 tuần & học phí rõ ràng</h3>
                  <p>
                    Đọc kỹ lịch 4 tuần gắn trực tiếp theo lớp và học phí cố định
                    trước khi ứng tuyển. Không thương lượng giá hoặc lịch.
                  </p>
                </StaggerItem>
                <StaggerItem as="article">
                  <TNMIcon
                    name="id_verified"
                    size={36}
                    animated
                    confirmed={true}
                  />
                  <h3>Dữ liệu minh bạch</h3>
                  <p>
                    {apiMode
                      ? 'Dữ liệu từ backend local. Thanh toán, định vị và ký quỹ chưa được hỗ trợ; tiền thử nghiệm không có giá trị thực.'
                      : 'Đây là giao diện demo. Không có thanh toán, định vị hoặc bảo đảm ký quỹ thực tế.'}
                  </p>
                </StaggerItem>
              </StaggerGroup>
            </ScrollReveal>
          </>
        ) : (
          <StaggerGroup
            as="section"
            aria-label="Đơn ứng tuyển của tôi"
            className="tutor-find__proposals"
          >
            <h2>
              Quản lý hồ sơ ứng tuyển
              {!applicationListError && ` (${myProposals.length}${apiMode ? ' trong trang hiện tại' : ''})`}
            </h2>
            {applicationListError && <ApplicationListError {...applicationListError} retry={() => refresh()} />}
            <div className="tutor-find__proposals-grid">
              {myProposals.map((proposal) => {
                const post = classPosts.find(
                  (item) => item.id === proposal.classPostId,
                );
                const sessionsCount = post ? fourWeekSessionsCount(post) : 8;
                return (
                  <StaggerItem
                    as="article"
                    key={proposal.id}
                    className="my-proposal-card"
                  >
                      <div className="tutor-find__card-top">
                      <small>Mã #{proposal.id}</small>
                      <Badge
                        tone={
                          proposal.status === 'pending'
                            ? 'warning'
                            : proposal.status === 'matched' ||
                                proposal.status === 'selected'
                              ? 'success'
                              : 'neutral'
                        }
                      >
                        {proposal.status === 'withdrawn'
                          ? 'Đã rút đơn'
                          : proposal.status === 'pending'
                            ? 'Đang chờ phụ huynh phản hồi'
                            : proposal.status === 'matched'
                              ? 'Đã ghép lớp thành công'
                              : proposal.status === 'selected'
                                ? 'Được chọn'
                                : 'Chưa phù hợp'}
                      </Badge>
                    </div>
                    <h3>
                      {post?.subject || 'Lớp học'} –{' '}
                      {post?.grade || 'Chưa có cấp học'}
                    </h3>
                    <p className="tutor-find__proposal-meta">
                      {post?.learnerName || 'Chưa có người học'}
                      {post?.address ? ` · ${post.address}` : ''}
                    </p>
                    {post?.scheduleDesc && (
                      <div className="tutor-find__schedule-box">
                        <CalendarDays size={15} />
                        <div>
                          <strong>Khóa 4 tuần:</strong> {post.scheduleDesc} ·{' '}
                          {sessionsCount} buổi
                        </div>
                      </div>
                    )}
                    <div className="tutor-find__price">
                      <span>Học phí cố định</span>
                      <strong>
                        {feeLabel(
                          apiMode
                            ? proposal.proposed_fee_minor
                            : proposal.proposedFee,
                        )}
                        <small>/ buổi</small>
                      </strong>
                    </div>
                    {proposal.coverNote?.trim() && <blockquote>{proposal.coverNote}</blockquote>}
                    {proposal.status === 'pending' && (
                      <Button
                        variant="secondary"
                        onClick={async () => {
                          const result = await withdrawProposal(proposal.id);
                          setMessage(
                            result?.error || 'Đã rút đơn ứng tuyển.',
                          );
                        }}
                      >
                        Rút đơn ứng tuyển
                      </Button>
                    )}
                  </StaggerItem>
                );
              })}
            </div>
            {apiMode && (
              <nav aria-label="Phân trang ứng tuyển">
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={applicationPage <= 1}
                  onClick={() =>
                    setApplicationPage((current) => current - 1)
                  }
                >
                  Trang trước
                </Button>
                <span>
                  {' '}
                  Trang {listMeta.applications?.page || applicationPage}{' '}
                </span>
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={!listMeta.applications?.hasMore}
                  onClick={() =>
                    setApplicationPage((current) => current + 1)
                  }
                >
                  Trang sau
                </Button>
              </nav>
            )}
            {!applicationListError && !myProposals.length && (
              <div className="tutor-find__empty">
                <TNMIcon
                  name="no_applications"
                  size={80}
                  animated
                  style={{ margin: '0 auto 0.75rem' }}
                />
                <h3>Bạn chưa nộp đơn ứng tuyển nào</h3>
                <Button onClick={() => setActiveTab('marketplace')}>
                  Xem bảng tin lớp học mới
                </Button>
              </div>
            )}
          </StaggerGroup>
        )}
      </div>

      {reportPost && (
        <div className="bidding-modal-scrim" onClick={closeReport}>
          <section
            className="bidding-modal-panel tutor-find__report-dialog"
            ref={reportRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="class-report-title"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="tutor-find__report-heading">
              <div
                style={{ display: 'flex', alignItems: 'center', gap: '0.65rem' }}
              >
                <TNMIcon name="finance_dispute" size={28} animated />
                <h2 id="class-report-title" style={{ margin: 0 }}>
                  Báo cáo tin lớp đáng ngờ
                </h2>
              </div>
              <button
                className="icon-button"
                type="button"
                aria-label="Đóng báo cáo"
                onClick={closeReport}
              >
                <X size={20} />
              </button>
            </div>
            {apiMode ? <>
              {reportDetail && <div><strong>{reportDetail.title}</strong><p>{reportDetail.goal}</p></div>}
              {!reportDetail && !reportError && <p role="status">Đang tải nội dung tin lớp…</p>}
              <p>Báo cáo được gửi đến bộ phận kiểm duyệt cùng nội dung tin đang hiển thị.</p>
            </> : <p>{reportPost.subject} – {reportPost.grade}</p>}
            <form onSubmit={report} noValidate>
              {!apiMode && <>
              <label htmlFor="class-report-reason">Lý do báo cáo *</label>
              <textarea
                id="class-report-reason"
                rows={5}
                maxLength={2000}
                value={reportReason}
                onChange={(event) => {
                  setReportReason(event.target.value);
                  setReportError('');
                  setReportUnavailable(false);
                }}
                aria-invalid={Boolean(reportError)}
                aria-describedby={
                  reportError ? 'class-report-error' : undefined
                }
              />
              </>}
              {reportError && (
                <div id="class-report-error" role="alert">
                  <p style={{ margin: 0 }}>{reportError}</p>
                  {reportUnavailable && (
                    <Link
                      to={apiMode ? '/appeals' : `/appeals?source=class_report&targetType=class_post&targetId=${encodeURIComponent(reportPost.id)}&title=${encodeURIComponent(reportPost.subject || reportPost.title || '')}&reason=${encodeURIComponent(reportReason.trim())}`}
                      className="tutor-find__secondary"
                      style={{ marginTop: '8px', display: 'inline-flex' }}
                    >
                      Mở Hỗ trợ &amp; Kháng cáo
                    </Link>
                  )}
                </div>
              )}
              <div className="tutor-find__report-actions">
                <Button variant="secondary" onClick={closeReport}>
                  Hủy
                </Button>
                <Button type="submit" disabled={apiMode && (!reportDetail || reportSubmitting)}>
                  <Send size={16} />
                  Gửi báo cáo
                </Button>
              </div>
            </form>
          </section>
        </div>
      )}

      {selectedPost && (
        <div className="bidding-modal-scrim" onClick={closeApplication}>
          <section
            className="bidding-modal-panel"
            ref={applicationRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="bid-modal-title"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="tutor-find__report-heading">
              <div
                style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}
              >
                <TNMIcon name="application_submit" size={36} animated />
                <div>
                  <span className="tutor-find__eyebrow">ỨNG TUYỂN NHẬN LỚP</span>
                  <h2 id="bid-modal-title">
                    {selectedPost.subject} – {selectedPost.grade}
                  </h2>
                </div>
              </div>
              <button
                className="icon-button"
                type="button"
                aria-label="Đóng bảng ứng tuyển"
                onClick={closeApplication}
              >
                <X size={20} />
              </button>
            </div>
            <p>
              Phụ huynh: {selectedPost.learnerName}
              {selectedPost.address ? ` · ${selectedPost.address}` : ''}
            </p>
            <div className="tutor-find__price">
              <span>Học phí cố định của lớp</span>
              <strong>{feeLabel(fixedFee(selectedPost))} / buổi</strong>
            </div>
            <p>
              Lịch khóa 4 tuần: {selectedPost.scheduleDesc || 'Chưa có lịch cụ thể'} (
              {fourWeekSessionsCount(selectedPost)} buổi). Lịch học gắn trực tiếp theo lớp khi
              phụ huynh chấp nhận và tự kết thúc khi học đủ số buổi.
            </p>
            <form onSubmit={apply}>
              <label htmlFor="bidding-note">
                Lời nhắn gửi phụ huynh & Giới thiệu phương pháp dạy *
              </label>
              <textarea
                id="bidding-note"
                rows={4}
                maxLength={2000}
                value={coverNote}
                required
                onChange={(event) => setCoverNote(event.target.value)}
              />
              {error && <div role="alert">
                <p>{error}</p>
                {restricted && <Link to="/appeals">Gửi kháng cáo</Link>}
              </div>}
              <div className="tutor-find__report-actions">
                <Button variant="secondary" onClick={closeApplication}>
                  Hủy
                </Button>
                <Button type="submit" disabled={applying || restricted}>
                  <Send size={16} />
                  Gửi hồ sơ ứng tuyển
                </Button>
              </div>
            </form>
          </section>
        </div>
      )}
    </TutorShell>
  );
}
