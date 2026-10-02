import { Link } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import useTutorWorkspace from './TutorWorkspaceState.jsx';
import { weekDates, localDateKey, timetableSlots, cellKey, lessonAt, timeLabel } from '../../data/tutorSchedule.js';
import { scheduleDays, schedulePeriods } from '../../data/tutorDashboardReference.js';

export default function TutorScheduleChecks() {
  const { availability, lessons } = useTutorWorkspace();
  const dates = weekDates();
  const ranges = [[420,720],[720,1020],[1020,1320]];
  const upcoming = lessons.filter((lesson) => dates.some((date) => localDateKey(date) === lesson.date));
  return <section className="reference-panel reference-calendar" id="teaching-calendar" aria-labelledby="teaching-title"><div className="reference-panel__heading"><h2 id="teaching-title">Lịch dạy học</h2><Link to="/tutor/timetable">Chỉnh sửa lịch <ArrowRight size={14}/></Link></div>
    <div className="reference-calendar__scroll"><table className="reference-check-table"><caption className="sr-only">Tổng quan lịch rảnh đã lưu và buổi dạy. Mở thời khóa biểu để sửa từng tiết 45 phút.</caption><thead><tr><th scope="col"><span className="sr-only">Buổi</span></th>{scheduleDays.map((day) => <th scope="col" key={day}>{day}</th>)}</tr></thead><tbody>{schedulePeriods.map((period,periodIndex) => <tr key={period.id}><th scope="row">{period.label}<small>{period.time}</small></th>{dates.map((date,index) => {
      const dateKey = localDateKey(date);
      const [start,end] = ranges[periodIndex];
      const slots = timetableSlots.filter((slot) => slot.start >= start && slot.start < end);
      const available = slots.some((slot) => availability.includes(cellKey(dateKey,slot.index)) && !lessonAt(lessons,dateKey,slot));
      const booked = slots.some((slot) => lessonAt(lessons,dateKey,slot));
      return <td key={dateKey}><Link className="reference-check-target" to="/tutor/timetable" aria-label={`${period.label} ${scheduleDays[index]}, ${available ? 'có lịch rảnh' : 'chưa có lịch rảnh'}${booked ? ', có buổi dạy' : ''}`}><input type="checkbox" checked={available} disabled aria-hidden="true" tabIndex={-1}/>{booked && <span className="reference-check-booked" aria-hidden="true"/>}</Link></td>;
    })}</tr>)}</tbody></table></div>
    <div className="reference-calendar__legend"><span><i className="reference-legend-check"/>Có lịch rảnh</span><span><i className="reference-legend-booked"/>Có buổi học</span></div><p className="reference-calendar__help">Chỉnh sửa và lưu lịch rảnh theo từng tiết 45 phút trong thời khóa biểu.</p>
    <div className="reference-calendar__lesson"><h3>Buổi dạy trong tuần ({upcoming.length})</h3>{upcoming.slice(0,3).map((lesson) => <p key={lesson.id}><strong>{lesson.subject}</strong><br/>{lesson.date.split('-').reverse().join('/')} · {timeLabel(lesson.start)}–{timeLabel(lesson.end)}</p>)}{!upcoming.length && <p>Chưa có buổi dạy trong tuần.</p>}</div><Link className="reference-calendar__all" to="/tutor/timetable">Xem toàn bộ thời khóa biểu <ArrowRight size={14}/></Link>
  </section>;
}
