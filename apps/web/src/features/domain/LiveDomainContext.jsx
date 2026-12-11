import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import useDemoAuth from '../auth/DemoAuthContext.jsx';
import { apiClient } from '../../api/client.js';
import { contextSnapshot, snapshotCurrent } from '../../api/session-context.js';
import { subscribeToNotifications } from '../../api/notification-stream.js';
import { useLocation, useMatch } from 'react-router-dom';
import { apiPage, financeView } from '../../api/page.js';
import { loadLearnerDomain, createLearnerActions } from '../../api/learner.js';
import { loadTutorDomain, createTutorActions } from '../tutor/TutorApiWorkspace.jsx';

const Context = createContext(null);
const empty = () => ({ apiMode: true, source: 'API', profiles: [], users: [], requests: [], lessons: [], availability: [],
  classPosts: [], proposals: [], subjects: [], educationLevels: [], locations: [], settings: {}, wallets: {},
  savedByAccount: {}, anonymousSaved: [], notifications: [], chatThreads: [], messages: [], escrowTransactions: [],
  payoutRequests: [], safetyLogs: [], auditLogs: [], reviews: [], appeals: [], issues: [], reports: [],
  tutorRewardPools: {},
  systemSettings: {}, sessionMinutes: null, loadErrors: [], listMeta: {}, listQueries: {} });
const unavailable = ['updateLearnerRequests','setClassPostStatus','saveTutorVerificationDocuments','saveLessonLearningRecord',
  'submitTutorReview','renewLesson','submitLessonHomework','rescheduleLesson','reportSuspiciousClass','logSafety','triggerSOS',
  'cancelLessonWithPenalty','markLearnerNoShow','depositFunds','holdEscrow','disburseEscrow','refundEscrow','requestPayout',
  'processPayout','openSupportConversation','setSessionMinutes','createAppeal','submitAppealEvidence','sendOffer','claimRewardCycle'];

async function commonData(user, { path, search, queries }) {
  const result = { listMeta: {} };
  if(user.role==='admin'||user.role==='super_admin')return result;
  if ((path.startsWith('/learner/') && user.role !== 'learner') || (path.startsWith('/tutor/') && user.role !== 'tutor')) return result;
  if (financeView(path, search) === 'wallet' || path.endsWith('/dashboard')) {
    const wallet = await apiClient('/api/wallet/me');
    if (!wallet.ok) throw Object.assign(new Error(wallet.error), { status: wallet.status, requestId: wallet.requestId });
    result.wallets = { [user.id]: { accountId: user.id, availableBalance: wallet.data.data.find(row => row.currency === 'VND')?.balance_minor ?? null,
      escrowBalance: wallet.data.held_balance_minor,pendingBalance:wallet.data.pending_balance_minor,sandbox:wallet.data.sandbox,topup:wallet.data.topup,ledger: [] } };
    if (financeView(path, search) === 'wallet') {
      const transactions = await apiPage('/api/wallet/me/transactions', { summary: 'income', ...queries.transactions });
      if (!transactions.ok) throw Object.assign(new Error(transactions.error), { status: transactions.status, requestId: transactions.requestId });
      result.wallets[user.id].ledger = transactions.data.map(row => ({ ...row, amount: row.amount_minor, type: row.transaction_type, description: row.transaction_type, createdAt: row.posted_at, date: row.posted_at }));
      result.wallets[user.id].incomeSummary = transactions.summary;
      result.listMeta.transactions = transactions.meta;
    }
  }
  return result;
}

