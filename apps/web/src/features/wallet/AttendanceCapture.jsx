import { useEffect, useRef, useState } from 'react';
import {
  createAttendanceCaptureIntent,
  fetchAttendanceCaptureStatus,
  finalizeAttendanceCapture,
  normalizeAttendanceCapture,
  submitAttendanceGpsAttempt,
  uploadAttendancePhoto,
} from '../../api/attendance.js';
import { financialError } from '../../api/payments.js';
import Button from '../../components/Button.jsx';
import TNMIcon from '../../design-system/TNMIcon.jsx';
import { Camera, CheckCircle2, Clock, MapPin, RefreshCw, ShieldAlert } from 'lucide-react';

const gpsOutcomeLabel = {
  measured: 'Đã đo GPS',
  timeout: 'Hết thời gian định vị',
  unavailable: 'Không có tín hiệu vị trí',
};

const anomalyLabel = code => ({
  geofence_review_required: 'Ngoài vùng 50 m / sai số > 20 m (chờ xem xét)',
  gps_unavailable: 'Không lấy được tọa độ GPS hợp lệ (chờ xem xét)',
  check_in_after_scheduled_end: 'Check-in sau giờ kết thúc dự kiến',
  check_in_unverified: 'Check-in trước đó chưa được xác minh',
  insufficient_recorded_duration: 'Thời lượng ghi nhận ngắn hơn dự kiến',
}[code] || code);

function formatRemaining(ms) {
  if (ms == null) return '';
  const totalSec = Math.max(0, Math.ceil(ms / 1000));
  const min = String(Math.floor(totalSec / 60)).padStart(2, '0');
  const sec = String(totalSec % 60).padStart(2, '0');
  return `${min}:${sec}`;
}

