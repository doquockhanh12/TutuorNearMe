import { ArrowRight, X } from 'lucide-react';
import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import useDemoStorage from '../../hooks/useDemoStorage.js';
import { initialLearnerRequests } from '../../data/learner.js';

import { concreteScheduleLabel, mergeSelectedSlots, resolveWeeklyRanges, scheduleLabel } from './profileSelection.js';

function SelectedGroup({ title, items, target, onRemove, optional = false }) {
  return <fieldset className="profile-selection-summary"><legend>{title}{optional ? ' (tùy chọn)' : ' *'}</legend>{items.length ? <div>{items.map((item) => <button type="button" key={item.key} onClick={() => onRemove(item.key)} aria-label={`Bỏ ${item.label}`}>{item.label}<X size={14} aria-hidden="true" /></button>)}</div> : <a href={`#${target}`}>Chọn {title.toLocaleLowerCase('vi-VN')} trong hồ sơ</a>}</fieldset>;
}
const choices = (items) => items.map((item) => ({ key: item, label: item }));

export default function TutorRequestForm({ tutor, selection, onToggle, onRemoveRange }) {
  const navigate = useNavigate();
  const [requests, setRequests] = useDemoStorage('tnm.learnerRequests', initialLearnerRequests);
  const [params] = useSearchParams();
  const [goal, setGoal] = useState(params.get('goal') || '');
  const ranges = mergeSelectedSlots(selection.slots);
  const areaRequired = selection.formats.includes('Tại nhà');
  const ready = selection.subjects.length && ranges.length && selection.formats.length && (!areaRequired || selection.areas.length) && goal.trim();
  const submit = (event) => {
    event.preventDefault();
    if (!ready) return;
    const id = `demo-${Date.now()}`;
    const proposals = resolveWeeklyRanges(ranges);
    setRequests([...requests, { id, tutorId: tutor.id, subjects: selection.subjects, subject: selection.subjects.join(', '), levels: selection.levels, timeRanges: ranges, proposals, schedule: proposals.map(concreteScheduleLabel).join('; '), weeklySchedule: ranges.map(scheduleLabel).join('; '), formats: selection.formats, format: selection.formats.join(', '), areas: selection.areas, goal: goal.trim(), status: 'Chờ phản hồi' }]);
    navigate(`/requests/${id}`);
  };
  return <form className="profile-request" id="profile-request" onSubmit={submit}>
    <span className="eyebrow">BẮT ĐẦU KẾT NỐI</span><h2>Gửi yêu cầu học</h2><p>Các lựa chọn trong hồ sơ tự cập nhật ở đây. Bạn không cần nhập lại.</p>
    <SelectedGroup title="Môn học" items={choices(selection.subjects)} target="profile-subjects" onRemove={(key) => onToggle('subjects', key)} />
    <SelectedGroup title="Cấp độ" optional items={choices(selection.levels)} target="profile-subjects" onRemove={(key) => onToggle('levels', key)} />
    <SelectedGroup title="Khung giờ mong muốn" items={ranges.map((range) => ({ key: `${range.day}:${range.start}`, label: scheduleLabel(range) }))} target="profile-calendar" onRemove={(key) => onRemoveRange(ranges.find((range) => `${range.day}:${range.start}` === key))} />
    <SelectedGroup title="Hình thức học" items={choices(selection.formats)} target="profile-location" onRemove={(key) => onToggle('formats', key)} />
    <SelectedGroup title="Khu vực học" optional={!areaRequired} items={choices(selection.areas)} target="profile-location" onRemove={(key) => onToggle('areas', key)} />
    <label>Mong muốn học tập *<textarea required rows="4" value={goal} onChange={(event) => setGoal(event.target.value)} placeholder="Mục tiêu học, phần cần hỗ trợ và lưu ý cho gia sư..." /></label>
    {!ready && <small>Chọn ít nhất một môn, khung giờ, hình thức và nhập mục tiêu. Học tại nhà cần chọn khu vực.</small>}
    <button className="button button--primary button--md" type="submit" disabled={!ready}>Gửi yêu cầu học <ArrowRight size={17} /></button>
    <small>Yêu cầu demo được lưu trong trình duyệt. Các khung giờ là thời gian bạn đề xuất, chưa phải lịch học được xác nhận.</small>
  </form>;
}
