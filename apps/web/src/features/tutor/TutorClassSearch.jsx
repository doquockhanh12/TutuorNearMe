import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  BookOpen,
  CalendarDays,
  CheckCircle2,
  MapPin,
  Search,
  Send,
  ShieldAlert,
  Users,
  X,
  Filter,
} from 'lucide-react';
import Button from '../../components/Button.jsx';
import Badge from '../../components/Badge.jsx';
import { TutorShell } from './TutorPages.jsx';
import useTutorWorkspace from './TutorWorkspaceState.jsx';
import useDemoAuth from '../auth/DemoAuthContext.jsx';
import { feeBounds, formatFee } from '../../data/tutorClassSearch.js';
import useDialogFocus from '../../hooks/useDialogFocus.js';
import { isApiMode } from '../../api/mode.js';
import { classSearchQuery } from '../../api/search-query.js';
import { distanceLabel } from '../../api/distance.js';
import { tutorMoney } from '../../api/tutor.js';
import TNMIcon from '../../design-system/TNMIcon.jsx';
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
    listMeta = {},
  } = useTutorWorkspace();
  const apiMode = isApiMode();
  const [page, setPage] = useState(1);
  const [applicationPage, setApplicationPage] = useState(1);
  const [submittedQuery, setSubmittedQuery] = useState(null);
  const currentTutorId = user?.id || tutorId;
  const [searchParams, setSearchParams] = useSearchParams();
  const activeTab =
    searchParams.get('tab') === 'applications' ? 'my-proposals' : 'marketplace';
  const setActiveTab = (tab) =>
    setSearchParams(tab === 'my-proposals' ? { tab: 'applications' } : {});
  const [query, setQuery] = useState('');
  const [selectedSubjects, setSelectedSubjects] = useState([]);
  const [addressQuery, setAddressQuery] = useState('');
  const [maxDistanceKm, setMaxDistanceKm] = useState('');
  const [minFee, setMinFee] = useState(feeBounds.min);
  const [grade, setGrade] = useState('');
  const [format, setFormat] = useState('');
  const [maxFee, setMaxFee] = useState(feeBounds.max);
  const [sort, setSort] = useState('newest');
  const [selectedPost, setSelectedPost] = useState(null);
  const [coverNote, setCoverNote] = useState('');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [reportPost, setReportPost] = useState(null);
  const [reportReason, setReportReason] = useState('');
  const [reportError, setReportError] = useState('');

  const closeApplication = () => {
    setSelectedPost(null);
    setError('');
  };
  const closeReport = () => {
    setReportPost(null);
    setReportError('');
  };
  const applicationRef = useDialogFocus(
    closeApplication,
    Boolean(selectedPost),
  );
  const reportRef = useDialogFocus(closeReport, Boolean(reportPost));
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

  const submitSearch = (event) => {
    event.preventDefault();
    if (!apiMode) return;
    const nextQuery = classSearchQuery(
      {
        query,
        selectedSubjects,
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

  useEffect(() => {
    if (apiMode && activeTab === 'my-proposals')
      setListQuery('applications', { page: applicationPage, limit: 20 });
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
            `${post.subject} ${post.grade} ${post.learningGoal || ''} ${post.location || ''}`.toLocaleLowerCase(
              'vi',
            );
          return (
            (!query || text.includes(query.trim().toLocaleLowerCase('vi'))) &&
            (!selectedSubjects.length ||
              selectedSubjects.includes(post.subject)) &&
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
    setSelectedSubjects([]);
    setAddressQuery('');
    setMaxDistanceKm('');
    setMinFee(feeBounds.min);
    setGrade('');
    setFormat('');
    setMaxFee(feeBounds.max);
  };

  const openApplication = (post) => {
    setSelectedPost(post);
    setError('');
    setCoverNote(
      `Chào phụ huynh, tôi là ${user?.fullName || 'gia sư'}. Tôi mong được đồng hành cùng học viên môn ${post.subject}.`,
    );
  };

  const apply = async (event) => {
    event.preventDefault();
    const fee = fixedFee(selectedPost);
    if (fee === null || !coverNote.trim()) {
      setError('Vui lòng kiểm tra học phí cố định và viết lời giới thiệu.');
      return;
    }
    const result = await submitProposal({
      classPostId: selectedPost.id,
      ...(apiMode ? {} : { proposedFee: fee }),
      coverNote: coverNote.trim(),
    });
    if (result?.error) {
      setError(result.error);
      return;
    }
    setMessage(
      `Ứng tuyển thành công cho lớp ${selectedPost.subject} - ${selectedPost.grade}!`,
    );
    closeApplication();
    setActiveTab('my-proposals');
  };

  const report = (event) => {
    event.preventDefault();
    if (!reportReason.trim()) {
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
    setMessage(`Đã gửi báo cáo ${result.issueId} đến Admin trong bản demo.`);
    closeReport();
  };

  return (
    <TutorShell
      title="Tìm lớp mới"
      subtitle="Kết nối với học viên và phụ huynh có nhu cầu học tập phù hợp."
    >
      <div className="tutor-find">
        <section className="tutor-find__hero">
          <div style={{ display: 'flex', alignItems: 'center', gap: '1.25rem' }}>
            <TNMIcon name="find_tutor" size={54} />
            <div>
              <span className="tutor-find__eyebrow">CƠ HỘI GIẢNG DẠY</span>
              <h2>Khám phá lớp học phù hợp với bạn</h2>
              <p>
                {openPosts.length} tin lớp{' '}
                {apiMode ? 'trong trang hiện tại từ máy chủ' : 'trong dữ liệu demo'}. Học
                phí và lịch học do người tạo lớp quyết định.
              </p>
            </div>
          </div>
          <Link className="tutor-find__secondary" to="/tutor/timetable">
            <CalendarDays size={17} />
            Lịch dạy của tôi
          </Link>
        </section>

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
            Bảng tin Lớp học Mới ({openPosts.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'my-proposals'}
            className={activeTab === 'my-proposals' ? 'is-active' : ''}
            onClick={() => setActiveTab('my-proposals')}
          >
            Đơn ứng tuyển của tôi ({myProposals.length})
          </button>
        </div>

        {message && (
          <p className="tutor-find__report-success" role="status">
            <CheckCircle2 size={18} />
            {message}
          </p>
        )}

        {activeTab === 'marketplace' ? (
          <>
            <form
              onSubmit={submitSearch}
              className="tutor-find__search-panel"
              aria-label="Bộ lọc tìm lớp"
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.75rem' }}>
                <TNMIcon name="search_filters" size={22} />
                <strong style={{ fontSize: '1rem', color: 'var(--on-surface)' }}>Bộ lọc tìm kiếm lớp học</strong>
              </div>
              <label className="tutor-find__search">
                <Search size={20} />
                <input
                  type="search"
                  aria-label="Tìm lớp học"
                  placeholder="Nhập môn học hoặc cấp học..."
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                />
              </label>

              <div className="tutor-find__filter-grid">
                <label>
                  Môn học
                  <select
                    aria-label="Môn học"
                    value={
                      selectedSubjects.length === 1 ? selectedSubjects[0] : ''
                    }
                    onChange={(event) =>
                      setSelectedSubjects(
                        event.target.value ? [event.target.value] : [],
                      )
                    }
                  >
                    <option value="">Tất cả môn học</option>
                    {subjectChoices.map(({ value, label }) => (
                      <option key={value} value={value}>
                        {label}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Cấp học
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
                <label>
                  Hình thức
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
                <label>
                  Học phí tối đa / buổi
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
              </div>

              <details className="tutor-find__advanced">
                <summary>Bộ lọc nâng cao · Môn học và địa chỉ cụ thể</summary>
                <div>
                  <fieldset>
                    <legend>Môn học · Có thể chọn nhiều</legend>
                    {subjectChoices.map(({ value, label }) => (
                      <label key={value}>
                        <input
                          type="checkbox"
                          checked={selectedSubjects.includes(value)}
                          onChange={() =>
                            setSelectedSubjects((current) =>
                              current.includes(value)
                                ? current.filter((item) => item !== value)
                                : [...current, value],
                            )
                          }
                        />
                        {label}
                      </label>
                    ))}
                  </fieldset>
                  <fieldset>
                    <legend>Địa chỉ học cụ thể</legend>
                    <label>
                      <span>Nhập địa chỉ để tìm lớp</span>
                      <input
                        type="search"
                        value={addressQuery}
                        disabled={apiMode}
                        onChange={(event) => setAddressQuery(event.target.value)}
                        placeholder="Số nhà, đường, phường/xã, tỉnh/thành phố"
                        aria-label="Tìm lớp theo địa chỉ cụ thể"
                      />
                      {apiMode && (
                        <small>
                          HERE tính khoảng cách đường đi từ địa chỉ gốc trong hồ sơ
                          của bạn. Địa chỉ Learner được giữ riêng tư.
                        </small>
                      )}
                    </label>
                  </fieldset>
                  {apiMode && (
                    <label>
                      Bán kính di chuyển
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
                  <label className="tutor-find__min-fee">
                    Học phí tối thiểu: {feeLabel(minFee)}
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
              <Button type="submit">
                <Search size={17} /> Tìm kiếm
              </Button>
            </form>

            <div className="tutor-find__result-heading">
              <h2>
                Lớp học đang tuyển gia sư{' '}
                <span>
                  {filteredPosts.length} lớp
                  {apiMode ? ' trong trang hiện tại' : ''}
                </span>
              </h2>
              <label>
                Sắp xếp
                <select
                  value={sort}
                  onChange={(event) => setSort(event.target.value)}
                >
                  <option value="newest">Mới nhất</option>
                  {apiMode && <option value="distance">Khoảng cách gần nhất</option>}
                  <option value="fee">Học phí cao nhất</option>
                </select>
              </label>
            </div>

            <section
              className="tutor-find__list"
              aria-label="Danh sách lớp học mở"
            >
              {filteredPosts.map((post) => {
                const fee = fixedFee(post);
                const applied = proposals.some(
                  (proposal) =>
                    proposal.classPostId === post.id &&
                    proposal.tutorId === currentTutorId &&
                    proposal.status !== 'withdrawn',
                );
                const reported = issues.some(
                  (issue) =>
                    issue.relatedClassPostId === post.id &&
                    issue.reporterId === currentTutorId &&
                    ['new', 'in_progress'].includes(issue.status),
                );
                const iconName = getSubjectIconName(post.subject);

                return (
                  <article className="tutor-find__class" key={post.id}>
                    <div className="tutor-find__card-top">
                      <span className="tutor-find__subject">
                        <TNMIcon name={iconName} size={18} />
                        {post.subject}
                      </span>
                      <small>Mã #{post.id}</small>
                    </div>
                    <h3>
                      {post.subject} – {post.grade}
                    </h3>
                    <p className="tutor-find__learner">
                      Học viên: {post.learnerName || 'Chưa có tên'}
                    </p>
                    <div className="tutor-find__class-meta">
                      {(post.address ||
                        ['online', 'Online'].includes(post.format)) && (
                        <span>
                          <MapPin size={15} />
                          {post.address || 'Trực tuyến'}
                        </span>
                      )}
                      <span>
                        <CalendarDays size={15} />
                        {post.scheduleDesc || 'Chưa có lịch học'}
                      </span>
                      <span>
                        <Users size={15} />
                        {post.proposalCount || 0} đã ứng tuyển
                      </span>
                      <span>
                        {['online', 'Online'].includes(post.format)
                          ? 'Trực tuyến'
                          : 'Trực tiếp'}
                      </span>
                    </div>
                    <div className="tutor-find__price">
                      {apiMode && (
                        <span>
                          {distanceLabel(
                            post,
                            ['online', 'Online'].includes(post.format),
                          )}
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
                    <p className="tutor-find__goal">
                      {post.learningGoal || 'Chưa có mục tiêu học tập.'}
                    </p>
                    <div className="tutor-find__class-actions">
                      <button
                        className="tutor-find__secondary"
                        type="button"
                        disabled={reported || isApiMode()}
                        onClick={() => {
                          setReportPost(post);
                          setReportReason('');
                          setReportError('');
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
                  </article>
                );
              })}
            </section>

            {apiMode && submittedQuery && (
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

            {!filteredPosts.length && (
              <div className="tutor-find__empty">
                <TNMIcon name="empty_search" size={64} style={{ margin: '0 auto 0.5rem' }} />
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

            <section className="tutor-find__safety">
              <span className="tutor-find__eyebrow">AN TOÀN GIẢNG DẠY</span>
              <h2>An tâm giảng dạy cùng TutorNearMe</h2>
              <div>
                <article>
                  <ShieldAlert />
                  <h3>Không chuyển phí giữ chỗ</h3>
                  <p>
                    Không chuyển tiền nhận lớp ngoài ứng dụng. Báo cáo ngay tin
                    đăng đáng ngờ.
                  </p>
                </article>
                <article>
                  <CalendarDays />
                  <h3>Lịch và học phí rõ ràng</h3>
                  <p>
                    Đọc kỹ thời gian và học phí cố định trước khi ứng tuyển.
                    Không thương lượng giá hoặc lịch.
                  </p>
                </article>
                <article>
                  <CheckCircle2 />
                  <h3>Dữ liệu minh bạch</h3>
                  <p>
                    {apiMode
                      ? 'Dữ liệu từ backend local. Thanh toán, định vị và ký quỹ chưa được hỗ trợ; tiền thử nghiệm không có giá trị thực.'
                      : 'Đây là giao diện demo. Không có thanh toán, định vị hoặc bảo đảm ký quỹ thực tế.'}
                  </p>
                </article>
              </div>
            </section>
          </>
        ) : (
          <section
            aria-label="Đơn ứng tuyển của tôi"
            className="tutor-find__proposals"
          >
            <h2>
              Quản lý hồ sơ ứng tuyển ({myProposals.length}
              {apiMode ? ' trong trang hiện tại' : ''})
            </h2>
            {myProposals.map((proposal) => {
              const post = classPosts.find(
                (item) => item.id === proposal.classPostId,
              );
              return (
                <article key={proposal.id} className="my-proposal-card">
                  <div className="tutor-find__card-top">
                    <small>MÃ ĐƠN: #{proposal.id}</small>
                    <Badge
                      tone={
                        proposal.status === 'pending' ? 'warning' : 'neutral'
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
                  <p>
                    {post?.learnerName || 'Chưa có người học'}
                    {post?.address ? ` · ${post.address}` : ''}
                  </p>
                  <strong>
                    {feeLabel(
                      apiMode
                        ? proposal.proposed_fee_minor
                        : proposal.proposedFee,
                    )}{' '}
                    / buổi
                  </strong>
                  <blockquote>{proposal.coverNote}</blockquote>
                  {proposal.status === 'pending' && (
                    <Button
                      variant="secondary"
                      onClick={async () => {
                        const result = await withdrawProposal(proposal.id);
                        setMessage(result?.error || 'Đã rút đơn ứng tuyển.');
                      }}
                    >
                      Rút đơn ứng tuyển
                    </Button>
                  )}
                </article>
              );
            })}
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
                <span> Trang {listMeta.applications?.page || applicationPage} </span>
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
            {!myProposals.length && (
              <div className="tutor-find__empty">
                <TNMIcon name="no_applications" size={56} style={{ margin: '0 auto 0.5rem' }} />
                <h3>Bạn chưa nộp đơn ứng tuyển nào</h3>
                <Button onClick={() => setActiveTab('marketplace')}>
                  Xem bảng tin lớp học mới
                </Button>
              </div>
            )}
          </section>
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
              <h2 id="class-report-title">Báo cáo tin lớp đáng ngờ</h2>
              <button
                className="icon-button"
                type="button"
                aria-label="Đóng báo cáo"
                onClick={closeReport}
              >
                <X size={20} />
              </button>
            </div>
            <p>
              {reportPost.subject} – {reportPost.grade} · Mã #{reportPost.id}
            </p>
            <p>
              Admin sẽ xem xét báo cáo trong bản demo; tin đăng chưa tự động bị
              ẩn.
            </p>
            <form onSubmit={report} noValidate>
              <label htmlFor="class-report-reason">Lý do báo cáo *</label>
              <textarea
                id="class-report-reason"
                rows={5}
                maxLength={2000}
                value={reportReason}
                onChange={(event) => {
                  setReportReason(event.target.value);
                  setReportError('');
                }}
                aria-invalid={Boolean(reportError)}
                aria-describedby={
                  reportError ? 'class-report-error' : undefined
                }
              />
              {reportError && (
                <p id="class-report-error" role="alert">
                  {reportError}
                </p>
              )}
              <div className="tutor-find__report-actions">
                <Button variant="secondary" onClick={closeReport}>
                  Hủy
                </Button>
                <Button type="submit">
                  <Send size={16} />
                  Gửi báo cáo demo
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
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                <TNMIcon name="application_submit" size={32} />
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
              Lịch học: {selectedPost.scheduleDesc || 'Chưa có lịch cụ thể'}.{' '}
              {isApiMode() &&
                'Ứng tuyển không giữ chỗ. Khi lớp được chấp nhận, toàn bộ khung rảnh chồng lấn bị vô hiệu hóa; không tự tạo phần dư.'}
              Ứng tuyển không giữ chỗ lịch rảnh; lịch chỉ được xác nhận khi phụ
              huynh chấp nhận.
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
              {error && <p role="alert">{error}</p>}
              <div className="tutor-find__report-actions">
                <Button variant="secondary" onClick={closeApplication}>
                  Hủy
                </Button>
                <Button type="submit">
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
