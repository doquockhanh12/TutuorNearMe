import { weekdays, weeklySlotLabel } from './weeklySchedule.js';

export default function WeeklyScheduleFields({ value, onChange, sessionMinutes }) {
  const slots = value.slots || [];
  const update = next => onChange({ ...value, slots: next });
  return <fieldset className="learner-class-panel">
    <legend>Lịch đề xuất hằng tuần</legend>
    <label>Múi giờ<input aria-label="Múi giờ lịch học" value={value.timezone} onChange={event => onChange({ ...value, timezone: event.target.value })} required /></label>
    {slots.map((slot, index) => <div key={index} className="learner-post-two-fields">
      <label>Ngày học<select aria-label={`Ngày học buổi ${index + 1}`} value={slot.weekday} onChange={event => update(slots.map((item, position) => position === index ? { ...item, weekday: Number(event.target.value) } : item))}>{weekdays.map((day, position) => <option key={day} value={position + 1}>{day}</option>)}</select></label>
      <label>Giờ bắt đầu<input aria-label={`Giờ bắt đầu buổi ${index + 1}`} type="time" value={slot.startsAt} onChange={event => update(slots.map((item, position) => position === index ? { ...item, startsAt: event.target.value } : item))} required /></label>
      <button type="button" onClick={() => update(slots.filter((_, position) => position !== index))}>Xóa buổi {index + 1}</button>
    </div>)}
    <button type="button" onClick={() => update([...slots, { weekday: 1, startsAt: '18:00' }])}>Thêm buổi mỗi tuần</button>
    <p>{slots.length} buổi / tuần × 4 tuần = {slots.length * 4} buổi · {sessionMinutes} phút / buổi.</p>
    {slots.length > 0 && <p>{slots.map(weeklySlotLabel).join(' · ')}</p>}
    <p>Máy chủ xác định ngày bắt đầu và ngày kết thúc sau khi ghép lớp. Lịch đề xuất chưa phải lịch chính thức.</p>
  </fieldset>;
}
