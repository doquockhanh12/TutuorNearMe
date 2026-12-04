import { useEffect, useState } from 'react';
import { apiClient } from '../../api/client.js';
import useDemoDomain from '../domain/DemoDomainContext.jsx';
import { schedulingMessage, schedulingPending } from './schedulingStatus.js';
import TNMIcon from '../../design-system/TNMIcon.jsx';
import { RefreshCw } from 'lucide-react';

export default function SchedulingStatus({ receipt: initialReceipt }) {
  const { refresh } = useDemoDomain();
  const [receipt, setReceipt] = useState(initialReceipt);
  const [error, setError] = useState('');
  const [checking, setChecking] = useState(false);
  const isPending = schedulingPending(receipt);

  const check = async () => {
    setChecking(true);
    const result = await apiClient(`/api/requests/${encodeURIComponent(receipt.requestId)}/scheduling`);
    setChecking(false);
    if (!result.ok) { setError(result.error || 'Chưa tải được kết quả ghép lớp.'); return; }
    setError(''); setReceipt(result.data);
    if (!schedulingPending(result.data)) await refresh();
  };

  useEffect(() => {
    let active = true, timer, attempts = 0;
    const poll = async () => {
      const result = await apiClient(`/api/requests/${encodeURIComponent(initialReceipt.requestId)}/scheduling`);
      if (!active) return;
      if (!result.ok) { setError(result.error || 'Chưa tải được kết quả ghép lớp.'); return; }
      setError(''); setReceipt(result.data);
      if (!schedulingPending(result.data)) { await refresh(); return; }
      if (++attempts < 12) timer = setTimeout(poll, 5000);
    };
    if (schedulingPending(initialReceipt)) timer = setTimeout(poll, 5000);
    return () => { active = false; clearTimeout(timer); };
  }, [initialReceipt.requestId, initialReceipt.batchId, refresh]);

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
          {schedulingMessage(receipt)}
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
