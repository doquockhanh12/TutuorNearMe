import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiClient } from '../../api/client.js';
import {
  acceptClassRenewal,
  createClassRenewal,
  isExpectedRenewalDecision,
  isStaleRenewalError,
  listClassRenewals,
  readClassRenewal,
  rejectClassRenewal,
} from '../../api/renewal-proposals.js';
import './class-renewal-panel.css';

const week = 7 * 24 * 60 * 60 * 1000;
const dateTime = new Intl.DateTimeFormat('vi-VN', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Asia/Ho_Chi_Minh' });
const statusLabels = {
  pending: 'Chờ phản hồi',
  counterparty_consented: 'Đã chấp thuận',
  rejected: 'Đã từ chối',
  expired: 'Đã hết hạn',
};
const roleLabel = role => role === 'tutor' ? 'Gia sư' : 'Học viên';
const formatLabel = format => format === 'in_person' ? 'Tại nhà' : 'Trực tuyến';
const asVnd = value => `${BigInt(value).toLocaleString('vi-VN')} đ`;

const errors = {
  INVALID_RENEWAL_PROPOSAL: 'Học phí, lịch hoặc địa chỉ chưa hợp lệ. Vui lòng kiểm tra lại thông tin.',
  RENEWAL_UNAVAILABLE: 'Lớp này hiện chưa đủ điều kiện gia hạn. Vui lòng kiểm tra lại lớp học.',
  RENEWAL_EXPIRED: 'Đề xuất gia hạn đã hết hạn phản hồi.',
  RENEWAL_OPERATION_CONFLICT: 'Yêu cầu đã thay đổi. Vui lòng tải lại đề xuất.',
  AUTH_ACCOUNT_CONTEXT_CHANGED: 'Phiên làm việc đã thay đổi. Vui lòng mở lại lớp học.',
  RATE_LIMITED: 'Bạn đã gửi quá nhiều yêu cầu. Vui lòng đợi rồi thử lại.',
  NETWORK_ERROR: 'Không kết nối được máy chủ. Vui lòng thử lại.',
  INVALID_RESPONSE: 'Phản hồi máy chủ chưa hợp lệ. Vui lòng tải lại đề xuất.',
};

function RenewalMessage({ result, fallback, retry }) {
  const staleFallback = (result.status === 409 || result.status === 410)
    ? 'Trạng thái đề xuất đã thay đổi trên máy chủ. Đã tải lại đề xuất.'
    : fallback;
  return (
    <div className="class-renewal-panel__actions">
      <p role="status" className="class-renewal-panel__status">
        {errors[result.code] || staleFallback}{result.requestId && ` Mã yêu cầu: ${result.requestId}`}
      </p>
      {retry && <button type="button" className="button button--secondary button--sm" onClick={retry}>Thử lại</button>}
    </div>
  );
}

function RenewalForm({ requestId, role, previousHome, onCreated, onClose }) {
  const [fee, setFee] = useState('');
  const [minutes, setMinutes] = useState('45');
  const [starts, setStarts] = useState(['']);
  const [format, setFormat] = useState('online');
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const operation = useRef(null);

  const submit = async event => {
    event.preventDefault();
    if (pending.current) return;
    const startTimes = starts.map(value => Date.parse(`${value}+07:00`)).sort((a, b) => a - b);
    const duration = Number(minutes) * 60000;
    if (startTimes.some((value, index) => !Number.isFinite(value) || value + duration > startTimes[0] + week ||
        (index && value < startTimes[index - 1] + duration))) {
      setError({ text: 'Các buổi trong tuần đầu cần nằm trong cùng khoảng bảy ngày và không trùng giờ.' });
      return;
    }

    pending.current = true;
    setBusy(true);
    setError(null);
    try {
      const sessions = Array.from({ length: 4 }, (_, offset) => startTimes.map(first => {
        const date = first + offset * week;
        return { startsAt: new Date(date).toISOString(), endsAt: new Date(date + duration).toISOString() };
      })).flat();
      const terms = { feePerSessionMinor: fee, format, sessions };
      const fingerprint = JSON.stringify(terms);
      if (operation.current?.fingerprint !== fingerprint) {
        let addressId;
        if (role === 'learner' && format === 'in_person') {
          const profile = await apiClient('/api/learners/me/profile', { cache: 'no-store' });
          if (!profile.ok) { setError({ ...profile, text: 'Không tải được địa chỉ đã lưu.' }); return; }
          addressId = profile.data?.default_address_id;
          if (!addressId) { setError({ text: 'Vui lòng lưu địa chỉ học tại nhà trong hồ sơ trước khi gửi.' }); return; }
        }
        operation.current = { fingerprint, body: { ...terms, ...(addressId ? { addressId } : {}), operationId: crypto.randomUUID() } };
      }
      const result = await createClassRenewal(requestId, operation.current.body);
      if (result.ok && result.data?.proposalId) {
        operation.current = null;
        onCreated(result.data);
      } else if (result.ok) {
        setError({ ok: false, status: 502, code: 'INVALID_RESPONSE', requestId: result.requestId });
      } else {
        if (result.status >= 400 && result.status < 500 && result.status !== 429) {
          operation.current = null;
        }
        setError(result);
      }
    } finally {
      pending.current = false;
      setBusy(false);
    }
  };

  return (
    <form className="class-renewal-panel__form" onSubmit={submit}>
      <fieldset disabled={busy}>
        <legend>Đề xuất lịch học bốn tuần</legend>
        <label>Học phí mỗi buổi (đồng)
          <input type="number" min="1" max="50000000" step="1" value={fee} onChange={event => setFee(event.target.value)} required />
        </label>
        <label>Hình thức học
          <select value={format} onChange={event => setFormat(event.target.value)}>
            <option value="online">Trực tuyến</option>
            {(role === 'learner' || previousHome) && <option value="in_person">Tại nhà</option>}
          </select>
        </label>
        {format === 'in_person' && <p>{role === 'tutor' ? 'Dùng địa chỉ đã học trong lớp này.' : 'Dùng địa chỉ đang lưu trong hồ sơ của bạn.'}</p>}
        <label>Thời lượng mỗi buổi (phút)
          <input type="number" min="15" max="480" step="1" value={minutes} onChange={event => setMinutes(event.target.value)} required />
        </label>
        <p>Chọn giờ Việt Nam. Lịch tuần đầu sẽ lặp lại bốn tuần.</p>
        {starts.map((value, index) => (
          <div className="class-renewal-panel__slot" key={index}>
            <label>{index === 0 ? 'Buổi đầu tiên' : `Buổi ${index + 1} của tuần đầu`}
              <input type="datetime-local" value={value} onChange={event => setStarts(current => current.map((time, position) => position === index ? event.target.value : time))} required />
            </label>
            {index > 0 && <button type="button" className="button button--secondary button--sm" onClick={() => setStarts(current => current.filter((_, position) => position !== index))}>Xóa buổi {index + 1}</button>}
          </div>
        ))}
        {starts.length < 21 && <button type="button" className="button button--secondary button--sm" onClick={() => setStarts(current => [...current, ''])}>Thêm buổi mỗi tuần</button>}
      </fieldset>
      {error && <RenewalMessage result={error} fallback={error.text || 'Chưa gửi được đề xuất. Vui lòng thử lại.'} />}
      <div className="class-renewal-panel__actions">
        <button type="submit" className="button button--primary button--sm" disabled={busy}>{busy ? 'Đang gửi…' : 'Gửi đề xuất'}</button>
        <button type="button" className="button button--secondary button--sm" disabled={busy} onClick={onClose}>Đóng biểu mẫu</button>
      </div>
    </form>
  );
}

function RenewalDetail({ proposal, role, onUpdated, onStale }) {
  const [error, setError] = useState(null);
  const [address, setAddress] = useState(null);
  const [confirmed, setConfirmed] = useState(false);
  const [busyAction, setBusyAction] = useState(null);
  const acceptOperation = useRef(null);
  const rejectOperation = useRef(null);
  const pending = useRef(false);
  const decided = useRef(false);
  const refreshedDeadline = useRef(null);
  const busy = Boolean(busyAction);
  const canRespond = proposal.status === 'pending' && proposal.responderRole === role;
  const needsAddress = canRespond && role === 'learner' && proposal.proposerRole === 'tutor' && proposal.terms.format === 'in_person';

  useEffect(() => {
    if (!needsAddress) return;
    const controller = new AbortController();
    apiClient(`/api/lessons?requestId=${encodeURIComponent(proposal.originalRequestId)}&limit=1`, { signal: controller.signal, cache: 'no-store' })
      .then(result => {
        if (!controller.signal.aborted) setAddress(result.ok ? { value: result.data?.data?.[0]?.address_snapshot } : result);
      });
    return () => controller.abort();
  }, [needsAddress, proposal.originalRequestId]);

  useEffect(() => {
    if (proposal.status !== 'pending' || !proposal.consentDeadline) return undefined;
    const deadlineMs = Date.parse(proposal.consentDeadline);
    if (!Number.isFinite(deadlineMs)) return undefined;
    const remaining = deadlineMs - Date.now();
    if (remaining <= 0) return undefined;
    const timer = setTimeout(() => {
      const marker = `${proposal.proposalId}:${proposal.consentDeadline}`;
      if (refreshedDeadline.current === marker) return;
      refreshedDeadline.current = marker;
      onStale?.(proposal.proposalId);
    }, Math.min(2147483647, remaining));
    timer?.unref?.();
    return () => clearTimeout(timer);
  }, [proposal.proposalId, proposal.status, proposal.consentDeadline, onStale]);

  const submitDecision = async kind => {
    const isAccept = kind === 'accept';
    if (!canRespond || pending.current || decided.current) return;
    if (isAccept && needsAddress && (!confirmed || !address?.value)) return;
    pending.current = true;
    setBusyAction(kind);
    setError(null);
    const opRef = isAccept ? acceptOperation : rejectOperation;
    opRef.current ||= crypto.randomUUID();
    try {
      const result = isAccept
        ? await acceptClassRenewal(proposal.proposalId, {
            operationId: opRef.current,
            ...(needsAddress ? { addressConfirmed: true } : {}),
          })
        : await rejectClassRenewal(proposal.proposalId, { operationId: opRef.current });
      const expectedStatus = isAccept ? 'counterparty_consented' : 'rejected';
      if (isExpectedRenewalDecision(result, proposal.proposalId, expectedStatus)) {
        opRef.current = null;
        decided.current = true;
        onUpdated(result.data);
        return;
      }
      if (result.ok) {
        setError({ ok: false, status: 502, code: 'INVALID_RESPONSE', requestId: result.requestId, action: kind });
        onStale?.(proposal.proposalId);
        return;
      }
      if (result.status >= 400 && result.status < 500 && result.status !== 429) {
        opRef.current = null;
      }
      setError({ ...result, action: kind });
      if (isStaleRenewalError(result)) {
        onStale?.(proposal.proposalId);
      }
    } finally {
      pending.current = false;
      setBusyAction(null);
    }
  };

  const { terms, originalTerms } = proposal;
  return (
    <article className="class-renewal-panel__detail">
      <h3>Điều kiện gia hạn</h3>
      <p role="status" className="class-renewal-panel__status">{statusLabels[proposal.status] || 'Đang cập nhật'}</p>
      <dl>
        <dt>Hình thức học</dt><dd>{formatLabel(terms.format)}</dd>
        <dt>Học phí mỗi buổi lớp cũ</dt><dd data-testid="renewal-original-fee">{asVnd(originalTerms.feePerSessionMinor)}</dd>
        <dt>Học phí mỗi buổi đề xuất</dt><dd data-testid="renewal-proposed-fee">{asVnd(terms.feePerSessionMinor)}</dd>
        <dt>Hạn phản hồi</dt><dd><time data-testid="renewal-consent-deadline" dateTime={proposal.consentDeadline}>{dateTime.format(new Date(proposal.consentDeadline))}</time></dd>
      </dl>
      <details>
        <summary>{terms.sessions.length} buổi học được đề xuất</summary>
        <ol>{terms.sessions.map(slot => <li key={slot.startsAt}>{dateTime.format(new Date(slot.startsAt))} – {dateTime.format(new Date(slot.endsAt))}</li>)}</ol>
      </details>
      {needsAddress && (!address ? <p role="status" className="class-renewal-panel__status">Đang tải địa chỉ của lớp cũ…</p> : address.value ? (
        <label className="class-renewal-panel__check"><input type="checkbox" checked={confirmed} disabled={busy} onChange={event => setConfirmed(event.target.checked)} />
          <span>Tôi xác nhận học tại địa chỉ của lớp cũ: {address.value}</span>
        </label>
      ) : <RenewalMessage result={address} fallback="Không xác nhận được địa chỉ lớp cũ. Vui lòng mở lại đề xuất." />)}
      {error && (
        <RenewalMessage
          result={error}
          fallback={error.action === 'reject' ? 'Chưa từ chối được đề xuất. Vui lòng thử lại.' : 'Chưa chấp thuận được đề xuất. Vui lòng thử lại.'}
        />
      )}
      {canRespond && (
        <div className="class-renewal-panel__actions">
          <button
            type="button"
            className="button button--primary button--sm"
            disabled={busy || (needsAddress && (!confirmed || !address?.value))}
            onClick={() => submitDecision('accept')}
          >
            {busyAction === 'accept' ? 'Đang chấp thuận…' : 'Chấp thuận đề xuất'}
          </button>
          <button
            type="button"
            className="button button--secondary button--sm"
            disabled={busy}
            onClick={() => submitDecision('reject')}
          >
            {busyAction === 'reject' ? 'Đang từ chối…' : 'Từ chối đề xuất'}
          </button>
        </div>
      )}
      {proposal.status === 'rejected' && (
        <p>Đề xuất này đã bị từ chối. Nếu muốn đổi học phí, lịch học hoặc điều kiện khác, bạn có thể gửi đề xuất mới.</p>
      )}
      {proposal.requestId && proposal.fundingStatus === 'unfunded' && (
        <div className="class-renewal-panel__box">
          <p role="status" className="class-renewal-panel__status">Hai bên đã chấp thuận. Học phí chưa được giữ và lịch học chưa được chốt.</p>
          {role === 'learner' && (
            <div className="class-renewal-panel__actions">
              <Link to={`/requests/${proposal.requestId}`} className="button button--secondary button--sm">Xem yêu cầu giữ học phí</Link>
            </div>
          )}
        </div>
      )}
    </article>
  );
}

export default function ClassRenewalPanel({ requestId, role, previousHome }) {
  const titleId = useId();
  const [formOpen, setFormOpen] = useState(false);
  const [list, setList] = useState(null);
  const [selectedId, setSelectedId] = useState(null);
  const [detail, setDetail] = useState(null);
  const [listRevision, setListRevision] = useState(0);
  const [detailRevision, setDetailRevision] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    listClassRenewals(controller.signal).then(result => {
      if (!controller.signal.aborted) setList(result.ok && !Array.isArray(result.data) ? { ...result, ok: false } : result);
    });
    return () => controller.abort();
  }, [listRevision, requestId]);

  useEffect(() => {
    if (!selectedId) return;
    const controller = new AbortController();
    readClassRenewal(selectedId, controller.signal).then(result => {
      if (!controller.signal.aborted) setDetail(result.ok && result.data?.proposalId !== selectedId ? { ...result, ok: false } : result);
    });
    return () => controller.abort();
  }, [selectedId, detailRevision]);

  const open = id => {
    setSelectedId(id);
    setDetail(null);
    setDetailRevision(revision => revision + 1);
  };
  const updated = proposal => {
    setFormOpen(false);
    setSelectedId(proposal.proposalId);
    setDetail({ ok: true, data: proposal });
    setListRevision(revision => revision + 1);
  };
  const refreshProposal = useCallback(() => {
    setListRevision(revision => revision + 1);
    setDetailRevision(revision => revision + 1);
  }, []);
  const proposals = list?.ok ? list.data.filter(row => row.originalRequestId === requestId) : [];

  return (
    <section className="class-renewal-panel" aria-labelledby={titleId}>
      <h2 id={titleId}>Gia hạn lớp học</h2>
      {!formOpen && <button type="button" className="button button--secondary button--sm" onClick={() => setFormOpen(true)}>Đề xuất gia hạn</button>}
      {formOpen && <RenewalForm requestId={requestId} role={role} previousHome={previousHome} onCreated={updated} onClose={() => setFormOpen(false)} />}
      {!list && <p role="status">Đang tải đề xuất gia hạn…</p>}
      {list && !list.ok && <RenewalMessage result={list} fallback="Không tải được đề xuất gia hạn." retry={() => { setList(null); setListRevision(revision => revision + 1); }} />}
      {list?.ok && !proposals.length && <p>Chưa có đề xuất gia hạn.</p>}
      {proposals.length > 0 && <ul className="class-renewal-panel__list">
        {proposals.map(proposal => <li key={proposal.proposalId}>
          <button type="button" className="button button--secondary button--sm" data-testid={`renewal-open-${proposal.proposalId}`} onClick={() => open(proposal.proposalId)}>
            {roleLabel(proposal.proposerRole)} · {dateTime.format(new Date(proposal.terms.sessions[0].startsAt))} ·{' '}
            {asVnd(proposal.terms.feePerSessionMinor)} / buổi · {statusLabels[proposal.status] || 'Đang cập nhật'}
          </button>
        </li>)}
      </ul>}
      {selectedId && !detail && <p role="status">Đang tải điều kiện gia hạn…</p>}
      {detail && !detail.ok && <RenewalMessage result={detail} fallback="Không tải được chi tiết đề xuất." retry={() => open(selectedId)} />}
      {detail?.ok && <RenewalDetail key={detail.data.proposalId} proposal={detail.data} role={role} onUpdated={updated} onStale={refreshProposal} />}
    </section>
  );
}
