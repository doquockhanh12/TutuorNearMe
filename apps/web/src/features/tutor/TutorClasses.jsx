import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  CalendarDays,
  Clock,
  MapPin,
  PlusCircle,
  Search,
  Trash2,
} from 'lucide-react';
import Avatar from '../../components/Avatar.jsx';
import { TutorShell } from './TutorPages.jsx';
import useTutorWorkspace from './TutorWorkspaceState.jsx';
import ApplicationListError from '../domain/ApplicationListError.jsx';
import useDemoAuth from '../auth/DemoAuthContext.jsx';
import { formatFee } from '../../data/tutorClassSearch.js';
import { timeLabel } from '../../data/tutorSchedule.js';
import { selectFourWeekCourses, resolveEffectiveLessonStatus } from '../domain/demoDomain.js';
import { resolveClassLifecycleMeta } from '../domain/statusMetadata.js';
import { isApiMode } from '../../api/mode.js';
import { tutorMoney } from '../../api/tutor.js';
import ApiPagination from '../../components/ApiPagination.jsx';
import TNMIcon from '../../design-system/TNMIcon.jsx';
import {
  StaggerGroup,
  StaggerItem,
} from '../../design-system/motion/MotionSystem.jsx';
import './tutor-classes-stitch.css';

export function isSpecificAddress(value) {
  if (!value || typeof value !== 'string') return false;
  const lower = value.trim().toLowerCase();
  if (['online', 'trực tuyến', 'học qua google meet'].includes(lower)) return true;
  if (/^(chưa|địa điểm minh họa|khu vực)/i.test(lower)) return false;
  return (
    /\d+/.test(lower) &&
    (lower.includes('đường') ||
      lower.includes('phố') ||
      lower.includes('hẻm') ||
      lower.includes('p.') ||
      lower.includes('phường') ||
      lower.includes('bà hạt') ||
      lower.includes('lê hồng phong') ||
      lower.includes('điện biên phủ') ||
      lower.includes('võ văn tần'))
  );
}

// Historical lessons without a relationship ID stay separate: grouping by name could merge unrelated learners.
export function groupTutorLessons(lessons) {
  const groups = new Map();
  for (const lesson of lessons) {
    const key = lesson.courseId || lesson.requestId || lesson.classPostId || lesson.id;
    if (!groups.has(key)) groups.set(key, { id: lesson.id, lessons: [] });
    groups.get(key).lessons.push(lesson);
  }
  return [...groups.values()].map((group) => ({
    ...group,
    lessons: group.lessons.sort(
      (a, b) => a.date.localeCompare(b.date) || a.start - b.start,
    ),
  }));
}

function gridColsClass(count) {
  if (count <= 1) return 'tutor-classes__grid--cols-1';
  if (count === 2) return 'tutor-classes__grid--cols-2';
  return '';
}

const activeLesson = (lesson) =>
  ['confirmed', 'upcoming', 'scheduled', 'ongoing', 'in_progress', 'started'].includes(
    resolveEffectiveLessonStatus(lesson),
  );
const endedLesson = (lesson) =>
  ['completed', 'cancelled', 'no_show'].includes(resolveEffectiveLessonStatus(lesson));

const dateLabel = (date) =>
  date
    ? new Date(`${date}T12:00:00`).toLocaleDateString('vi-VN', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
      })
    : '';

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

function inferSessionsCount(record, fallback = 8) {
  if (Number.isFinite(record?.totalSessions) && record.totalSessions > 0) {
    return record.totalSessions;
  }
  if (Number.isFinite(record?.sessionsCount) && record.sessionsCount > 0) {
    return record.sessionsCount;
  }
  if (Array.isArray(record?.weeklySlots) && record.weeklySlots.length > 0) {
    return record.weeklySlots.length * 4;
  }
  if (Number.isFinite(record?.sessionsPerWeek) && record.sessionsPerWeek > 0) {
    return record.sessionsPerWeek * 4;
  }
  if (Array.isArray(record?.proposals) && record.proposals.length > 0) {
    return record.proposals.length * 4;
  }
  const text = String(record?.schedule || record?.scheduleDesc || '').toLowerCase();
  const dayMatches = text.match(/thứ\s*[2-7]|chủ\s*nhật|\bcn\b|\bt[2-7]\b|[2-7]/g);
  return dayMatches ? Math.max(1, dayMatches.length) * 4 : fallback;
}

function formatMoneyPerSession(fee) {
  if (isApiMode()) {
    return fee != null ? tutorMoney(fee) : 'Chưa có học phí';
  }
  return Number.isFinite(fee) ? formatFee(fee) : 'Chưa có học phí';
}