export function LiveDomainProvider({ children }) {
  const { user, error: authError } = useDemoAuth();
  const location = useLocation(), route = location.pathname + location.search;
  const workspaceRestricted = ['onboarding', 'limited'].includes(user?.accessScope);
  const scope = JSON.stringify([user?.id, user?.context, workspaceRestricted, route]);
  const activeScope = useRef(scope);
  activeScope.current = scope;
  // /login is public and renders no domain data. Keep it mounted through the
  // confirmed-login transition; every protected destination still waits below.
  const isLogin = Boolean(useMatch('/login'));
  const isLegacyMessages = Boolean(useMatch('/messages'));
  const [state, setState] = useState(empty), [loading, setLoading] = useState(false), [error, setError] = useState('');
  const [notice, setNotice] = useState(null);
  const [noticeStreamError, setNoticeStreamError] = useState(null);
  const noticeRequest = useRef(0);
  const noticeKey = user && ['learner', 'tutor', 'admin'].includes(user.role) &&
    !user.appealOnly && !workspaceRestricted ? user.context : null;
  const stateRef = useRef(state), version = useRef(0), pending = useRef(null);
  const queries = useRef({}), refreshRef = useRef(null), activeChat = useRef(null), chatOpen = useRef(false), chatVersion = useRef(0);
  stateRef.current = state;
  const refresh = useCallback(async (options = {}) => {
    if (!user || workspaceRestricted || scope !== activeScope.current) return;
    const revision = ++version.current; setLoading(true);
    try {
      const plan = { path: location.pathname, search: location.search, queries: queries.current, ...options };
      const key = JSON.stringify([user.id, route, plan]);
      if (pending.current?.key !== key) {
        pending.current?.calendarRead?.abort();
        const calendarRead = ['/learner/schedule', '/tutor/timetable'].includes(plan.path) ? new AbortController() : null;
        const readPlan = calendarRead ? { ...plan, lessonSignal: calendarRead.signal } : plan;
        const promise = Promise.all([user.role === 'learner' ? loadLearnerDomain(user, readPlan) : user.role==='tutor' ? loadTutorDomain(user, readPlan) : Promise.resolve({listMeta:{}}), commonData(user, plan)]);
        pending.current = { key, promise, calendarRead };
      }
      const current = pending.current;
      let data, common;
      try { [data, common] = await current.promise; } finally { if (pending.current === current) pending.current = null; }
      if (revision !== version.current || scope !== activeScope.current) return;
      const next = { ...(stateRef.current.loadedRoute === route ? stateRef.current : empty()), ...data, ...common,
        listMeta: { ...data.listMeta, ...common.listMeta }, listQueries: queries.current,
        users: [user], loadedFor: user.id, loadedRoute: route, loading: false };
      stateRef.current = next; setState(next);
      setError(data.loadErrors?.map(item => `${item.status}: ${item.error}${item.requestId ? ` Mã yêu cầu: ${item.requestId}` : ''}`).join(' · ') || '');
      return { ok: !data.loadErrors?.length && !data.calendarLoadError };
    } catch (failure) {
      if (revision === version.current) {
        const requestIdSuffix = failure.requestId ? ` Mã yêu cầu: ${failure.requestId}` : '';
        setError(`${failure.status || ''} ${failure.message}${requestIdSuffix}`.trim());
      }
      return { ok: false, error: failure.message, status: failure.status, requestId: failure.requestId };
    }
    finally { if (revision === version.current) setLoading(false); }
  }, [user?.id, user?.context, route, workspaceRestricted, scope]);
  refreshRef.current = refresh;
  useEffect(() => { version.current++; queries.current = {}; chatOpen.current = false; activeChat.current = null; chatVersion.current++; pending.current = null; setState(empty()); stateRef.current = empty(); }, [user?.id, user?.context]);
  useEffect(() => { queries.current = {}; chatOpen.current = false; activeChat.current = null; }, [location.pathname]);
  useEffect(() => {
    if (user && !isLegacyMessages) refresh();
    return () => {
      version.current++;
      chatVersion.current++;
      pending.current?.calendarRead?.abort();
      pending.current = null;
    };
  }, [user?.id, user?.context, refresh, isLegacyMessages]);
  const loadNotifications = useCallback(async () => {
    const snapshot = contextSnapshot();
    if (!noticeKey || snapshot.context?.context !== noticeKey || !snapshotCurrent(snapshot)) return;
    const revision = ++noticeRequest.current;
    const result = await apiPage('/api/notifications', queries.current.notifications);
    if (revision !== noticeRequest.current || !snapshotCurrent(snapshot)) return result;
    if (!result.ok || !Array.isArray(result.data)) {
      setNotice({ key: noticeKey, rows: [], error: result.error || 'Không tải được thông báo.', requestId: result.requestId });
      return result;
    }
    setNotice({ key: noticeKey, rows: result.data.map(row => ({
      ...row, recipientId: user.id, message: row.body, isRead: Boolean(row.read_at),
      createdAt: row.created_at, link: row.action_url,
    })), meta: result.meta });
    return result;
  }, [noticeKey, user?.id]);

  useEffect(() => {
    const snapshot = contextSnapshot();
    if (!noticeKey || snapshot.context?.context !== noticeKey || !snapshotCurrent(snapshot)) return;
    void loadNotifications();
    const disconnect = subscribeToNotifications(snapshot, loadNotifications, failure => {
      setNoticeStreamError(failure ? { ...failure, key: noticeKey } : null);
    });
    const close = () => {
      if (snapshotCurrent(snapshot)) return;
      disconnect();
      setNotice(current => current?.key === noticeKey ? null : current);
      setNoticeStreamError(current => current?.key === noticeKey ? null : current);
    };
    window.addEventListener('tnm:account-context', close);
    window.addEventListener('tnm:context-stale', close);
    return () => {
      disconnect();
      window.removeEventListener('tnm:account-context', close);
      window.removeEventListener('tnm:context-stale', close);
    };
  }, [noticeKey, loadNotifications]);
  const setListQuery = useCallback((resource, params) => {
    const previous = queries.current[resource] || {};
    const next = typeof params === 'function' ? params(previous) : Object.keys(params).every(key => key === 'page') ? { ...previous, ...params } : params;
    if (JSON.stringify(previous) === JSON.stringify(next)) return;
    queries.current = { ...queries.current, [resource]: next };
    if (resource === 'messages' && activeChat.current) return openChatRef.current?.(activeChat.current, true);
    if (resource === 'notifications') return notificationsRef.current?.();
    return refreshRef.current?.();
  }, []);
  const openChatRef = useRef(null);
  const notificationsRef = useRef(null);
  const actions = useMemo(() => {
    const getState = () => stateRef.current;
    const blocked = () => { const result = { ok: false, status: 501, error: 'Chức năng này chưa được API hỗ trợ hoặc đang BLOCKED theo chính sách.' }; setError(result.error); return result; };
    const roleActions = user && ['learner','tutor'].includes(user.role) ? (user.role === 'learner' ? createLearnerActions : createTutorActions)({ user, refresh, getState }) : {};
    const markRead = id => apiClient(`/api/notifications/${encodeURIComponent(id)}/read`, { method: 'PATCH', body: {} });
    const deferredMessaging = () => ({ ok: false, status: 501, error: 'Tính năng nhắn tin trực tiếp đang ở lộ trình phiên bản tiếp theo.' });
    return { ...Object.fromEntries(unavailable.map(name => [name, blocked])), ...roleActions,
      setListQuery,
      changeAvailabilityWindow: (from, to) => {
        const meta = getState().availabilityMeta;
        if (meta?.from === from && meta?.to === to) return;
        queries.current = { ...queries.current, lessons: { from, to, order: 'asc', page: 1, limit: 20 } };
        return refresh({ availabilityWindow: { from, to } });
      },
      loadConversations: async () => { chatOpen.current = false; return { ok: true, deferred: true }; },
      closeChat: () => { chatOpen.current = false; activeChat.current = null; chatVersion.current++; setState(previous=>({ ...previous, loadedChat:null, messages:[] })); },
      openChat: async () => ({ ok: true, deferred: true }),
      prepareInvitation: async () => deferredMessaging(),
      loadNotifications,
      refresh, sendOffer: async () => deferredMessaging(),
      markNotificationAsRead: async id => {
        const result = await markRead(id);
        if (result.ok) await loadNotifications();
        else setError(result.error);
        return result;
      },
      markAllNotificationsAsRead: async () => {
        const snapshot = contextSnapshot();
        for (const row of (notice?.key === noticeKey ? notice.rows : []).filter(item => !item.isRead)) {
          if (!snapshotCurrent(snapshot)) return;
          const result = await markRead(row.id);
          if (!result.ok) {
            setError(result.error);
            await loadNotifications();
            return result;
          }
        }
        await loadNotifications();
        return { ok: true };
      },
      openConversation: async () => deferredMessaging(),
      sendMessage: async () => deferredMessaging(),
      respondOffer: async () => deferredMessaging(),
    };
  }, [user?.id, refresh, setListQuery, loadNotifications, notice, noticeKey]);
  openChatRef.current = actions.openChat;
  notificationsRef.current = actions.loadNotifications;
  const currentNotice = notice?.key === noticeKey ? notice : null;
  return <Context.Provider value={{ ...state, ...actions, loading, error: error || authError,
    notifications: currentNotice?.rows ?? [], notificationError: currentNotice?.error,
    notificationRequestId: currentNotice?.requestId,
    notificationStreamError: noticeStreamError?.key === noticeKey ? noticeStreamError : null,
    listMeta: { ...state.listMeta, notifications: currentNotice?.meta },
  }}>{!isLegacyMessages && (error || authError) && <p className="auth-message auth-message--error" role="alert">{error || authError}</p>}{!isLogin && !isLegacyMessages && user && !workspaceRestricted && (state.loadedFor !== user.id || state.loadedRoute !== route) ? <p role="status">{error ? 'Không tải được dữ liệu API. ' : 'Đang tải dữ liệu API…'}{error && <button type="button" onClick={() => refresh()}>Thử lại</button>}</p> : children}</Context.Provider>;
}
export function useLiveDomain() { const value = useContext(Context); if (!value) throw new Error('LiveDomainProvider missing'); return value; }
