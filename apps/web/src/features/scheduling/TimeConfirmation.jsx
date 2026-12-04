import { useMemo, useState } from 'react';
import useDialogFocus from '../../hooks/useDialogFocus.js';
import { shortDate, timeLabel } from '../../data/tutorSchedule.js';
import TNMIcon from '../../design-system/TNMIcon.jsx';
import { Clock, Calendar, Check, X } from 'lucide-react';

const parse24HourTime = (value) => {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(value.trim());
  if (!match) return null;
  return Number(match[1]) * 60 + Number(match[2]);
};

export default function TimeConfirmation({ candidate, duration, title, action, onClose, onConfirm }) {
  const [startText, setStartText] = useState(() => timeLabel(candidate.start));
  const [error, setError] = useState('');
  const ref = useDialogFocus(onClose);
  const start = useMemo(() => parse24HourTime(startText), [startText]);

  const confirm = () => {
    if (start === null) {
      setError('Nhập giờ theo định dạng 24 giờ HH:mm, ví dụ 16:15.');
      return;
    }
    const failure = onConfirm({ ...candidate, start, end: start + duration });
    if (failure) setError(failure);
    else onClose();
  };

  return (
    <div className="schedule-confirm-overlay">
      <section
        ref={ref}
        className="schedule-confirm"
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby="schedule-confirm-title"
      >
        <div style={{ display: 'flex', alignItems: 'flex-start', gap: '14px', marginBottom: '14px' }}>
          <div style={{ flexShrink: 0, marginTop: '2px' }}>
            <TNMIcon name="schedule" size={44} />
          </div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <h3 id="schedule-confirm-title" style={{ margin: 0, fontSize: '1.2rem', fontWeight: 800, color: 'var(--text-primary, #0f172a)' }}>
              {title}
            </h3>
            <p style={{ margin: '4px 0 0', display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.875rem', color: 'var(--text-muted, #64748b)' }}>
              <Calendar size={14} aria-hidden="true" />
              <span>{shortDate(candidate.date)}</span>
              <span>·</span>
              <Clock size={14} aria-hidden="true" />
              <span>{duration} phút</span>
            </p>
          </div>
        </div>

        <label style={{ display: 'grid', gap: '6px', margin: '16px 0 12px', fontWeight: 600, fontSize: '0.9rem', color: 'var(--text-secondary, #334155)' }}>
          Giờ bắt đầu
          <input
            className="schedule-confirm-time-input"
            type="text"
            inputMode="numeric"
            autoComplete="off"
            maxLength={5}
            placeholder="HH:mm"
            value={startText}
            onChange={(event) => {
              setStartText(event.target.value);
              setError('');
            }}
            aria-label="Giờ bắt đầu theo định dạng 24 giờ"
          />
        </label>

        <p style={{ margin: '0 0 14px', fontSize: '0.9rem', color: 'var(--text-secondary, #475569)' }}>
          Kết thúc: <strong style={{ color: 'var(--text-primary, #0f172a)' }}>{start === null ? '--:--' : timeLabel(start + duration)}</strong>
        </p>

        {error && <p className="schedule-error" role="alert">{error}</p>}

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '20px' }}>
          <button className="button button--secondary button--sm" type="button" onClick={onClose}>
            <X size={14} aria-hidden="true" /> Hủy
          </button>
          <button className="button button--primary button--sm" type="button" onClick={confirm}>
            <Check size={14} aria-hidden="true" /> {action}
          </button>
        </div>
      </section>
    </div>
  );
}
