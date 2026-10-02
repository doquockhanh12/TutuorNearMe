import { CalendarDays } from 'lucide-react';
import { weekDays } from '../../data/tutorProfiles.js';
import { calendarSlots, isSlotAvailable, mergeSelectedSlots, rangeLabel, scheduleLabel, slotKey } from './profileSelection.js';

export default function ProfileCalendar({ tutor, selected, onToggle }) {
  const ranges = mergeSelectedSlots(selected);
  return <section className="profile-section" id="profile-calendar">
    <div className="profile-section__heading"><h2><CalendarDays size={21} /> Lịch rảnh trong tuần</h2><span className="profile-calendar-legend">Còn trống</span></div>
    <p>Chọn nhiều ô còn trống, mỗi ô 45 phút. Các ô liền nhau trong cùng ngày tự gộp; nhấn lại để bỏ chọn.</p>
    <div className="profile-calendar-scroll" tabIndex={0} role="region" aria-label="Lịch rảnh từ 7h đến 22h, cuộn để xem đầy đủ">
      <table className="profile-calendar"><caption className="sr-only">Lịch rảnh hàng tuần của {tutor.name}, 20 khung giờ 45 phút từ 7h đến 22h</caption>
        <thead><tr><th scope="col">Khung giờ</th>{weekDays.map((day) => <th scope="col" key={day}>{day}</th>)}</tr></thead>
        <tbody>{calendarSlots.map((slot) => <tr key={slot.start}><th scope="row">{rangeLabel(slot)}</th>{weekDays.map((day, index) => {
          const available = isSlotAvailable(tutor, index, slot);
          const active = selected.includes(slotKey(index, slot.start));
          return <td key={day}><button type="button" disabled={!available} aria-label={`${day}, ${rangeLabel(slot)}${available ? '' : ', không rảnh'}`} aria-pressed={active} onClick={() => onToggle(slotKey(index, slot.start))}>{active ? 'Đã chọn' : available ? 'Còn trống' : '—'}</button></td>;
        })}</tr>)}</tbody>
      </table>
    </div>
    <p className="profile-schedule-feedback" role="status">{ranges.length ? `Đã chọn: ${ranges.map(scheduleLabel).join('; ')}` : 'Chưa chọn khung giờ. Lịch này là dữ liệu demo hàng tuần.'}</p>
  </section>;
}
