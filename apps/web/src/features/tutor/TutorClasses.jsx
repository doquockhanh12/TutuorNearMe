import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  BookOpen,
  CalendarDays,
  CheckCircle2,
  Clock,
  MapPin,
  Search,
  Users,
} from 'lucide-react';
import { TutorShell } from './TutorPages.jsx';
import useTutorWorkspace from './TutorWorkspaceState.jsx';
import useDemoAuth from '../auth/DemoAuthContext.jsx';
import { formatFee } from '../../data/tutorClassSearch.js';
import { timeLabel } from '../../data/tutorSchedule.js';
import { isApiMode } from '../../api/mode.js';
import { tutorMoney } from '../../api/tutor.js';
import ApiPagination from '../../components/ApiPagination.jsx';
import TNMIcon from '../../design-system/TNMIcon.jsx';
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
    const key = lesson.requestId || lesson.classPostId || lesson.id;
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

const activeLesson = (lesson) =>
  ['confirmed', 'upcoming', 'scheduled'].includes(lesson.status);
const dateLabel = (date) =>
  new Date(`${date}T12:00:00`).toLocaleDateString('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });

function TeachingClassCard({ group }) {
  const first = group.lessons[0];
  const next = group.lessons.find(activeLesson) || group.lessons.at(-1);
  const done = group.lessons.filter(
    (lesson) => lesson.status === 'completed',
  ).length;
  const fees = [
    ...new Set(
      group.lessons.map((lesson) =>
        isApiMode() ? lesson.feePerSessionMinor : lesson.sessionFee,
      ),
    ),
  ];

  return (
    <article className="tutor-classes__card">
      <div className="tutor-classes__card-top">
        <span>
          <TNMIcon name="classroom_lesson" size={18} />
          {first.subject}
        </span>
        <small>Đang giảng dạy</small>
      </div>
      <h3>
        {first.subject}
        {first.level && ` · ${first.level}`}
      </h3>
      <p className="tutor-classes__learner">
        <Users size={15} />
        {first.learner || 'Chưa có tên người học'}
      </p>
      <div className="tutor-classes__meta">
        <span>
          <CalendarDays size={15} />
          {dateLabel(next.date)}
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
      <div className="tutor-classes__progress-label">
        <span>Tiến độ các buổi đã có</span>
        <strong>
          {done}/{group.lessons.length} buổi
        </strong>
      </div>
      <progress
        aria-label={`Tiến độ lớp ${first.subject} của ${first.learner}`}
        max={group.lessons.length}
        value={done}
      />
      <div className="tutor-classes__fee">
        <span>Học phí / buổi</span>
        <strong>
          {fees.length === 1 &&
          (isApiMode() ? fees[0] != null : Number.isFinite(fees[0]))
            ? isApiMode()
              ? tutorMoney(fees[0])
              : formatFee(fees[0])
            : 'Theo từng buổi'}
        </strong>
      </div>
      <Link
        className="tutor-classes__primary"
        to={`/tutor/classes/${encodeURIComponent(group.id)}`}
      >
        Quản lý lớp & Nhật ký học tập
      </Link>
    </article>
  );
}

export default function TutorClasses() {
  const {
    lessons,
    requests,
    proposals = [],
    tutorId,
    classPosts = [],
    setListQuery,
  } = useTutorWorkspace();
  const { user } = useDemoAuth();
  const [tab, setTab] = useState('all');
  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');

  useEffect(() => {
    if (!isApiMode()) return undefined;
    const timer = setTimeout(() => setDebouncedQuery(query), 300);
    return () => clearTimeout(timer);
  }, [query]);

  useEffect(() => {
    if (!isApiMode()) return;
    setListQuery('view', { tab });
    if (tab === 'requests')
      setListQuery('requests', {
        q: debouncedQuery.trim() || undefined,
        status: 'pending',
        page: 1,
      });
    else if (tab === 'applied')
      setListQuery('applications', { status: 'submitted', page: 1 });
    else if (tab !== 'created')
      setListQuery('lessons', {
        q: debouncedQuery.trim() || undefined,
        status: tab === 'teaching' ? 'scheduled' : undefined,
        statuses: tab === 'history' ? 'completed,cancelled,no_show' : undefined,
        page: 1,
      });
  }, [tab, debouncedQuery, setListQuery]);

  const groups = groupTutorLessons(lessons);
  const current = groups.filter((group) => group.lessons.some(activeLesson));
  const history = groups.filter((group) => !group.lessons.some(activeLesson));
  const pending = isApiMode()
    ? requests
    : requests.filter((request) => request.status === 'pending');
  const applications = isApiMode()
    ? proposals
    : proposals.filter(
        (proposal) =>
          proposal.tutorId === (user?.id || tutorId) &&
          proposal.status === 'pending',
      );
  const matchesQuery = (group) =>
    group.lessons.some((lesson) =>
      `${lesson.subject} ${lesson.learner || ''}`
        .toLocaleLowerCase('vi')
        .includes(query.trim().toLocaleLowerCase('vi')),
    );
  const visibleCurrent = isApiMode() ? current : current.filter(matchesQuery);
  const visibleHistory = isApiMode() ? history : history.filter(matchesQuery);
  const show = (section) => tab === 'all' || tab === section;
  const completed = lessons.filter(
    (lesson) => lesson.status === 'completed',
  ).length;

  return (
    <TutorShell
      title="Quản lý lớp dạy & Tiến độ"
      subtitle="Theo dõi lịch trình, nội dung và tiến độ từng buổi dạy của bạn."
    >
      <div className="tutor-classes">
        <section className="tutor-classes__hero">
          <div>
            <span className="tutor-classes__eyebrow">KHÔNG GIAN GIẢNG DẠY</span>
            <h2>Đồng hành cùng học viên mỗi ngày</h2>
            <p>
              Lịch học và học phí đã xác nhận được giữ nguyên. Dữ liệu dưới đây
              được tải từ tài khoản hiện tại.
              {isApiMode() &&
                ' Các số lượng và tiến độ bên dưới chỉ phản ánh các buổi đã tải trong trang hiện tại.'}
            </p>
          </div>
          <div className="tutor-classes__stats">
            <div>
              <TNMIcon name="classroom_lesson" size={32} />
              <span>
                Đang giảng dạy<strong>{current.length} lớp</strong>
              </span>
            </div>
            <div>
              <TNMIcon name="completed_lesson" size={32} />
              <span>
                Đã hoàn tất<strong>{completed} buổi</strong>
              </span>
            </div>
          </div>
        </section>

        <div
          className="tutor-classes__tabs"
          role="tablist"
          aria-label="Trạng thái lớp dạy"
        >
          {[
            ['all', 'Tất cả', current.length + history.length],
            ['requests', 'Yêu cầu chờ xác nhận', pending.length],
            ['applied', 'Đã ứng tuyển - Chờ phản hồi', applications.length],
            ['teaching', 'Đang giảng dạy', current.length],
            ['history', 'Lịch sử lớp học', history.length],
            ['created', 'Lớp tôi mở', 0],
          ].map(([value, label, count]) => (
            <button
              key={value}
              type="button"
              role="tab"
              aria-selected={tab === value}
              className={tab === value ? 'is-active' : ''}
              onClick={() => setTab(value)}
            >
              {label}
              <span>{count}</span>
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
            <div className="tutor-classes__grid tutor-classes__grid--pending">
              {pending.map((request) => (
                <article key={request.id} className="tutor-classes__card">
                  <span className="tutor-classes__eyebrow">CHỜ XÁC NHẬN</span>
                  <h3>{request.subject}</h3>
                  <p className="tutor-classes__learner">
                    <Users size={15} />
                    {request.learner || 'Chưa có tên người học'}
                  </p>
                  <p className="tutor-classes__pending-hint">
                    Kiểm tra lịch học và học phí cố định trước khi xác nhận.
                  </p>
                  <Link
                    className="tutor-classes__primary"
                    to={`/tutor/requests/${encodeURIComponent(request.id)}`}
                  >
                    Xem yêu cầu học
                  </Link>
                </article>
              ))}
              {!pending.length && (
                <div className="tutor-classes__empty">
                  <TNMIcon name="no_applications" size={48} style={{ margin: '0 auto 0.5rem' }} />
                  <h3>Không có yêu cầu đang chờ</h3>
                  <p>Các yêu cầu mới sẽ xuất hiện tại đây.</p>
                </div>
              )}
            </div>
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
                <span>{applications.length}</span>
              </h2>
              <Link to="/tutor/find-students?tab=applications">
                Xem các đơn ứng tuyển →
              </Link>
            </div>
            <div className="tutor-classes__grid tutor-classes__grid--pending">
              {applications.map((application) => {
                const post = classPosts.find(
                  (item) => item.id === application.classPostId,
                );
                return (
                  <article className="tutor-classes__card" key={application.id}>
                    <span className="tutor-classes__eyebrow">CHỜ PHẢN HỒI</span>
                    <h3>
                      {post?.subject || 'Lớp học'} · {post?.grade || ''}
                    </h3>
                    <p className="tutor-classes__learner">
                      <Users size={15} />
                      {post?.learnerName || 'Chưa có người học'}
                    </p>
                    <p className="tutor-classes__application-note">
                      {application.coverNote}
                    </p>
                    <Link
                      className="tutor-classes__primary"
                      to="/tutor/find-students?tab=applications"
                    >
                      Quản lý đơn ứng tuyển
                    </Link>
                  </article>
                );
              })}
              {!applications.length && (
                <div className="tutor-classes__empty">
                  <TNMIcon name="empty_offerings" size={48} style={{ margin: '0 auto 0.5rem' }} />
                  <h3>Chưa có đơn ứng tuyển đang chờ</h3>
                  <Link to="/tutor/find-students">Tìm lớp mới</Link>
                </div>
              )}
            </div>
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
            <div className="tutor-classes__grid" aria-label="Danh sách lớp dạy">
              {visibleCurrent.map((group) => (
                <TeachingClassCard key={group.id} group={group} />
              ))}
              {!visibleCurrent.length && (
                <div className="tutor-classes__empty">
                  <TNMIcon name="empty_classes" size={48} style={{ margin: '0 auto 0.5rem' }} />
                  <h3>Chưa có lớp phù hợp</h3>
                  <p>
                    {query
                      ? 'Thử một từ khóa khác.'
                      : 'Các buổi đã xác nhận sẽ xuất hiện tại đây.'}
                  </p>
                  <Link to="/tutor/find-students">Tìm lớp mới</Link>
                </div>
              )}
            </div>
          </section>
        )}

        {show('history') && (
          <section
            className="tutor-classes__group"
            aria-labelledby="tutor-classes-history-title"
            data-class-section="history"
          >
            <div className="tutor-classes__section-heading">
              <h2 id="tutor-classes-history-title">
                Lớp và buổi học đã kết thúc <span>{visibleHistory.length}</span>
              </h2>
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
                      const first = group.lessons[0];
                      const last = group.lessons.at(-1);
                      const done = group.lessons.filter(
                        (lesson) => lesson.status === 'completed',
                      ).length;
                      return (
                        <tr key={group.id}>
                          <td>
                            <strong>{first.subject}</strong>
                            <span>
                              {first.learner || 'Chưa có tên người học'}
                            </span>
                          </td>
                          <td>
                            {dateLabel(last.date)}
                            <span>
                              {timeLabel(last.start)}–{timeLabel(last.end)}
                            </span>
                          </td>
                          <td>
                            {done}/{group.lessons.length} buổi
                          </td>
                          <td>
                            <span
                              className={`tutor-classes__history-status ${last.status === 'cancelled' ? 'is-cancelled' : ''}`}
                            >
                              {last.status === 'completed'
                                ? 'Hoàn tất'
                                : last.status === 'cancelled'
                                  ? 'Đã hủy'
                                  : 'Chờ xác nhận'}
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
                <TNMIcon name="empty_classes" size={48} style={{ margin: '0 auto 0.5rem' }} />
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

        {tab === 'created' && (
          <section className="tutor-classes__empty">
            <TNMIcon name="offerings" size={54} style={{ margin: '0 auto 0.5rem' }} />
            <h2>Lớp do gia sư mở</h2>
            <p>
              Đang chờ kết nối API offering. Không tạo lớp hoặc danh sách học
              viên giả trong bản demo này.
            </p>
            <button type="button" className="tutor-classes__primary" disabled>
              Tạo lớp mới · Chờ API
            </button>
          </section>
        )}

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
          <TNMIcon name="schedule" size={28} />
          <div>
            <strong>Lịch dạy đồng bộ từ những buổi đã xác nhận</strong>
            <p>
              Quản lý lịch rảnh chung cho mọi môn dạy. Lớp do gia sư đăng và quy
              trình chấm điểm bài tập cần API tương ứng trước khi triển khai
              thực tế.
            </p>
          </div>
          <Link to="/tutor/timetable">Mở thời khóa biểu</Link>
        </aside>
      </div>
    </TutorShell>
  );
}
