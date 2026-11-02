import { useRef, useState } from 'react';
import { recordAttendance } from '../../api/attendance.js';
import { financialError } from '../../api/payments.js';
import Button from '../../components/Button.jsx';
import TNMIcon from '../../design-system/TNMIcon.jsx';
import { Camera, MapPin } from 'lucide-react';

export default function AttendanceCapture({ lessonId, disabled, onRecorded }) {
  const [eventType, setEventType] = useState('check_in');
  const [file, setFile] = useState(null), [busy, setBusy] = useState(false), [message, setMessage] = useState(''), [error, setError] = useState('');
  const attempt = useRef(null), inFlight = useRef(false);

  async function submit(event) {
    event.preventDefault(); if (inFlight.current || disabled) return;
    inFlight.current = true; setBusy(true); setError(''); setMessage('');
    try {
      if (!attempt.current) {
        if (!file || !['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || !file.size || file.size > 5242880) throw new Error('Chọn ảnh PNG/JPEG/WebP tối đa 5 MiB.');
        if (!navigator.geolocation) throw new Error('Trình duyệt chưa hỗ trợ vị trí. Hãy dùng trình duyệt hỗ trợ và cho phép truy cập vị trí.');
        const position = await new Promise((resolve, reject) => navigator.geolocation.getCurrentPosition(resolve, reject, { enableHighAccuracy: true, maximumAge: 0, timeout: 10000 }));
        const bitmap = await createImageBitmap(file);
        try {
          const scale = Math.min(1, 1800 / Math.max(bitmap.width, bitmap.height));
          const canvas = document.createElement('canvas'); canvas.width = Math.max(1, Math.round(bitmap.width * scale)); canvas.height = Math.max(1, Math.round(bitmap.height * scale));
          canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
          const photo = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
          if (!photo || photo.size > 5242880) throw new Error('Ảnh sau xử lý vượt 5 MiB. Hãy chọn ảnh nhỏ hơn.');
          attempt.current = { eventType, photo, latitude: position.coords.latitude, longitude: position.coords.longitude, accuracyM: position.coords.accuracy,
            intentOperationId: crypto.randomUUID(), operationId: crypto.randomUUID() };
        } finally { bitmap.close(); }
      }
      const result = await recordAttendance(lessonId, attempt.current);
      if (!result.ok) { setError(financialError(result)); return; }
      attempt.current = null; setFile(null);
      setMessage(`Đã ghi nhận ${eventType === 'check_in' ? 'check-in' : 'check-out'} lúc ${new Date(result.data.recordedAt).toLocaleString('vi-VN')}. ${result.data.verificationResult === 'verified' ? 'Đã xác minh.' : 'Bằng chứng đang chờ xem xét; chưa được coi là điểm danh hợp lệ hoặc đủ điều kiện giải ngân.'}`);
      onRecorded?.();
    } catch (cause) {
      setError(cause?.code === 1 ? 'Bạn chưa cho phép truy cập vị trí. Hãy cấp quyền và thử lại.' : cause?.code === 2 || cause?.code === 3 ? 'Chưa lấy được vị trí hiện tại. Hãy tới nơi có tín hiệu tốt và thử lại.' : cause instanceof DOMException ? 'Không đọc được ảnh. Hãy chọn ảnh hợp lệ và thử lại.' : cause instanceof Error ? cause.message : 'Chưa thể ghi nhận điểm danh. Vui lòng thử lại.');
    } finally { inFlight.current = false; setBusy(false); }
  }

  return (
    <form onSubmit={submit} aria-label="Điểm danh tại lớp" style={{ border: '1px solid #e2e8f0', borderRadius: '16px', padding: '20px', background: '#f8fafc', margin: '14px 0' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '10px' }}>
        <TNMIcon
          name={eventType === 'check_in' ? 'attendance_checkin' : 'attendance_checkout'}
          size={38}
          confirmed={true}
        />
        <h4 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 800, color: '#0f172a' }}>Check-in / Check-out</h4>
      </div>
      <p style={{ margin: '0 0 14px', fontSize: '0.85rem', color: '#475569', lineHeight: 1.5 }}>
        Ảnh bối cảnh học tập và vị trí được lưu riêng tư. Không cần chụp khuôn mặt hoặc giấy tờ. Thời gian do máy chủ ghi nhận; ảnh và GPS không tự chứng minh đã dạy đủ giờ.
      </p>
      <label style={{ display: 'grid', gap: '6px', margin: '10px 0', fontSize: '0.875rem', fontWeight: 600, color: '#334155' }}>
        Thao tác
        <select
          value={eventType}
          disabled={busy || disabled || !!attempt.current}
          onChange={e => { setEventType(e.target.value); setMessage(''); }}
          style={{ padding: '8px 12px', borderRadius: '8px', border: '1px solid #cbd5e1', background: '#fff' }}
        >
          <option value="check_in">Check-in khi đến lớp</option>
          <option value="check_out">Check-out khi kết thúc</option>
        </select>
      </label>
      <label style={{ display: 'grid', gap: '6px', margin: '10px 0', fontSize: '0.875rem', fontWeight: 600, color: '#334155' }}>
        <span style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
          <Camera size={14} aria-hidden="true" /> Ảnh minh chứng
        </span>
        <input
          type="file"
          accept="image/png,image/jpeg,image/webp"
          capture="environment"
          disabled={busy || disabled || !!attempt.current}
          onChange={e => { setFile(e.target.files?.[0] || null); setError(''); setMessage(''); }}
          style={{ padding: '6px', borderRadius: '8px', border: '1px dashed #94a3b8', background: '#fff' }}
        />
      </label>
      {error && <p role="alert" style={{ color: '#dc2626', fontSize: '0.875rem', margin: '8px 0' }}>{error}</p>}
      {message && <p role="status" style={{ color: '#16a34a', fontSize: '0.875rem', margin: '8px 0', fontWeight: 600 }}>{message}</p>}
      <div style={{ display: 'flex', gap: '10px', alignItems: 'center', marginTop: '14px', flexWrap: 'wrap' }}>
        <Button type="submit" disabled={busy || disabled || (!file && !attempt.current)}>
          {busy ? 'Đang ghi nhận…' : attempt.current ? 'Thử lại cùng minh chứng' : 'Lấy vị trí và gửi điểm danh'}
        </Button>
        {attempt.current && !busy && (
          <Button type="button" variant="quiet" onClick={() => { attempt.current = null; setFile(null); setError(''); setMessage('Hãy tải lại trạng thái trước khi chụp lại để kiểm tra lần gửi trước.'); }}>
            Chọn minh chứng mới
          </Button>
        )}
      </div>
    </form>
  );
}
