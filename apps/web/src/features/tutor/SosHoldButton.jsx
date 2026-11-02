import { useEffect, useRef, useState } from 'react';
import { Siren } from 'lucide-react';
import TNMIcon from '../../design-system/TNMIcon.jsx';

export default function SosHoldButton({ onActivate, disabled = false }) {
  const timer = useRef(null);
  const [holding, setHolding] = useState(false);

  const cancel = () => {
    clearTimeout(timer.current);
    timer.current = null;
    setHolding(false);
  };

  const start = () => {
    if (disabled || timer.current) return;
    setHolding(true);
    timer.current = setTimeout(() => {
      timer.current = null;
      setHolding(false);
      onActivate();
    }, 3000);
  };

  useEffect(() => () => clearTimeout(timer.current), []);

  return (
    <button
      type="button"
      disabled={disabled}
      className={`btn-sos ${holding ? 'is-holding' : ''}`}
      aria-label="SOS KHẨN CẤP"
      title="Giữ 3 giây để tạo cảnh báo SOS demo"
      onPointerDown={start}
      onPointerUp={cancel}
      onPointerCancel={cancel}
      onPointerLeave={cancel}
      onBlur={cancel}
      onKeyDown={(event) => {
        if ((event.key === ' ' || event.key === 'Enter') && !event.repeat) {
          event.preventDefault();
          start();
        }
      }}
      onKeyUp={(event) => {
        if (event.key === ' ' || event.key === 'Enter') {
          event.preventDefault();
          cancel();
        }
      }}
    >
      <TNMIcon name="emergency_sos" size={20} motion="pulse" className="btn-sos__coral-icon" />
      <Siren size={18} className="btn-sos__lucide-icon" />
      <span>{holding ? 'Đang giữ… 3 giây' : 'SOS KHẨN CẤP'}</span>
      {holding && <span className="btn-sos__progress-ring" aria-hidden="true" />}
    </button>
  );
}