async function normalizeImageToPng(file) {
  if (!file || !['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || !file.size || file.size > 5242880) {
    throw new Error('Chọn ảnh PNG/JPEG/WebP tối đa 5 MiB.');
  }
  const bitmap = await createImageBitmap(file);
  try {
    const scale = Math.min(1, 1800 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
    if (!blob || blob.size > 5242880) {
      throw new Error('Ảnh sau xử lý vượt 5 MiB. Hãy chọn ảnh nhỏ hơn.');
    }
    return blob;
  } finally {
    bitmap.close();
  }
}

async function acquireGeolocation() {
  if (typeof navigator === 'undefined' || !navigator.geolocation) {
    return { outcome: 'unavailable' };
  }
  try {
    const position = await new Promise((resolve, reject) =>
      navigator.geolocation.getCurrentPosition(resolve, reject, {
        enableHighAccuracy: true,
        maximumAge: 0,
        timeout: 10000,
      })
    );
    return {
      outcome: 'measured',
      latitude: position.coords.latitude,
      longitude: position.coords.longitude,
      accuracyM: position.coords.accuracy,
    };
  } catch (err) {
    if (err?.code === 1) return { outcome: 'permission_denied' };
    if (err?.code === 3) return { outcome: 'timeout' };
    return { outcome: 'unavailable' };
  }
}

export default function AttendanceCapture({ lessonId, attendance, attendanceGroup, disabled, onRecorded }) {
  const existingEvents = attendance?.events || [];
  const hasNonRejectedCheckIn = existingEvents.some(e => e.eventType === 'check_in' && e.verificationResult !== 'rejected');
  const hasCheckInRecord = existingEvents.some(e => e.eventType === 'check_in');
  const hasCheckOutRecord = existingEvents.some(e => e.eventType === 'check_out');

  const members = attendanceGroup?.groupLessonIds;
  const canCheckIn = !members || members[0] === lessonId;
  const canCheckOut = !members || members.at(-1) === lessonId;
  const [eventType, setEventType] = useState(!canCheckIn || (canCheckOut && hasCheckInRecord && !hasCheckOutRecord) ? 'check_out' : 'check_in');
  const [file, setFile] = useState(null);
  const [capture, setCapture] = useState(null);
  const [uploaded, setUploaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [nowMs, setNowMs] = useState(() => Date.now());

  const inFlight = useRef(false);
  const photoBlobRef = useRef(null);
  const intentOpRef = useRef(null);
  const lastGpsAttemptRef = useRef(null);
  const finalizeOpRef = useRef(null);

  useEffect(() => {
    if (!capture?.expiresAt || capture.state === 'completed') return undefined;
    setNowMs(Date.now());
    const timer = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [capture?.expiresAt, capture?.state]);

  const ttlMs = capture?.expiresAt ? Math.max(0, Date.parse(capture.expiresAt) - nowMs) : null;
  const isExpired = Boolean(capture && (capture.state === 'expired' || (ttlMs !== null && ttlMs <= 0)));
  const attemptsUsed = capture?.gpsAttemptsUsed ?? capture?.attemptCount ?? 0;
  const maxAttempts = capture?.maxGpsAttempts ?? 3;
  const latestGps = capture?.gpsAttempts?.length ? capture.gpsAttempts[capture.gpsAttempts.length - 1] : null;
  const gpsRequired = capture ? capture.gpsRequired !== false : attendance?.format !== 'online';
  const readyToFinalize = Boolean(capture && (!gpsRequired || capture.gpsReady));
  const activeStep = !capture ? 1 : !uploaded ? 2 : readyToFinalize ? 4 : 3;

  function resetLocalCapture(notice = '') {
    setCapture(null);
    setUploaded(false);
    setFile(null);
    setError('');
    setMessage(notice);
    photoBlobRef.current = null;
    intentOpRef.current = null;
    lastGpsAttemptRef.current = null;
    finalizeOpRef.current = null;
  }

  function applyCompletedResult(finalData) {
    const recordedTime = finalData?.recordedAt
      ? new Date(finalData.recordedAt).toLocaleString('vi-VN')
      : 'vừa xong';
    const isVerified = finalData?.verificationResult === 'verified';
    const flags = (finalData?.anomalyFlags || []).map(anomalyLabel).join('; ');
    const distanceInfo = finalData?.distanceM != null ? ` Khoảng cách ghi nhận: ${Number(finalData.distanceM).toFixed(1)} m.` : '';
    const statusText = isVerified
      ? 'Đã xác minh hợp lệ.'
      : `Đang chờ Admin xem xét (pending)${flags ? `: ${flags}` : ''}; chưa được coi là điểm danh hợp lệ hoặc đủ điều kiện giải ngân.`;
    resetLocalCapture(`Đã ghi nhận ${eventType === 'check_in' ? 'check-in' : 'check-out'} lúc ${recordedTime}.${distanceInfo} ${statusText}`);
    onRecorded?.();
  }

  async function ensureStepA() {
    if (capture && !isExpired) return capture;
    if (intentOpRef.current?.eventType !== eventType) {
      intentOpRef.current = { eventType, operationId: crypto.randomUUID(), groupRevision: attendanceGroup?.groupRevision };
    }
    const res = await createAttendanceCaptureIntent(lessonId, intentOpRef.current);
    if (!res.ok) {
      setError(financialError(res));
      return null;
    }
    const normalized = normalizeAttendanceCapture(res.data);
    setCapture(normalized);
    if (normalized.state === 'completed' && normalized.result) {
      applyCompletedResult(normalized.result);
      return null;
    }
    return normalized;
  }

  async function ensureStepB(activeCapture) {
    if (uploaded) return true;
    if (!photoBlobRef.current) {
      photoBlobRef.current = await normalizeImageToPng(file);
    }
    const res = await uploadAttendancePhoto(lessonId, activeCapture.evidenceId, photoBlobRef.current, activeCapture.captureNonce);
    if (!res.ok) {
      if (res.code === 'ATTENDANCE_NEW_PHOTO_REQUIRED') {
        photoBlobRef.current = null;
        setFile(null);
      }
      setError(financialError(res));
      return false;
    }
    setUploaded(true);
    return true;
  }

  async function runStepC(activeCapture) {
    if (activeCapture.gpsRequired === false || activeCapture.gpsReady) return activeCapture;
    let payload = lastGpsAttemptRef.current;
    if (!payload || payload.captureId !== activeCapture.captureId || payload.attemptIndex !== activeCapture.attemptCount) {
      const geo = await acquireGeolocation();
      payload = {
        captureId: activeCapture.captureId,
        attemptIndex: activeCapture.attemptCount,
        operationId: crypto.randomUUID(),
        ...geo,
      };
      if (geo.outcome !== 'permission_denied') {
        lastGpsAttemptRef.current = payload;
      }
    }
    const res = await submitAttendanceGpsAttempt(lessonId, {
      operationId: payload.operationId,
      captureId: activeCapture.captureId,
      captureNonce: activeCapture.captureNonce,
      outcome: payload.outcome,
      latitude: payload.latitude,
      longitude: payload.longitude,
      accuracyM: payload.accuracyM,
    });
    if (!res.ok) {
      if (res.code === 'LOCATION_PERMISSION_REQUIRED' || res.status === 403 || res.status === 400) {
        lastGpsAttemptRef.current = null;
      }
      setError(financialError(res));
      return null;
    }
    lastGpsAttemptRef.current = null;
    const updated = normalizeAttendanceCapture({ ...activeCapture, ...res.data });
    setCapture(updated);
    if (updated.state === 'completed' && updated.result) {
      applyCompletedResult(updated.result);
      return null;
    }
    if (!updated.gpsReady) {
      const last = updated.gpsAttempts?.[updated.gpsAttempts.length - 1];
      const detail = last?.outcome === 'measured' && last?.distanceM != null && last?.accuracyM != null
        ? ` Khoảng cách ${Number(last.distanceM).toFixed(1)} m, sai số ${Number(last.accuracyM).toFixed(1)} m (tổng ${(Number(last.distanceM) + Number(last.accuracyM)).toFixed(1)} m).`
        : '';
      setError(`Lần GPS ${updated.attemptCount}/${updated.maxGpsAttempts} chưa đạt điều kiện geofence (khoảng cách ≤ 50 m, sai số ≤ 20 m, tổng ≤ 50 m).${detail} Hãy di chuyển tới vị trí có tín hiệu tốt hơn và thử lại.`);
      return null;
    }
    return updated;
  }

  async function runStepD(activeCapture) {
    if (finalizeOpRef.current?.captureId !== activeCapture.captureId) {
      finalizeOpRef.current = { captureId: activeCapture.captureId, operationId: crypto.randomUUID() };
    }
    const res = await finalizeAttendanceCapture(lessonId, {
      operationId: finalizeOpRef.current.operationId,
      captureId: activeCapture.captureId,
      captureNonce: activeCapture.captureNonce,
    });
    if (!res.ok) {
      setError(financialError(res));
      return false;
    }
    applyCompletedResult(res.data);
    return true;
  }

  async function submit(event) {
    event.preventDefault();
    if (inFlight.current || disabled || isExpired) return;
    inFlight.current = true;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const activeCapture = await ensureStepA();
      if (!activeCapture) return;
      const photoOk = await ensureStepB(activeCapture);
      if (!photoOk) return;
      const gpsReadyCapture = await runStepC(activeCapture);
      if (!gpsReadyCapture) return;
      await runStepD(gpsReadyCapture);
    } catch (cause) {
      setError(
        cause instanceof DOMException
          ? 'Không đọc được ảnh. Hãy chọn ảnh PNG/JPEG/WebP hợp lệ và thử lại.'
          : cause instanceof Error
            ? cause.message
            : 'Chưa thể ghi nhận điểm danh. Vui lòng thử lại.'
      );
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  async function recoverCaptureStatus() {
    if (!capture?.captureId || !capture?.captureNonce || inFlight.current || disabled) return;
    inFlight.current = true;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const res = await fetchAttendanceCaptureStatus(lessonId, capture.captureId, capture.captureNonce);
      if (!res.ok) {
        setError(financialError(res));
        return;
      }
      const recovered = normalizeAttendanceCapture({ ...capture, ...res.data });
      setCapture(recovered);
      if (recovered.state === 'completed' && recovered.result) {
        applyCompletedResult(recovered.result);
      } else if (recovered.state === 'expired') {
        setError('Phiên chụp điểm danh đã hết hạn trên máy chủ. Hãy tạo phiên mới.');
      } else {
        setMessage(recovered.gpsRequired === false
          ? 'Đã đồng bộ trạng thái phiên chụp. Buổi học này không cần GPS.'
          : `Đã đồng bộ trạng thái phiên chụp: ${recovered.attemptCount}/${recovered.maxGpsAttempts} lượt GPS${recovered.gpsReady ? ' · Đã sẵn sàng chốt điểm danh' : ''}.`);
      }
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  const cardStyle = {
    border: '1px solid var(--coral-200, #fed7d7)',
    borderRadius: '18px',
    padding: '20px',
    background: 'var(--surface-warm, #fff9f5)',
    margin: '14px 0',
    color: 'var(--text-primary, #18213b)',
  };

  const stepLabels = [
    ['1. Phiên chụp', activeStep > 1 || Boolean(capture)],
    ['2. Ảnh PNG', activeStep > 2 || uploaded],
    [gpsRequired ? `3. GPS (${attemptsUsed}/${maxAttempts})` : '3. Không cần GPS', readyToFinalize],
    ['4. Chốt & Watermark', capture?.state === 'completed'],
  ];

  return (
    <form onSubmit={submit} aria-label="Điểm danh buổi học" style={cardStyle}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', flexWrap: 'wrap', marginBottom: '12px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          <TNMIcon
            name={eventType === 'check_in' ? 'attendance_checkin' : 'attendance_checkout'}
            size={38}
            confirmed={true}
          />
          <div>
            <h4 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 800, color: 'var(--text-primary, #18213b)' }}>
              Check-in / Check-out (4 bước xác thực)
            </h4>
            <p style={{ margin: '2px 0 0', fontSize: '0.8rem', color: 'var(--text-muted, #5e6d8a)' }}>
              Phiên chụp 5 phút · Ảnh đóng dấu thời gian máy chủ{gpsRequired ? ' · Tối đa 3 lượt GPS khi cần' : ' · Không cần GPS'}
            </p>
          </div>
        </div>
        {capture && (
          <span
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              padding: '5px 10px',
              borderRadius: '999px',
              fontSize: '0.78rem',
              fontWeight: 700,
              background: isExpired ? 'var(--status-danger-bg, #fef2f2)' : 'var(--coral-100, #fff0ed)',
              color: isExpired ? 'var(--status-danger, #dc2626)' : 'var(--coral-700, #bd2e20)',
              border: `1px solid ${isExpired ? 'var(--status-danger-border, #fecaca)' : 'var(--coral-300, #feb2b2)'}`,
            }}
          >
            <Clock size={13} aria-hidden="true" />
            {isExpired ? 'Phiên đã hết hạn' : `TTL: ${formatRemaining(ttlMs)}`}
          </span>
        )}
      </div>

      <ol style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: '8px', listStyle: 'none', padding: 0, margin: '0 0 14px' }}>
        {stepLabels.map(([label, done], index) => {
          const current = activeStep === index + 1 && !done;
          return (
            <li
              key={label}
              style={{
                padding: '7px 10px',
                borderRadius: '10px',
                fontSize: '0.78rem',
                fontWeight: 700,
                background: done ? 'var(--status-success-bg, #ecfdf5)' : current ? 'var(--coral-100, #fff0ed)' : 'var(--surface-white, #ffffff)',
                color: done ? 'var(--status-success, #059669)' : current ? 'var(--coral-700, #bd2e20)' : 'var(--text-secondary, #4b5874)',
                border: `1px solid ${done ? 'var(--status-success-border, #a7f3d0)' : current ? 'var(--coral-300, #feb2b2)' : 'var(--border-default-color, #e8e4dc)'}`,
              }}
            >
              {label}
            </li>
          );
        })}
      </ol>

      {gpsRequired && <div style={{ padding: '10px 12px', borderRadius: '12px', background: 'var(--surface-white, #ffffff)', border: '1px solid var(--border-default-color, #e8e4dc)', fontSize: '0.82rem', color: 'var(--text-secondary, #4b5874)', marginBottom: '12px', lineHeight: 1.5 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontWeight: 700, color: 'var(--text-primary, #18213b)', marginBottom: '4px' }}>
          <MapPin size={14} aria-hidden="true" /> Điều kiện xác minh tự động
        </div>
        <ul style={{ margin: 0, paddingLeft: '18px' }}>
          <li>Khoảng cách tới điểm học <strong>≤ 50 m</strong>, sai số GPS <strong>≤ 20 m</strong> và tổng <strong>khoảng cách + sai số ≤ 50 m</strong>.</li>
          <li>Từ chối cấp quyền vị trí không trừ lượt thử; tối đa 3 lượt GPS (nếu cả 3 lượt không đạt sẽ chuyển trạng thái chờ Admin xem xét).</li>
          {eventType === 'check_out' && (
            <li>
              <strong>Check-out:</strong> chỉ hợp lệ sau giờ kết thúc dự kiến
              {attendance?.endsAt ? ` (${new Date(attendance.endsAt).toLocaleString('vi-VN')})` : ''}, cần có check-in chưa bị từ chối và phải chụp ảnh mới + lấy vị trí mới.
            </li>
          )}
        </ul>
      </div>}

      {eventType === 'check_out' && !hasNonRejectedCheckIn && (
        <p role="status" style={{ display: 'flex', alignItems: 'center', gap: '6px', padding: '8px 12px', borderRadius: '10px', background: 'var(--status-warning-bg, #fffbeb)', color: 'var(--status-warning, #d97706)', border: '1px solid var(--status-warning-border, #fde68a)', fontSize: '0.84rem', fontWeight: 600, margin: '8px 0' }}>
          <ShieldAlert size={15} aria-hidden="true" />
          Chưa ghi nhận check-in hợp lệ trước đó; check-out yêu cầu đã check-in không bị từ chối.
        </p>
      )}

      <label style={{ display: 'grid', gap: '6px', margin: '10px 0', fontSize: '0.875rem', fontWeight: 600, color: 'var(--text-primary, #18213b)' }}>
        Thao tác
        <select
          value={eventType}
          disabled={busy || disabled || Boolean(capture)}
          onChange={e => { setEventType(e.target.value); setMessage(''); setError(''); }}
          style={{ padding: '9px 12px', borderRadius: '10px', border: '1px solid var(--border-strong, #c8c2b5)', background: 'var(--surface-white, #fff)', color: 'var(--text-primary, #18213b)' }}
        >
          {canCheckIn && <option value="check_in">Check-in khi đến lớp</option>}
          {canCheckOut && <option value="check_out">Check-out khi kết thúc</option>}
        </select>
      </label>

      <label style={{ display: 'grid', gap: '6px', margin: '10px 0', fontSize: '0.875rem', fontWeight: 600, color: 'var(--text-primary, #18213b)' }}>
        <span style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
          <Camera size={14} aria-hidden="true" /> Ảnh minh chứng (chụp mới, PNG/JPEG/WebP ≤ 5 MiB)
        </span>
        <input
          type="file"
          accept="image/png,image/jpeg,image/webp"
          capture="environment"
          disabled={busy || disabled || uploaded || isExpired}
          onChange={e => {
            const nextFile = e.target.files?.[0] || null;
            setFile(nextFile);
            photoBlobRef.current = null;
            setError('');
            setMessage('');
          }}
          style={{ padding: '8px', borderRadius: '10px', border: '1px dashed var(--coral-300, #feb2b2)', background: 'var(--surface-white, #fff)', color: 'var(--text-primary, #18213b)' }}
        />
      </label>

      {capture?.gpsAttempts?.length > 0 && (
        <div style={{ margin: '10px 0', padding: '10px 12px', borderRadius: '12px', background: 'var(--surface-white, #fff)', border: '1px solid var(--border-default-color, #e8e4dc)' }}>
          <strong style={{ display: 'block', fontSize: '0.82rem', marginBottom: '6px' }}>
            Lịch sử đo GPS trong phiên ({attemptsUsed}/{maxAttempts})
          </strong>
          <ul style={{ margin: 0, paddingLeft: '18px', fontSize: '0.8rem', color: 'var(--text-secondary, #4b5874)', display: 'grid', gap: '4px' }}>
            {capture.gpsAttempts.map(item => (
              <li key={item.attemptNumber}>
                Lần {item.attemptNumber}: {gpsOutcomeLabel[item.outcome] || item.outcome}
                {item.distanceM != null ? ` · Khoảng cách ${Number(item.distanceM).toFixed(1)} m` : ''}
                {item.accuracyM != null ? ` · Sai số ${Number(item.accuracyM).toFixed(1)} m` : ''}
                {' · '}
                <strong style={{ color: item.passed ? 'var(--status-success, #059669)' : 'var(--status-warning, #d97706)' }}>
                  {item.passed ? 'Đạt geofence' : 'Chưa đạt'}
                </strong>
              </li>
            ))}
          </ul>
          {latestGps && !capture.geofencePassed && capture.gpsReady && (
            <p style={{ margin: '8px 0 0', fontSize: '0.8rem', color: 'var(--status-warning, #d97706)', fontWeight: 600 }}>
              Đã dùng đủ {maxAttempts} lượt GPS. Khi chốt điểm danh, hồ sơ sẽ chuyển trạng thái chờ Admin xem xét (review_required).
            </p>
          )}
        </div>
      )}

      {error && (
        <p role="alert" style={{ color: 'var(--status-danger, #dc2626)', background: 'var(--status-danger-bg, #fef2f2)', padding: '8px 12px', borderRadius: '10px', fontSize: '0.875rem', fontWeight: 600, margin: '8px 0' }}>
          {error}
        </p>
      )}
      {message && (
        <p role="status" style={{ display: 'flex', alignItems: 'center', gap: '6px', color: 'var(--status-success, #059669)', background: 'var(--status-success-bg, #ecfdf5)', padding: '8px 12px', borderRadius: '10px', fontSize: '0.875rem', margin: '8px 0', fontWeight: 600 }}>
          <CheckCircle2 size={15} aria-hidden="true" />
          <span>{message}</span>
        </p>
      )}

      <div style={{ display: 'flex', gap: '10px', alignItems: 'center', marginTop: '14px', flexWrap: 'wrap' }}>
        {!isExpired && (
          <Button type="submit" disabled={busy || disabled || (!file && !uploaded && !capture)}>
            {busy
              ? 'Đang xử lý phiên chụp…'
              : readyToFinalize && uploaded
                ? 'Hoàn tất & đóng dấu điểm danh'
                : capture && uploaded
                  ? `Thử lại GPS (${attemptsUsed + 1}/${maxAttempts}) & chốt`
                  : capture
                    ? gpsRequired ? 'Tiếp tục gửi ảnh & GPS' : 'Tiếp tục gửi ảnh'
                    : 'Bắt đầu chụp & gửi điểm danh'}
          </Button>
        )}
        {capture && !busy && !isExpired && (
          <Button type="button" variant="secondary" onClick={recoverCaptureStatus}>
            <RefreshCw size={14} aria-hidden="true" /> Kiểm tra lại trạng thái phiên
          </Button>
        )}
        {(capture || isExpired) && !busy && (
          <Button
            type="button"
            variant="quiet"
            onClick={() => resetLocalCapture('Đã đặt lại biểu mẫu. Nếu có phiên chụp trước đó chưa hết hạn, hãy tải lại trạng thái buổi học trước khi tạo mới.')}
          >
            {isExpired ? 'Tạo phiên chụp mới' : 'Chọn minh chứng mới'}
          </Button>
        )}
      </div>
    </form>
  );
}
