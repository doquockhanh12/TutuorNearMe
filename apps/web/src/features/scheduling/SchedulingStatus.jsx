import { useEffect, useState } from 'react';
import { trackStagingBooking } from '../analytics/staging-events.js';
import { fetchRequestScheduling } from '../../api/requests.js';
import useDemoDomain from '../domain/DemoDomainContext.jsx';
import { schedulingMessage, schedulingPending } from './schedulingStatus.js';
import TNMIcon from '../../design-system/TNMIcon.jsx';
import { RefreshCw } from 'lucide-react';

function schedulingError(result) {
  return `Chưa tải được kết quả ghép lớp.${result.requestId ? ` Mã yêu cầu: ${result.requestId}` : ''}`;
}

export default function SchedulingStatus({ receipt: initialReceipt, requestId = initialReceipt?.requestId }) {
  const { refresh } = useDemoDomain();
  const [receipt, setReceipt] = useState(initialReceipt);
  const [error, setError] = useState('');
  const [checking, setChecking] = useState(false);
  const [recheck, setRecheck] = useState(0);
  const isPending = !receipt || schedulingPending(receipt);

  const check = () => {
    setChecking(true);
    setRecheck(count => count + 1);
  };

  useEffect(() => trackStagingBooking(receipt), [receipt]);

  const initialStatus = initialReceipt?.status;
  useEffect(() => {
    const controller = new AbortController();
    let timer, attempts = 0;
    const poll = async () => {
      const result = await fetchRequestScheduling(requestId, controller.signal);
      if (controller.signal.aborted) return;
      setChecking(false);
      if (!result.ok) { setError(schedulingError(result)); return; }
      setError(''); setReceipt(result.data);
      if (!schedulingPending(result.data)) { await refresh(); return; }
      if (++attempts < 12) timer = setTimeout(poll, 5000);
    };
    if (recheck || !initialStatus || ['queued', 'processing'].includes(initialStatus)) {
      timer = setTimeout(poll, recheck || !initialStatus ? 0 : 5000);
    }
    return () => { controller.abort(); clearTimeout(timer); };
  }, [requestId, initialReceipt?.batchId, initialStatus, recheck, refresh]);

  return (
    <div
      role="status"
      className="scheduling-status-banner"
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: '14px',
        padding: '14px 18px',
        margin: '12px 0',
        borderRadius: '16px',
        background: isPending ? 'var(--status-info-bg, #e6f7ff)' : 'var(--status-success-bg, #eefce3)',
        border: '1px solid',
        borderColor: isPending ? 'var(--status-kyc-border, #bae6fd)' : 'var(--status-success-border, #bbf7d0)',
        boxShadow: 'var(--shadow-sm, 0 2px 8px rgba(15, 23, 42, 0.04))',
      }}
    >
      <div style={{ flexShrink: 0 }}>
        {isPending ? (
          <TNMIcon name="schedule" size={42} animated />
        ) : (
          <TNMIcon name="class_matched" size={42} confirmed={true} />
        )}
      </div>
      <div style={{ flex: 1, minWidth: 0 }}>
        <p style={{ margin: 0, fontWeight: 700, fontSize: '0.925rem', color: 'var(--text-primary, #1e293b)', lineHeight: 1.4 }}>
          {receipt ? schedulingMessage(receipt) : 'Đang tải trạng thái ghép lớp…'}
        </p>
        {error && (
          <p style={{ margin: '4px 0 0', color: 'var(--status-danger, #b91c1c)', fontSize: '0.85rem' }}>
            {error}
          </p>
        )}
      </div>
      <button
        type="button"
        disabled={checking}
        onClick={check}
        className="button button--secondary button--sm"
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: '6px',
          flexShrink: 0,
          whiteSpace: 'nowrap',
          borderRadius: '9999px',
          fontWeight: 600,
        }}
      >
        <RefreshCw size={14} className={checking ? 'animate-spin' : ''} aria-hidden="true" />
        {checking ? 'Đang kiểm tra…' : 'Kiểm tra kết quả ghép lớp'}
      </button>
    </div>
  );
}