function resolveClassTitle(linkedPost, linkedCourse, firstLesson) {
  if (linkedPost) {
    return (
      linkedPost.title ||
      `${linkedPost.subject}${linkedPost.grade ? ` – ${linkedPost.grade}` : ''}`
    );
  }
  if (linkedCourse) {
    return (
      linkedCourse.title ||
      `${linkedCourse.subject}${linkedCourse.grade ? ` – ${linkedCourse.grade}` : ''}`
    );
  }
  return `${firstLesson.subject}${firstLesson.level ? ` – ${firstLesson.level}` : ''}`;
}

function resolveLifecycleMeta(linkedPost, linkedRequest, groupLessons, linkedCourse) {
  const effectivePost = linkedPost || {
    status: linkedCourse?.courseStatus === 'completed' ? 'closed' : 'matched',
  };
  return resolveClassLifecycleMeta(
    effectivePost,
    linkedRequest || null,
    groupLessons,
  );
}

function badgeToneClass(meta) {
  if (meta.group === 'completed' || meta.group === 'closed' || meta.allCompleted || meta.tone === 'info') {
    return 'tutor-classes__badge--purple';
  }
  if (meta.label === 'Sắp khai giảng' || meta.tone === 'warning') {
    return 'tutor-classes__badge--sky';
  }
  if (meta.tone === 'danger') {
    return 'tutor-classes__badge--danger';
  }
  return 'tutor-classes__badge--lime';
}

function TeachingClassCard({ group, classPosts, fourWeekCourses, requests }) {
  const effectiveLessons = group.lessons.map((lesson) => ({
    ...lesson,
    status: resolveEffectiveLessonStatus(lesson),
  }));
  const first = effectiveLessons[0];
  const next = effectiveLessons.find(activeLesson) || effectiveLessons.at(-1);
  const linkedPost = classPosts.find((p) => p.id === first.classPostId);
  const linkedCourse = fourWeekCourses.find((c) => c.id === first.courseId);
  const linkedRequest = requests.find((r) => r.id === first.requestId);
  const lifecycleMeta = resolveLifecycleMeta(
    linkedPost,
    linkedRequest,
    effectiveLessons,
    linkedCourse,
  );
  const done = effectiveLessons.filter(
    (lesson) => lesson.status === 'completed',
  ).length;
  const totalSessions = Math.max(
    group.lessons.length,
    Number.isFinite(first?.totalSessions) ? first.totalSessions : 0,
  );
  const isFourWeek = Boolean(
    linkedCourse ||
      linkedPost?.durationWeeks === 4 ||
      first.durationWeeks === 4,
  );
  const fees = [
    ...new Set(
      group.lessons.map((lesson) =>
        isApiMode() ? lesson.feePerSessionMinor : lesson.sessionFee,
      ),
    ),
  ];
  const learnerName = first.learner || 'Chưa có tên người học';
  const feeDisplay =
    fees.length === 1 &&
    (isApiMode() ? fees[0] != null : Number.isFinite(fees[0]))
      ? formatMoneyPerSession(fees[0])
      : 'Theo từng buổi';

  return (
    <StaggerItem
      as="article"
      className="tutor-classes__card tutor-classes__card--teaching"
    >
      <div className="tutor-classes__card-top">
        <span className="tutor-classes__subject-chip">
          <TNMIcon name={getSubjectIconName(first.subject)} size={20} animated />
          {first.subject}
        </span>
        <small className={`tutor-classes__badge ${badgeToneClass(lifecycleMeta)}`}>
          {lifecycleMeta.label}
        </small>
      </div>

      <h3>{resolveClassTitle(linkedPost, linkedCourse, first)}</h3>

      <p className="tutor-classes__learner">
        <Avatar
          initials={getInitials(learnerName)}
          name={learnerName}
          tone="coral"
          size="xs"
        />
        <span>{learnerName}</span>
      </p>

      <div className="tutor-classes__meta">
        <span>
          <CalendarDays size={15} />
          {dateLabel(next.date)} · {isFourWeek ? 'Khóa 4 tuần' : `Lộ trình ${totalSessions} buổi`}
        </span>
        <span>
          <Clock size={15} />
          {timeLabel(next.start)}–{timeLabel(next.end)}
        </span>
        {isSpecificAddress(next.place || next.address) && (
          <span>
            <MapPin size={15} />
            {next.place || next.address}
          </span>
        )}
      </div>

      <div className="tutor-classes__progress-wrap">
        <div className="tutor-classes__progress-label">
          <span>{isFourWeek ? 'Tiến độ khóa 4 tuần' : 'Tiến độ lớp học'}</span>
          <strong>
            {done}/{totalSessions} buổi{isFourWeek ? ' · 4 tuần' : ''}
          </strong>
        </div>
        <progress
          className="tutor-classes__progress--lime"
          aria-label={`Tiến độ lớp ${first.subject} của ${learnerName}`}
          max={totalSessions}
          value={done}
        />
      </div>

      <div className="tutor-classes__fee">
        <span>Học phí / buổi</span>
        <strong>{feeDisplay}</strong>
      </div>

      <Link
        className="tutor-classes__primary"
        to={`/tutor/classes/${encodeURIComponent(group.id)}`}
      >
        Quản lý lớp & Nhật ký học tập
      </Link>
    </StaggerItem>
  );
}

