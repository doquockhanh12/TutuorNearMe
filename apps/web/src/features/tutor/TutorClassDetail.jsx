import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  BookOpen,
  CalendarDays,
  CheckCircle2,
  Clock,
  FileText,
  MapPin,
  Users,
  Video,
} from 'lucide-react';
import { TutorShell } from './TutorPages.jsx';
import useTutorWorkspace from './TutorWorkspaceState.jsx';
import { groupTutorLessons, isSpecificAddress } from './TutorClasses.jsx';
import { formatFee } from '../../data/tutorClassSearch.js';
import { timeLabel } from '../../data/tutorSchedule.js';
import LessonDetailModal from './LessonDetailModal.jsx';
import './tutor-classes-stitch.css';

const statusLabel = {
  confirmed: 'Đã xác nhận',
  upcoming: 'Sắp diễn ra',
  scheduled: 'Đã lên lịch',
  completed: 'Hoàn tất',
  cancelled: 'Đã hủy',
  pending: 'Chờ xác nhận',
};
const dateLabel = (date) =>
  new Date(`${date}T12:00:00`).toLocaleDateString('vi-VN', {
    weekday: 'long',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });

export default function TutorClassDetail() {
  const { id } = useParams();
  const { lessons, saveLessonNotes, completeLesson } = useTutorWorkspace();
  const [selectedLessonId, setSelectedLessonId] = useState(null);
  const group = groupTutorLessons(lessons).find(
    (item) => item.id === id || item.lessons.some((lesson) => lesson.id === id || lesson.requestId === id),
  );
  const selectedLesson = lessons.find(
    (lesson) => lesson.id === selectedLessonId,
  );
  if (!group)
    return (
      <TutorShell title="Chi tiết lớp học">
        <section className="tutor-classes__empty">
          <BookOpen size={32} />
          <h2>Không tìm thấy lớp học của bạn</h2>
          <p>Lớp không tồn tại hoặc không thuộc tài khoản gia sư hiện tại.</p>
          <Link to="/tutor/classes">Về danh sách lớp dạy</Link>
        </section>
      </TutorShell>
    );
  const first = group.lessons[0];
  const next =
    group.lessons.find((lesson) =>
      ['confirmed', 'upcoming', 'scheduled'].includes(lesson.status),
    ) || group.lessons.at(-1);
  const done = group.lessons.filter(
    (lesson) => lesson.status === 'completed',
  ).length;
  const fees = [...new Set(group.lessons.map((lesson) => lesson.sessionFee))];
  const online = /online/i.test(next.format || next.place || '');
  return (
    <TutorShell
      title={`${first.subject}${first.level ? ` · ${first.level}` : ''}`}
      subtitle={`Lớp của ${first.learner || 'người học chưa có tên'} · Theo dõi nội dung và tiến độ từ dữ liệu demo.`}
    >
      <div className="tutor-class-detail">
        <Link className="tutor-class-detail__back" to="/tutor/classes">
          ← Quản lý lớp dạy
        </Link>
        <div className="tutor-class-detail__metrics">
          <article>
            <span>Tiến độ học tập</span>
            <strong>
              {done}/{group.lessons.length} buổi
            </strong>
            <progress
              aria-label="Tiến độ lớp học"
              value={done}
              max={group.lessons.length}
            />
          </article>
          <article>
            <span>Hình thức học</span>
            <strong>{online ? 'Trực tuyến' : 'Trực tiếp'}</strong>
            <small>{next.place || 'Chưa có địa điểm'}</small>
          </article>
          <article>
            <span>Học phí đã xác nhận</span>
            <strong>
              {fees.length === 1 && Number.isFinite(fees[0])
                ? formatFee(fees[0])
                : 'Theo từng buổi'}
            </strong>
            <small>Giữ nguyên học phí buổi học đã chốt</small>
          </article>
          <article>
            <span>Buổi học trong hồ sơ</span>
            <strong>{group.lessons.length} buổi</strong>
            <small>Không có đối soát ngân hàng thực tế</small>
          </article>
        </div>
        <div className="tutor-class-detail__layout">
          <div className="tutor-class-detail__content">
            <section className="tutor-class-detail__panel">
              <div className="tutor-class-detail__section-title">
                <span className="tutor-class-detail__icon">
                  <Video />
                </span>
                <div>
                  <h2>Phòng học & Thông tin buổi dạy</h2>
                  <p>Chuẩn bị cho buổi học đã xác nhận.</p>
                </div>
              </div>
              <div className="tutor-class-detail__room">
                <div>
                  <span className="tutor-classes__eyebrow">
                    {statusLabel[next.status] || next.status}
                  </span>
                  <h3>{dateLabel(next.date)}</h3>
                  <p>
                    {timeLabel(next.start)}–{timeLabel(next.end)} ·{' '}
                    {next.place || 'Chưa có địa điểm'}
                  </p>
                </div>
                <button
                  className="tutor-classes__primary"
                  type="button"
                  onClick={() => setSelectedLessonId(next.id)}
                >
                  Mở chi tiết buổi học
                </button>
              </div>
              {online && (
                <p className="tutor-class-detail__hint">
                  Phòng học trực tuyến hiện là demo. Không kết nối Google
                  Meet/Zoom thực tế.
                </p>
              )}
            </section>
            <section className="tutor-class-detail__panel">
              <div className="tutor-class-detail__section-title">
                <span className="tutor-class-detail__icon is-amber">
                  <FileText />
                </span>
                <div>
                  <h2>Quản lý & Chấm bài tập về nhà</h2>
                  <p>Theo dõi tài liệu và bài làm đã có trong từng buổi học.</p>
                </div>
              </div>
              <div className="tutor-class-detail__homework">
                {group.lessons.flatMap((lesson) =>
                  (lesson.materials || []).map((file, index) => (
                    <article key={`${lesson.id}-${index}`}>
                      <FileText size={20} />
                      <div>
                        <strong>{file.name}</strong>
                        <small>Buổi {dateLabel(lesson.date)}</small>
                      </div>
                      {file.dataUrl && (
                        <a href={file.dataUrl} download={file.name}>
                          Tải tài liệu
                        </a>
                      )}
                    </article>
                  )),
                )}
                {group.lessons.flatMap((lesson) =>
                  (lesson.submissions || []).map((file, index) => (
                    <article key={lesson.id + '-submission-' + index}>
                      <FileText size={20} />
                      <div>
                        <strong>{file.name || 'Bài làm của học viên'}</strong>
                        <small>Bài nộp của buổi {dateLabel(lesson.date)}</small>
                      </div>
                      {file.dataUrl && (
                        <a href={file.dataUrl} download={file.name}>
                          Tải bài làm
                        </a>
                      )}
                    </article>
                  )),
                )}
              </div>
              {!group.lessons.some(
                (lesson) =>
                  lesson.materials?.length || lesson.submissions?.length,
              ) && (
                <p className="tutor-class-detail__hint">
                  Chưa có tài liệu hoặc bài nộp. Mở chi tiết buổi học để thêm
                  tài liệu demo.
                </p>
              )}
              <div className="tutor-class-detail__grading">
                <label>
                  Điểm số (thang điểm 10)
                  <input
                    type="number"
                    min="0"
                    max="10"
                    disabled
                    placeholder="Chưa có điểm"
                  />
                </label>
                <label>
                  Nhận xét & Hướng dẫn sửa bài
                  <textarea
                    rows={3}
                    disabled
                    placeholder="Chức năng chấm điểm chưa tích hợp API và contract được duyệt."
                  />
                </label>
              </div>
              <p className="tutor-class-detail__hint">
                Chấm điểm, tạo bài tập có hạn nộp và gửi kết quả tới phụ huynh:
                chưa tích hợp API. Không tạo điểm số hay thông báo giả.
              </p>
            </section>
            <section className="tutor-class-detail__panel">
              <div className="tutor-class-detail__section-title">
                <span className="tutor-class-detail__icon">
                  <BookOpen />
                </span>
                <div>
                  <h2>Nhật ký & Đánh giá từng buổi học</h2>
                  <p>
                    Ghi chú riêng của gia sư được hiển thị trong không gian của
                    bạn.
                  </p>
                </div>
              </div>
              <ol className="tutor-class-detail__journal">
                {group.lessons.map((lesson, index) => (
                  <li key={lesson.id}>
                    <span
                      className={`tutor-class-detail__journal-dot ${lesson.status === 'completed' ? 'is-complete' : ''}`}
                    >
                      {lesson.status === 'completed' ? (
                        <CheckCircle2 size={17} />
                      ) : (
                        index + 1
                      )}
                    </span>
                    <article>
                      <div className="tutor-classes__card-top">
                        <h3>
                          Buổi {index + 1} · {dateLabel(lesson.date)}
                        </h3>
                        <span className="tutor-class-detail__status">
                          {statusLabel[lesson.status] || lesson.status}
                        </span>
                      </div>
                      <p>
                        {timeLabel(lesson.start)}–{timeLabel(lesson.end)} ·{' '}
                        {Number.isFinite(lesson.sessionFee)
                          ? `${formatFee(lesson.sessionFee)} / buổi`
                          : 'Chưa có học phí'}
                      </p>
                      {lesson.progress && (
                        <p className="tutor-class-detail__record">
                          {lesson.progress}
                        </p>
                      )}
                      {lesson.notes && (
                        <p className="tutor-class-detail__record">
                          <strong>Ghi chú riêng:</strong> {lesson.notes}
                        </p>
                      )}
                      <button
                        className="tutor-class-detail__link"
                        type="button"
                        onClick={() => setSelectedLessonId(lesson.id)}
                      >
                        Xem buổi học & Cập nhật nhật ký
                      </button>
                    </article>
                  </li>
                ))}
              </ol>
            </section>
          </div>
          <aside className="tutor-class-detail__sidebar">
            <section className="tutor-class-detail__panel">
              <span className="tutor-classes__eyebrow">HỌC VIÊN CỦA LỚP</span>
              <div className="tutor-class-detail__student">
                <span>
                  <Users size={26} />
                </span>
                <div>
                  <h3>{first.learner || 'Chưa có tên người học'}</h3>
                  <p>{first.level || 'Chưa có cấp học'}</p>
                </div>
              </div>
              {isSpecificAddress(next.place || next.address) && (
                <p>
                  <MapPin size={16} />
                  {next.place || next.address}
                </p>
              )}
            </section>
            <section className="tutor-class-detail__panel">
              <h2>Lịch dạy cố định</h2>
              <div className="tutor-class-detail__slot">
                <CalendarDays size={18} />
                <div>
                  <strong>{dateLabel(next.date)}</strong>
                  <span>
                    <Clock size={14} />
                    {timeLabel(next.start)}–{timeLabel(next.end)}
                  </span>
                </div>
              </div>
              <Link className="tutor-class-detail__link" to="/tutor/timetable">
                Xem toàn bộ thời khóa biểu
              </Link>
            </section>
            <section className="tutor-class-detail__panel">
              <h2>Tác vụ & Trợ giúp nhanh</h2>
              <Link className="tutor-class-detail__quick" to="/messages">
                Hộp thư lớp học →
              </Link>
              <Link className="tutor-class-detail__quick" to="/tutor/wallet">
                Xem ví thu nhập demo →
              </Link>
              <Link className="tutor-class-detail__quick" to="/help">
                Trung tâm trợ giúp →
              </Link>
            </section>
          </aside>
        </div>
      </div>
      {selectedLesson && (
        <LessonDetailModal
          key={selectedLesson.id}
          lesson={selectedLesson}
          onClose={() => setSelectedLessonId(null)}
          onSaveNotes={saveLessonNotes}
          onComplete={completeLesson}
        />
      )}
    </TutorShell>
  );
}
