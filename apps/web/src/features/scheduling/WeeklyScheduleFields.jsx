import { weekdays, weeklySlotLabel } from './weeklySchedule.js';
import TNMIcon from '../../design-system/TNMIcon.jsx';
import { Plus, Trash2, Calendar, Globe, Clock, Info } from 'lucide-react';

export default function WeeklyScheduleFields({ value, onChange, sessionMinutes }) {
  const slots = value.slots || [];
  const update = next => onChange({ ...value, slots: next });

  return (
    <fieldset className="learner-class-panel" style={{ borderRadius: '20px', border: '1px solid var(--border-default-color, #e2e8f0)', padding: '24px', background: 'var(--surface-card, #ffffff)', boxShadow: 'var(--shadow-sm, 0 4px 16px rgba(15, 23, 42, 0.03))' }}>
      <legend style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', padding: '0 8px', fontWeight: 800, fontSize: '1.05rem', color: 'var(--text-primary, #0f172a)' }}>
        <TNMIcon name="schedule" size={28} />
        <span>Lịch đề xuất hằng tuần</span>
      </legend>

      <div style={{ margin: '12px 0 16px' }}>
        <label style={{ display: 'grid', gap: '6px', fontWeight: 600, fontSize: '0.875rem', color: 'var(--text-secondary, #334155)' }}>
          <span style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            <Globe size={14} color="var(--text-muted, #64748b)" aria-hidden="true" /> Múi giờ
          </span>
          <input
            style={{ borderRadius: '10px', border: '1px solid var(--border-strong, #cbd5e1)', padding: '10px 14px', fontSize: '0.9rem', background: 'var(--surface-warm, #ffffff)', color: 'var(--text-primary, #0f172a)' }}
            aria-label="Múi giờ lịch học"
            value={value.timezone}
            onChange={event => onChange({ ...value, timezone: event.target.value })}
            required
          />
        </label>
      </div>

      <div style={{ display: 'grid', gap: '14px', margin: '16px 0' }}>
        {slots.map((slot, index) => (
          <div
            key={index}
            className="learner-post-two-fields"
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              alignItems: 'flex-end',
              gap: '12px',
              padding: '14px 16px',
              borderRadius: '14px',
              background: 'var(--surface-warm, #f8fafc)',
              border: '1px solid var(--border-default-color, #e2e8f0)',
            }}
          >
            <label style={{ flex: '1 1 180px', display: 'grid', gap: '6px', fontSize: '0.85rem', fontWeight: 600, color: 'var(--text-secondary, #334155)' }}>
              <span style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                <Calendar size={13} color="var(--text-muted, #64748b)" aria-hidden="true" /> Ngày học
              </span>
              <select
                aria-label={`Ngày học buổi ${index + 1}`}
                value={slot.weekday}
                onChange={event => update(slots.map((item, position) => position === index ? { ...item, weekday: Number(event.target.value) } : item))}
                style={{ borderRadius: '8px', border: '1px solid var(--border-strong, #cbd5e1)', padding: '8px 12px', background: 'var(--surface-card, #ffffff)', color: 'var(--text-primary, #0f172a)', minHeight: '40px' }}
              >
                {weekdays.map((day, position) => (
                  <option key={day} value={position + 1}>{day}</option>
                ))}
              </select>
            </label>

            <label style={{ flex: '1 1 140px', display: 'grid', gap: '6px', fontSize: '0.85rem', fontWeight: 600, color: 'var(--text-secondary, #334155)' }}>
              <span style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                <Clock size={13} color="var(--text-muted, #64748b)" aria-hidden="true" /> Giờ bắt đầu
              </span>
              <input
                aria-label={`Giờ bắt đầu buổi ${index + 1}`}
                type="time"
                value={slot.startsAt}
                onChange={event => update(slots.map((item, position) => position === index ? { ...item, startsAt: event.target.value } : item))}
                required
                style={{ borderRadius: '8px', border: '1px solid var(--border-strong, #cbd5e1)', padding: '8px 12px', background: 'var(--surface-card, #ffffff)', color: 'var(--text-primary, #0f172a)', minHeight: '40px' }}
              />
            </label>

            <button
              type="button"
              onClick={() => update(slots.filter((_, position) => position !== index))}
              className="button button--secondary button--sm"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                color: 'var(--status-danger, #dc2626)',
                borderColor: 'var(--status-danger-border, #fca5a5)',
                background: 'var(--surface-card, #fff)',
                minHeight: '40px',
                borderRadius: '8px',
                padding: '0 12px',
              }}
            >
              <Trash2 size={14} aria-hidden="true" /> Xóa buổi {index + 1}
            </button>
          </div>
        ))}
      </div>

      <div style={{ margin: '14px 0' }}>
        <button
          type="button"
          onClick={() => update([...slots, { weekday: 1, startsAt: '18:00' }])}
          className="button button--primary button--sm"
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '8px',
            borderRadius: '9999px',
            padding: '8px 18px',
            fontWeight: 700,
          }}
        >
          <Plus size={15} aria-hidden="true" /> Thêm buổi mỗi tuần
        </button>
      </div>

      <div style={{ marginTop: '16px', padding: '12px 16px', borderRadius: '12px', background: 'var(--surface-pill-neutral, #f1f5f9)', borderLeft: '3px solid var(--accent-sky, #2563eb)' }}>
        <p style={{ margin: '0 0 4px', fontWeight: 700, fontSize: '0.9rem', color: 'var(--text-primary, #1e293b)' }}>
          {slots.length} buổi / tuần × 4 tuần = {slots.length * 4} buổi · {sessionMinutes} phút / buổi.
        </p>
        {slots.length > 0 && (
          <p style={{ margin: '4px 0', fontSize: '0.85rem', color: 'var(--text-secondary, #475569)' }}>
            {slots.map(weeklySlotLabel).join(' · ')}
          </p>
        )}
        <p style={{ margin: '6px 0 0', fontSize: '0.8rem', color: 'var(--text-muted, #64748b)', display: 'flex', alignItems: 'center', gap: '5px' }}>
          <Info size={13} aria-hidden="true" />
          Máy chủ xác định ngày bắt đầu và ngày kết thúc sau khi ghép lớp. Lịch đề xuất chưa phải lịch chính thức.
        </p>
      </div>
    </fieldset>
  );
}
