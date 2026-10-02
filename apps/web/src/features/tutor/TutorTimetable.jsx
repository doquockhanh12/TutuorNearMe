import { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, Save, Check } from 'lucide-react';
import Button from '../../components/Button.jsx';
import { TutorShell } from './TutorPages.jsx';
import useTutorWorkspace from './TutorWorkspaceState.jsx';
import { timetableDays, timetableSlots, weekDates, localDateKey, timeLabel, cellKey, lessonAt } from '../../data/tutorSchedule.js';
import './timetable.css';

const statuses = { confirmed: 'Đã xác nhận', upcoming: 'Sắp diễn ra', pending: 'Chờ xác nhận', completed: 'Hoàn tất' };
export function TimetableBoard() {
  const { lessons, availability, saveAvailability, completeLesson } = useTutorWorkspace();
  const [offset, setOffset] = useState(0);
  const [changes, setChanges] = useState({});
  const [selectedId, setSelectedId] = useState(null);
  const [saved, setSaved] = useState(false);
  const dates = weekDates(offset);
  const selected = lessons.find((lesson) => lesson.id === selectedId);
  const dirty = Object.keys(changes).length > 0;
  useEffect(() => { if (!dirty) return; const warn = (event) => { event.preventDefault(); event.returnValue = ''; }; window.addEventListener('beforeunload', warn); return () => window.removeEventListener('beforeunload', warn); }, [dirty]);
  const toggle = (key) => { const checked = changes[key] ?? availability.includes(key); setChanges((current) => { const next = { ...current }; if (!checked === availability.includes(key)) delete next[key]; else next[key] = !checked; return next; }); setSaved(false); };
  const save = () => { saveAvailability(changes); setChanges({}); setSaved(true); };
  return <section className="teaching-timetable" aria-label="Thời khóa biểu lịch dạy và lịch rảnh">
    <div className="teaching-timetable__toolbar"><div className="teaching-timetable__week"><Button variant="secondary" size="sm" aria-label="Tuần trước" onClick={() => setOffset((value) => value - 1)}><ChevronLeft size={18}/></Button><strong>Tuần: {dates[0].toLocaleDateString('vi-VN')} – {dates[6].toLocaleDateString('vi-VN')}</strong><Button variant="secondary" size="sm" aria-label="Tuần sau" onClick={() => setOffset((value) => value + 1)}><ChevronRight size={18}/></Button>{offset !== 0 && <Button variant="quiet" size="sm" onClick={() => setOffset(0)}>Tuần này</Button>}</div><span>20 tiết / ngày · 45 phút / tiết</span></div>
    <div className="teaching-timetable__legend"><span><i className="legend-unselected"/>Chưa chọn</span><span><i className="legend-available"/>Lịch rảnh</span><span><i className="legend-lesson"/>Lịch dạy</span><p>Nhấn ô chưa chọn để thêm lịch rảnh. Nhấn buổi dạy để xem chi tiết.</p></div>
    {dirty && <div className="teaching-timetable__save"><p role="status">Bạn có thay đổi lịch rảnh chưa lưu ({Object.keys(changes).length} ô).</p><div><Button variant="secondary" onClick={() => { setChanges({}); setSaved(false); }}>Hủy thay đổi</Button><Button onClick={save}><Save size={18}/>Lưu lịch</Button></div></div>}
    {saved && !dirty && <p className="teaching-timetable__saved" role="status"><Check size={16}/>Đã lưu lịch rảnh trong trình duyệt.</p>}
    <div className="teaching-timetable__scroll" tabIndex="0" role="region" aria-label="Bảng lịch tuần, có thể cuộn ngang trên màn hình nhỏ"><table className="teaching-timetable__table"><caption className="sr-only">Từ 07:00 đến 22:00, mỗi hàng 45 phút. Lịch dạy chỉ được hệ thống cập nhật khi nhận yêu cầu.</caption><thead><tr><th scope="col">Khung giờ</th>{dates.map((date,index) => <th scope="col" key={localDateKey(date)}>{timetableDays[index]}<small>{date.toLocaleDateString('vi-VN',{day:'2-digit',month:'2-digit'})}</small></th>)}</tr></thead><tbody>{timetableSlots.map((slot) => <tr key={slot.index}><th scope="row"><strong>Tiết {slot.index + 1}</strong><small>{timeLabel(slot.start)}–{timeLabel(slot.end)}</small></th>{dates.map((date,index) => { const dateKey = localDateKey(date); const key = cellKey(dateKey, slot.index); const lesson = lessonAt(lessons,dateKey,slot); const available = changes[key] ?? availability.includes(key); const label = `${timetableDays[index]} ${date.toLocaleDateString('vi-VN')}, ${timeLabel(slot.start)}–${timeLabel(slot.end)}`; return <td key={key}>{lesson ? <button type="button" className={`timetable-cell timetable-cell--lesson timetable-cell--${lesson.status}`} aria-label={`${label}, ${lesson.subject}, ${lesson.learner}, ${statuses[lesson.status]}`} onClick={() => setSelectedId(lesson.id)}><strong>{lesson.subject}</strong><span>{lesson.learner}</span><small>{statuses[lesson.status]}</small></button> : <button type="button" className={`timetable-cell ${available ? 'timetable-cell--available' : ''}`} aria-label={`${label}, ${available ? 'Lịch rảnh' : 'Chưa chọn'}`} aria-pressed={available} onClick={() => toggle(key)}>{available ? <><Check size={16}/><span>Lịch rảnh</span></> : <span className="sr-only">Thêm lịch rảnh</span>}</button>}</td>; })}</tr>)}</tbody></table></div>
    {selected && <section className="teaching-timetable__detail" aria-label="Chi tiết buổi dạy"><div><h2>{selected.subject} · {selected.learner}</h2><p>{selected.date.split('-').reverse().join('/')} · {timeLabel(selected.start)}–{timeLabel(selected.end)} · {selected.place}</p><span>{statuses[selected.status]}</span></div><div>{selected.status === 'confirmed' && <Button variant="secondary" size="sm" onClick={() => completeLesson(selected.id)}>Đánh dấu hoàn tất</Button>}<Button variant="quiet" size="sm" onClick={() => setSelectedId(null)}>Đóng chi tiết</Button></div></section>}
    <p className="teaching-timetable__note">Lịch dạy được thêm tự động sau khi chấp nhận yêu cầu có giờ cụ thể. Dữ liệu đang được mô phỏng trong prototype.</p>
  </section>;
}
export default function TutorTimetable() { return <TutorShell title="Lịch dạy học" subtitle="Xem lịch dạy và lịch rảnh từ 07:00 đến 22:00. Chọn ô trống, sau đó lưu lịch rảnh."><TimetableBoard/></TutorShell>; }
