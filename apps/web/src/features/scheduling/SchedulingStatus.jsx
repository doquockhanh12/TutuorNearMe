import { useEffect, useState } from 'react';
import { apiClient } from '../../api/client.js';
import useDemoDomain from '../domain/DemoDomainContext.jsx';
import { schedulingMessage, schedulingPending } from './schedulingStatus.js';

export default function SchedulingStatus({ receipt: initialReceipt }) {
  const { refresh } = useDemoDomain();
  const [receipt, setReceipt] = useState(initialReceipt);
  const [error, setError] = useState('');
  const [checking, setChecking] = useState(false);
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
  return <div role="status"><p>{schedulingMessage(receipt)}</p>{error && <p>{error}</p>}<button type="button" disabled={checking} onClick={check}>{checking ? 'Đang kiểm tra…' : 'Kiểm tra kết quả ghép lớp'}</button></div>;
}