export default function TutorClasses() {
  const domain = useTutorWorkspace();
  const {
    lessons,
    requests,
    proposals = [],
    tutorId,
    classPosts = [],
    fourWeekCourses = [],
    tutorOfferings = [],
    deleteOffering,
    setListQuery,
    applicationListError,
    refresh,
  } = domain;
  const { user } = useDemoAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const initialTab = searchParams.get('tab');
  const [tab, setTab] = useState(
    ['all', 'requests', 'applied', 'teaching', 'history', 'created'].includes(initialTab)
      ? initialTab
      : 'all',
  );
  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');

  useEffect(() => {
    const paramTab = searchParams.get('tab');
    const nextTab = ['all', 'requests', 'applied', 'teaching', 'history', 'created'].includes(paramTab)
      ? paramTab
      : 'all';
    setTab(nextTab);
  }, [searchParams]);

  useEffect(() => {
    if (!isApiMode()) return undefined;
    const timer = setTimeout(() => setDebouncedQuery(query), 300);
    return () => clearTimeout(timer);
  }, [query]);

  useEffect(() => {
    if (!isApiMode()) return;
    setListQuery('view', { tab });
    if (tab === 'requests') {
      setListQuery('requests', {
        q: debouncedQuery.trim() || undefined,
        status: 'pending',
        page: 1,
      });
    } else if (tab === 'applied') {
      setListQuery('applications', { page: 1 });
    } else if (tab !== 'created') {
      setListQuery('lessons', {
        q: debouncedQuery.trim() || undefined,
        status: tab === 'teaching' ? 'scheduled' : undefined,
        statuses: tab === 'history' ? 'completed,cancelled,no_show' : undefined,
        page: 1,
      });
    }
  }, [tab, debouncedQuery, setListQuery]);

  // Exclude unassigned pending lessons so KPI counts match rendered classes with 0 drift.
  const scopedLessons = lessons.filter(
    (lesson) =>
      !(
        resolveEffectiveLessonStatus(lesson) === 'pending' &&
        !lesson.courseId &&
        !lesson.classPostId &&
        !lesson.requestId
      ),
  );
  const groups = groupTutorLessons(scopedLessons);
  const current = groups.filter((group) => group.lessons.some(activeLesson));
  const lessonHistory = groups.filter(
    (group) =>
      !group.lessons.some(activeLesson) &&
      group.lessons.every(endedLesson),
  );

  const existingGroupKeys = new Set();
  for (const group of groups) {
    for (const lesson of group.lessons) {
      if (lesson.courseId) existingGroupKeys.add(lesson.courseId);
      if (lesson.classPostId) existingGroupKeys.add(lesson.classPostId);
      if (lesson.requestId) existingGroupKeys.add(lesson.requestId);
    }
  }

  const syncedCourses = isApiMode()
    ? []
    : selectFourWeekCourses(domain, { tutorId });

  const completedCourseFallbacks = syncedCourses
    .filter(
      (course) =>
        (course.courseStatus === 'completed' ||
          course.lifecyclePhase === 'completed' ||
          ((course.totalSessions || 0) > 0 &&
            (course.completedSessions ?? 0) >= course.totalSessions)) &&
        !existingGroupKeys.has(course.id) &&
        (!course.classPostId || !existingGroupKeys.has(course.classPostId)) &&
        (!course.requestId || !existingGroupKeys.has(course.requestId)),
    )
    .map((course) => {
      const courseLessons = Array.isArray(course.lessons) ? course.lessons : [];
      const fallbackLast = courseLessons.at(-1) || {
        date: course.lastSessionDate || course.connectedAt || '',
        start: 1080,
        end: 1125,
        status: 'completed',
      };
      return {
        id: course.id,
        course,
        lessons: courseLessons.length
          ? courseLessons.map((l) => ({
              ...l,
              subject: l.subject || course.subject,
              learner: l.learner || course.learnerName,
              level: l.level || course.grade,
              status: l.status || 'completed',
            }))
          : [
              {
                id: `${course.id}-summary`,
                subject: course.subject,
                level: course.grade,
                learner: course.learnerName,
                date: fallbackLast.date,
                start: fallbackLast.start,
                end: fallbackLast.end,
                status: 'completed',
              },
            ],
        totalCount: Number(course.totalSessions || courseLessons.length || 0),
        doneCount: Number(course.completedSessions || courseLessons.length || 0),
      };
    });

  const history = [
    ...lessonHistory.map((group) => ({
      ...group,
      course: fourWeekCourses.find((c) => c.id === group.lessons[0]?.courseId) || null,
      totalCount: group.lessons.length,
      doneCount: group.lessons.filter((l) => resolveEffectiveLessonStatus(l) === 'completed').length,
    })),
    ...completedCourseFallbacks,
  ].sort((a, b) => {
    const aLast = a.lessons.at(-1);
    const bLast = b.lessons.at(-1);
    return (bLast?.date || '').localeCompare(aLast?.date || '') || (bLast?.start || 0) - (aLast?.start || 0);
  });

  const pending = isApiMode()
    ? requests
    : requests.filter((request) => request.status === 'pending');
  const applications = isApiMode()
    ? proposals.filter((proposal) => proposal.status === 'pending')
    : proposals.filter(
        (proposal) =>
          (proposal.tutorId === (user?.id || tutorId) ||
            proposal.tutorProfileId === tutorId) &&
          proposal.status === 'pending',
      );
  const createdOfferings = isApiMode()
    ? []
    : tutorOfferings.filter(
        (o) =>
          o.tutorId === tutorId ||
          (user?.id && (o.tutorAccountId === user.id || o.accountId === user.id)),
      );

  const matchesQuery = (group) => {
    const q = query.trim().toLocaleLowerCase('vi');
    if (!q) return true;
    const courseTitle = group.course?.title || '';
    return (
      courseTitle.toLocaleLowerCase('vi').includes(q) ||
      group.lessons.some((lesson) =>
        `${lesson.subject || ''} ${lesson.learner || ''} ${lesson.level || ''}`
          .toLocaleLowerCase('vi')
          .includes(q),
      )
    );
  };

  const visibleCurrent = isApiMode() ? current : current.filter(matchesQuery);
  const visibleHistory = isApiMode() ? history : history.filter(matchesQuery);
  const show = (section) => tab === 'all' || tab === section;
  const activeLessonsCount = current.reduce(
    (sum, group) => sum + group.lessons.filter(activeLesson).length,
    0,
  );
  const historyDoneCount = history.reduce((sum, item) => sum + item.doneCount, 0);
  const summaryGroups = isApiMode() && Array.isArray(domain.classSummaryLessons)
    ? groupTutorLessons(domain.classSummaryLessons) : null;
  const summaryCurrent = summaryGroups?.filter(group => group.lessons.some(activeLesson));
  const summaryHistory = summaryGroups?.filter(group => !group.lessons.some(activeLesson) && group.lessons.every(endedLesson));
  const currentCount = isApiMode() && tab === 'history' ? summaryCurrent?.length : current.length;
  const historyCount = isApiMode() && tab === 'teaching' ? summaryHistory?.length : history.length;
  const displayedActiveLessons = isApiMode() && tab === 'history'
    ? summaryCurrent?.reduce((sum, group) => sum + group.lessons.filter(activeLesson).length, 0) : activeLessonsCount;
  const displayedHistoryDone = isApiMode() && tab === 'teaching'
    ? summaryHistory?.reduce((sum, group) => sum + group.lessons.filter(lesson => resolveEffectiveLessonStatus(lesson) === 'completed').length, 0) : historyDoneCount;

  return (
    <TutorShell
      title="Quản lý lớp dạy & Tiến độ"
      subtitle="Theo dõi yêu cầu, đơn ứng tuyển, tiến độ khóa 4 tuần và lịch sử từng buổi dạy."
    >
      <div className="tutor-classes">
        <section className="tutor-classes__hero">
          <div className="tutor-classes__hero-main">
            <TNMIcon name="classroom_lesson" size={48} />
            <div>
              <span className="tutor-classes__eyebrow">
                Không gian giảng dạy · Khóa 4 tuần
              </span>
              <h2>Đồng hành cùng học viên mỗi ngày</h2>
              <p>
                Lịch học 4 tuần gắn trực tiếp với từng lớp khi kết nối hai bên
                và tự kết thúc khi học đủ số buổi.
                {isApiMode() &&
                  ' Các số lượng phản ánh trang đang xem; số lượng ở tab khác phản ánh trang đầu của danh sách tổng hợp.'}
              </p>
            </div>
          </div>
          <Link className="tutor-classes__hero-link" to="/tutor/timetable">
            <CalendarDays size={16} />
            Xem thời khóa biểu 4 tuần
          </Link>
        </section>

        {/* 4-Card Multi-Color KPI Strip */}
        <section
          className="tutor-classes__kpis"
          aria-label="Thống kê lớp dạy theo trạng thái"
        >
          <article className="tutor-classes__kpi tutor-classes__kpi--lime">
            <div className="tutor-classes__kpi-icon">
              <TNMIcon name="classroom_lesson" size={28} />
            </div>
            <div>
              <span className="tutor-classes__kpi-label">Đang giảng dạy</span>
              <strong>{currentCount ?? '—'} lớp</strong>
              <small>{displayedActiveLessons ?? '—'} buổi đang theo lịch</small>
            </div>
          </article>

          <article className="tutor-classes__kpi tutor-classes__kpi--sun">
            <div className="tutor-classes__kpi-icon">
              <TNMIcon name="review_request" size={28} />
            </div>
            <div>
              <span className="tutor-classes__kpi-label">
                Yêu cầu chờ xác nhận
              </span>
              <strong>{pending.length} yêu cầu</strong>
              <small>Chờ bạn kiểm tra lịch & phản hồi</small>
            </div>
          </article>

          <article className="tutor-classes__kpi tutor-classes__kpi--sky">
            <div className="tutor-classes__kpi-icon">
              <TNMIcon name="applications" size={28} />
            </div>
            <div>
              <span className="tutor-classes__kpi-label">
                Đã ứng tuyển - Chờ phản hồi
              </span>
              <strong>{applications.length} đơn</strong>
              <small>Đang chờ phụ huynh lựa chọn</small>
            </div>
          </article>

          <article className="tutor-classes__kpi tutor-classes__kpi--purple">
            <div className="tutor-classes__kpi-icon">
              <TNMIcon name="completed_lesson" size={28} confirmed={true} />
            </div>
            <div>
              <span className="tutor-classes__kpi-label">
                Hoàn tất khóa 4 tuần
              </span>
              <strong>{historyCount ?? '—'} lớp</strong>
              <small>{displayedHistoryDone ?? '—'} buổi thuộc các lớp đã kết thúc</small>
            </div>
          </article>
        </section>

        <div
          className="tutor-classes__tabs"
          role="tablist"
          aria-label="Trạng thái lớp dạy"
        >
          {[
            ['all', 'Tất cả', currentCount == null || historyCount == null ? null : currentCount + historyCount + pending.length + applications.length],
            ['requests', 'Yêu cầu chờ xác nhận', pending.length],
            ['applied', 'Đã ứng tuyển - Chờ phản hồi', applications.length],
            ['teaching', 'Đang giảng dạy', currentCount],
            ['history', 'Lịch sử lớp học', historyCount],
            ['created', 'Lớp tôi mở', createdOfferings.length],
          ].map(([value, label, count]) => (
            <button
              key={value}
              type="button"
              role="tab"
              aria-selected={tab === value}
              className={tab === value ? 'is-active' : ''}
              onClick={() => {
                setTab(value);
                setSearchParams(value === 'all' ? {} : { tab: value }, { replace: true });
              }}
            >
              {label}
              {count != null && (!applicationListError || !['all', 'applied'].includes(value)) && <span>{count}</span>}
            </button>
          ))}
        </div>

        {tab !== 'created' && (
          <div className="tutor-classes__filter-bar">
            <span>Theo dõi yêu cầu, đơn ứng tuyển và tiến độ lớp dạy</span>
            <label className="tutor-classes__search">
              <Search size={17} />
              <input
                type="search"
                aria-label="Tìm lớp đang dạy"
                value={query}
                disabled={isApiMode() && tab === 'applied'}
                placeholder="Tìm môn học, học viên..."
                onChange={(event) => setQuery(event.target.value)}
              />
            </label>
          </div>
        )}

        {show('requests') && (
          <section
            className="tutor-classes__group is-pending"
            aria-labelledby="tutor-classes-pending-title"
            data-class-section="requests"
          >
            <div className="tutor-classes__section-heading">
              <h2 id="tutor-classes-pending-title">
                Yêu cầu học mới · Chờ xác nhận <span>{pending.length}</span>
              </h2>
              <Link to="/tutor/requests">Xem tất cả yêu cầu →</Link>
            </div>
            <StaggerGroup className={`tutor-classes__grid ${gridColsClass(pending.length)}`.trim()}>
              {pending.map((request) => {
                const learnerName =
                  request.learner || 'Chưa có tên người học';
                const sessionsCount = inferSessionsCount(request, 8);
                const feeVal = isApiMode()
                  ? request.feePerSessionMinor
                  : request.sessionFee;
                return (
                  <StaggerItem
                    as="article"
                    key={request.id}
                    className="tutor-classes__card tutor-classes__card--request"
                  >
                    <div className="tutor-classes__card-top">
                      <span className="tutor-classes__subject-chip">
                        <TNMIcon
                          name={getSubjectIconName(request.subject)}
                          size={20}
                          animated
                        />
                        {request.subject}
                      </span>
                      <small className="tutor-classes__badge tutor-classes__badge--sun">
                        Chờ xác nhận
                      </small>
                    </div>

                    <h3>{request.subject}</h3>

                    <p className="tutor-classes__learner">
                      <Avatar
                        initials={getInitials(learnerName)}
                        name={learnerName}
                        tone="yellow"
                        size="xs"
                      />
                      <span>{learnerName}</span>
                    </p>

                    <div className="tutor-classes__meta">
                      <span>
                        <CalendarDays size={15} />
                        {request.schedule || 'Theo đề xuất'} · Khóa 4 tuần (
                        {sessionsCount} buổi)
                      </span>
                      {request.area && (
                        <span>
                          <MapPin size={15} />
                          {request.area}
                        </span>
                      )}
                    </div>

                    <p className="tutor-classes__pending-hint">
                      {request.note ||
                        'Kiểm tra lịch học 4 tuần và học phí cố định trước khi xác nhận.'}
                    </p>

                    <div className="tutor-classes__fee">
                      <span>Học phí cố định / buổi</span>
                      <strong>{formatMoneyPerSession(feeVal)}</strong>
                    </div>

                    <Link
                      className="tutor-classes__primary"
                      to={`/tutor/requests/${encodeURIComponent(request.id)}`}
                    >
                      Xem yêu cầu học
                    </Link>
                  </StaggerItem>
                );
              })}
              {!pending.length && (
                <div className="tutor-classes__empty">
                  <TNMIcon
                    name="no_applications"
                    size={80}
                    animated
                    style={{ margin: '0 auto 0.75rem' }}
                  />
                  <h3>Không có yêu cầu đang chờ</h3>
                  <p>Các yêu cầu mới sẽ xuất hiện tại đây.</p>
                </div>
              )}
            </StaggerGroup>
          </section>
        )}

        {show('applied') && (
          <section
            className="tutor-classes__group is-applications"
            aria-labelledby="tutor-classes-applications-title"
            data-class-section="applied"
          >
            <div className="tutor-classes__section-heading">
              <h2 id="tutor-classes-applications-title">
                Lớp đang ứng tuyển · Chờ phản hồi{' '}
                {!applicationListError && <span>{applications.length}</span>}
              </h2>
              <Link to="/tutor/find-students?tab=applications">
                Xem các đơn ứng tuyển →
              </Link>
            </div>
            {applicationListError && <ApplicationListError {...applicationListError} retry={() => refresh()} />}
            <StaggerGroup className={`tutor-classes__grid ${gridColsClass(applications.length)}`.trim()}>
              {applications.map((application) => {
                const post = classPosts.find(
                  (item) => item.id === application.classPostId,
                );
                const learnerName = post?.learnerName || 'Chưa có người học';
                const sessionsCount = inferSessionsCount(post, 8);
                const feeVal = isApiMode()
                  ? application.proposed_fee_minor ?? post?.feePerSessionMinor
                  : application.proposedFee ?? post?.budgetAmount;

                return (
                  <StaggerItem
                    as="article"
                    className="tutor-classes__card tutor-classes__card--applied"
                    key={application.id}
                  >
                    <div className="tutor-classes__card-top">
                      <span className="tutor-classes__subject-chip">
                        <TNMIcon
                          name={getSubjectIconName(post?.subject)}
                          size={20}
                          animated
                        />
                        {post?.subject || 'Lớp học'}
                      </span>
                      <small className="tutor-classes__badge tutor-classes__badge--sky">
                        Đã ứng tuyển
                      </small>
                    </div>

                    <h3>
                      {post?.title ||
                        `${post?.subject || 'Lớp học'}${post?.grade ? ` – ${post.grade}` : ''}`}
                    </h3>

                    <p className="tutor-classes__learner">
                      <Avatar
                        initials={getInitials(learnerName)}
                        name={learnerName}
                        tone="blue"
                        size="xs"
                      />
                      <span>{learnerName}</span>
                    </p>

                    <div className="tutor-classes__meta">
                      <span>
                        <CalendarDays size={15} />
                        {post?.scheduleDesc || 'Theo tin đăng'} · Khóa 4 tuần (
                        {sessionsCount} buổi)
                      </span>
                      {post?.location && (
                        <span>
                          <MapPin size={15} />
                          {post.location}
                        </span>
                      )}
                    </div>

                    {application.coverNote?.trim() && (
                      <p className="tutor-classes__application-note">
                        {application.coverNote}
                      </p>
                    )}

                    <div className="tutor-classes__fee">
                      <span>Học phí ứng tuyển / buổi</span>
                      <strong>{formatMoneyPerSession(feeVal)}</strong>
                    </div>

                    <Link
                      className="tutor-classes__primary"
                      to="/tutor/find-students?tab=applications"
                    >
                      Quản lý đơn ứng tuyển
                    </Link>
                  </StaggerItem>
                );
              })}
              {!applicationListError && !applications.length && (
                <div className="tutor-classes__empty">
                  <TNMIcon
                    name="empty_offerings"
                    size={80}
                    animated
                    style={{ margin: '0 auto 0.75rem' }}
                  />
                  <h3>Chưa có đơn ứng tuyển đang chờ</h3>
                  <Link to="/tutor/find-students">Tìm lớp mới</Link>
                </div>
              )}
            </StaggerGroup>
          </section>
        )}

        {show('teaching') && (
          <section
            className="tutor-classes__group"
            aria-labelledby="tutor-classes-teaching-title"
            data-class-section="teaching"
          >
            <div className="tutor-classes__section-heading">
              <h2 id="tutor-classes-teaching-title">
                Lớp đang hoạt động <span>{visibleCurrent.length}</span>
              </h2>
              <Link to="/tutor/timetable">Xem thời khóa biểu →</Link>
            </div>
            <StaggerGroup
              className={`tutor-classes__grid ${gridColsClass(visibleCurrent.length)}`.trim()}
              aria-label="Danh sách lớp dạy"
            >
              {visibleCurrent.map((group) => (
                <TeachingClassCard
                  key={group.id}
                  group={group}
                  classPosts={classPosts}
                  fourWeekCourses={fourWeekCourses}
                  requests={requests}
                />
              ))}
              {!visibleCurrent.length && (
                <div className="tutor-classes__empty">
                  <TNMIcon
                    name="empty_classes"
                    size={80}
                    animated
                    style={{ margin: '0 auto 0.75rem' }}
                  />
                  <h3>Chưa có lớp phù hợp</h3>
                  <p>
                    {query
                      ? 'Thử một từ khóa khác.'
                      : 'Các buổi đã xác nhận sẽ xuất hiện tại đây.'}
                  </p>
                  <Link to="/tutor/find-students">Tìm lớp mới</Link>
                </div>
              )}
            </StaggerGroup>
          </section>
        )}

        {show('history') && (
          <section
            className="tutor-classes__group is-history"
            aria-labelledby="tutor-classes-history-title"
            data-class-section="history"
          >
            <div className="tutor-classes__section-heading">
              <div className="tutor-classes__history-heading-group">
                <h2 id="tutor-classes-history-title">
                  Lớp và buổi học đã kết thúc{' '}
                  <span>{visibleHistory.length}</span>
                </h2>
                <small className="tutor-classes__badge tutor-classes__badge--purple">
                  Hoàn tất khóa 4 tuần
                </small>
              </div>
            </div>
            {visibleHistory.length ? (
              <div
                className="tutor-classes__history-wrap"
                role="region"
                aria-label="Lịch sử lớp học"
                tabIndex={0}
              >
                <table className="tutor-classes__history">
                  <thead>
                    <tr>
                      <th scope="col">Lớp / Học viên</th>
                      <th scope="col">Buổi học cuối</th>
                      <th scope="col">Hoàn tất</th>
                      <th scope="col">Trạng thái</th>
                      <th scope="col">Nhật ký</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visibleHistory.map((group) => {
                      const effectiveLessons = group.lessons.map((lesson) => ({
                        ...lesson,
                        status: resolveEffectiveLessonStatus(lesson),
                      }));
                      const first = effectiveLessons[0];
                      const last = effectiveLessons.at(-1);
                      const linkedPost = classPosts.find((p) => p.id === first?.classPostId);
                      const linkedCourse =
                        group.course || fourWeekCourses.find((c) => c.id === first?.courseId);
                      const linkedRequest = requests.find((r) => r.id === first?.requestId);
                      const rowTitle = resolveClassTitle(linkedPost, linkedCourse, first);
                      const lifecycleMeta = resolveLifecycleMeta(
                        linkedPost,
                        linkedRequest,
                        effectiveLessons,
                        linkedCourse,
                      );
                      return (
                        <tr key={group.id}>
                          <td>
                            <strong>{rowTitle}</strong>
                            <span>
                              {first?.learner || linkedCourse?.learnerName || 'Chưa có tên người học'}
                            </span>
                          </td>
                          <td>
                            {dateLabel(last?.date)}
                            <span>
                              {timeLabel(last?.start)}–{timeLabel(last?.end)}
                            </span>
                          </td>
                          <td>
                            {group.doneCount}/{group.totalCount} buổi
                          </td>
                          <td>
                            <span
                              className={`tutor-classes__history-status ${last?.status === 'cancelled' ? 'is-cancelled' : ''}`}
                            >
                              {last?.status === 'cancelled'
                                ? 'Đã hủy'
                                : lifecycleMeta.label}
                            </span>
                          </td>
                          <td>
                            <Link
                              to={`/tutor/classes/${encodeURIComponent(group.id)}`}
                            >
                              Xem lịch sử lớp học →
                            </Link>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="tutor-classes__empty">
                <TNMIcon
                  name="empty_classes"
                  size={80}
                  animated
                  style={{ margin: '0 auto 0.75rem' }}
                />
                <h3>Chưa có lớp phù hợp</h3>
                <p>
                  {query
                    ? 'Thử một từ khóa khác.'
                    : 'Chưa có lớp hoặc buổi học đã kết thúc.'}
                </p>
              </div>
            )}
          </section>
        )}

        {tab === 'created' &&
          (isApiMode() ? (
            <section className="tutor-classes__empty tutor-classes__empty--created">
              <TNMIcon
                name="offerings"
                size={80}
                animated
                style={{ margin: '0 auto 0.75rem' }}
              />
              <h2>Lớp do gia sư mở</h2>
              <p>
                Đang chờ kết nối máy chủ quản lý lớp mở. Danh sách lớp do bạn tạo sẽ tự động đồng bộ tại đây.
              </p>
              <button type="button" className="tutor-classes__primary" disabled>
                Tạo lớp mới · Chờ kết nối
              </button>
            </section>
          ) : (
            <section
              className="tutor-classes__group is-created"
              aria-labelledby="tutor-classes-created-title"
              data-class-section="created"
            >
              <div className="tutor-classes__section-heading">
                <h2 id="tutor-classes-created-title">
                  Lớp do bạn mở trên sàn <span>{createdOfferings.length}</span>
                </h2>
                <Link to="/tutor/post-class">
                  + Mở lớp dạy mới →
                </Link>
              </div>
              {createdOfferings.length > 0 ? (
                <StaggerGroup className={`tutor-classes__grid ${gridColsClass(createdOfferings.length)}`.trim()}>
                  {createdOfferings.map((offering) => (
                    <StaggerItem
                      as="article"
                      key={offering.id}
                      className="tutor-classes__card tutor-classes__card--created"
                    >
                      <div className="tutor-classes__card-top">
                        <span className="tutor-classes__subject-chip">
                          <TNMIcon
                            name={getSubjectIconName(offering.subject)}
                            size={20}
                            animated
                          />
                          {offering.subject}
                        </span>
                        <small className="tutor-classes__badge tutor-classes__badge--purple">
                          Đang mở nhận học viên
                        </small>
                      </div>

                      <h3>{offering.classTitle || offering.title}</h3>

                      <div className="tutor-classes__meta">
                        <span>
                          <CalendarDays size={15} />
                          {offering.scheduleSummary || `Khóa 4 tuần (${offering.totalSessions || 8} buổi)`}
                        </span>
                        <span>
                          <Clock size={15} />
                          {offering.scheduleSummary?.includes('phút/buổi')
                            ? offering.format || (offering.formats || []).join(', ') || 'Online'
                            : `${offering.sessionMinutes || 45} phút / buổi · ${offering.format || (offering.formats || []).join(', ') || 'Online'}`}
                        </span>
                        {offering.location && (
                          <span>
                            <MapPin size={15} />
                            {offering.location}
                          </span>
                        )}
                      </div>

                      <p className="tutor-classes__application-note">
                        {offering.description || offering.intro}
                      </p>

                      <div className="tutor-classes__fee">
                        <span>Học phí công khai / buổi</span>
                        <strong>{formatMoneyPerSession(offering.price)}</strong>
                      </div>

                      <div className="tutor-classes__created-actions">
                        <Link
                          className="tutor-classes__primary"
                          to="/tutor/profile?view=preview"
                        >
                          Xem trang lớp mở
                        </Link>
                        {offering.id.startsWith('cls-offering-') && deleteOffering && (
                          <button
                            type="button"
                            className="tutor-classes__delete-btn"
                            aria-label={`Xóa lớp ${offering.classTitle || offering.title}`}
                            onClick={() => deleteOffering(offering.id)}
                          >
                            <Trash2 size={16} />
                          </button>
                        )}
                      </div>
                    </StaggerItem>
                  ))}
                </StaggerGroup>
              ) : (
                <div className="tutor-classes__empty tutor-classes__empty--created">
                  <TNMIcon
                    name="offerings"
                    size={80}
                    animated
                    style={{ margin: '0 auto 0.75rem' }}
                  />
                  <h2>Bạn chưa mở lớp dạy nào</h2>
                  <p>
                    Tạo tin mở lớp mới để xuất hiện trực tiếp trong trang tìm lớp của học viên.
                  </p>
                  <Link to="/tutor/post-class" className="tutor-classes__primary">
                    <PlusCircle size={16} /> Tạo lớp mới
                  </Link>
                </div>
              )}
            </section>
          ))}

        {tab !== 'created' && (
          <ApiPagination
            resource={
              tab === 'requests'
                ? 'requests'
                : tab === 'applied'
                  ? 'applications'
                  : 'lessons'
            }
            label="Phân trang lớp dạy"
          />
        )}

        <aside className="tutor-classes__notice">
          <TNMIcon name="schedule" size={32} animated />
          <div>
            <strong>Lịch dạy đồng bộ theo chu kỳ khóa học 4 tuần</strong>
            <p>
              Lịch học 4 tuần gắn trực tiếp với từng lớp khi kết nối hai bên; tự
              động kết thúc khi học đủ số buổi.
            </p>
          </div>
          <div style={{ marginLeft: 'auto', display: 'flex', flexWrap: 'wrap', gap: '0.6rem', flexShrink: 0 }}>
            <Link to="/tutor/timetable" style={{ marginLeft: 0 }}>
              Mở thời khóa biểu
            </Link>
            <Link to="/appeals" style={{ marginLeft: 0 }}>
              Hỗ trợ &amp; Kháng cáo →
            </Link>
          </div>
        </aside>
      </div>
    </TutorShell>
  );
}
