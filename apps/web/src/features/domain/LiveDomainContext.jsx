import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import useDemoAuth from '../auth/DemoAuthContext.jsx';
import { apiClient } from '../../api/client.js';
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
  if (financeView(path, search) === 'wallet' || path.endsWith('/dashboard')) {
    const wallet = await apiClient('/api/wallet/me');
    if (!wallet.ok) throw Object.assign(new Error(wallet.error), { status: wallet.status });
    result.wallets = { [user.id]: { accountId: user.id, availableBalance: wallet.data.data.find(row => row.currency === 'VND')?.balance_minor ?? null,
      escrowBalance: wallet.data.held_balance_minor,pendingBalance:wallet.data.pending_balance_minor,sandbox:wallet.data.sandbox,topup:wallet.data.topup,ledger: [] } };
    if (financeView(path, search) === 'wallet') {
      const transactions = await apiPage('/api/wallet/me/transactions', { summary: 'income', ...queries.transactions });
      if (!transactions.ok) throw new Error(transactions.error);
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
  // /login is public and renders no domain data. Keep it mounted through the
  // confirmed-login transition; every protected destination still waits below.
  const isLogin = Boolean(useMatch('/login'));
  const isLegacyMessages = Boolean(useMatch('/messages'));
  const [state, setState] = useState(empty), [loading, setLoading] = useState(false), [error, setError] = useState('');
  const stateRef = useRef(state), version = useRef(0), pending = useRef(null);
  const queries = useRef({}), refreshRef = useRef(null), activeChat = useRef(null), chatOpen = useRef(false), chatVersion = useRef(0);
  stateRef.current = state;
  const refresh = useCallback(async (options = {}) => {
    if (!user) return;
    const revision = ++version.current; setLoading(true);
    try {
      const plan = { path: location.pathname, search: location.search, queries: queries.current, ...options };
      const key = JSON.stringify([user.id, route, plan]);
      if (pending.current?.key !== key) {
        const promise = Promise.all([user.role === 'learner' ? loadLearnerDomain(user, plan) : user.role==='tutor' ? loadTutorDomain(user, plan) : Promise.resolve({listMeta:{}}), commonData(user, plan)]);
        pending.current = { key, promise };
      }
      const current = pending.current;
      let data, common;
      try { [data, common] = await current.promise; } finally { if (pending.current === current) pending.current = null; }
      if (revision !== version.current) return;
      const next = { ...(stateRef.current.loadedRoute === route ? stateRef.current : empty()), ...data, ...common,
        listMeta: { ...data.listMeta, ...common.listMeta }, listQueries: queries.current,
        users: [user], loadedFor: user.id, loadedRoute: route, loading: false };
      stateRef.current = next; setState(next); setError(data.loadErrors?.map(item => `${item.status}: ${item.error}`).join(' · ') || '');
      return { ok: !data.loadErrors?.length };
    } catch (failure) { if (revision === version.current) setError(`${failure.status || ''} ${failure.message}`); return { ok: false, error: failure.message }; }
    finally { if (revision === version.current) setLoading(false); }
  }, [user?.id, user?.context, route]);
  refreshRef.current = refresh;
  useEffect(() => { version.current++; queries.current = {}; chatOpen.current = false; activeChat.current = null; chatVersion.current++; pending.current = null; setState(empty()); stateRef.current = empty(); }, [user?.id, user?.context]);
  useEffect(() => { queries.current = {}; chatOpen.current = false; activeChat.current = null; }, [location.pathname]);
  useEffect(() => { if (user && !isLegacyMessages) refresh(); return () => { version.current++; chatVersion.current++; }; }, [user?.id, user?.context, refresh, isLegacyMessages]);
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
    const mutateEndpoint = async (endpoint, body, method = 'POST') => { const result = await apiClient(endpoint, { method, body }); if (result.ok) { await refresh({ availabilityWindow: getState().availabilityMeta }); if (endpoint.startsWith('/api/notifications/')) await notificationsRef.current?.(); } else setError(`${result.status}: ${result.error}`); return result; };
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
      loadNotifications: async () => {
        const revision = version.current;
        const result = await apiPage('/api/notifications', queries.current.notifications);
        if (revision !== version.current) return result;
        if (!result.ok) { setError(result.error); return result; }
        setState(previous=>({ ...previous, notifications: result.data.map(row=>({ ...row, recipientId:user.id, isRead:Boolean(row.read_at),createdAt:row.created_at,link:row.action_url })), listMeta:{ ...previous.listMeta,notifications:result.meta } })); return result;
      },
      refresh, sendOffer: async () => deferredMessaging(), markNotificationAsRead: id => mutateEndpoint(`/api/notifications/${encodeURIComponent(id)}/read`, {}, 'PATCH'),
      markAllNotificationsAsRead: async () => { for (const row of getState().notifications.filter(item => !item.isRead)) { const result = await apiClient(`/api/notifications/${row.id}/read`, { method: 'PATCH', body: {} }); if (!result.ok) { setError(result.error); await notificationsRef.current?.(); return result; } } await notificationsRef.current?.(); return { ok: true }; },
      openConversation: async () => deferredMessaging(),
      sendMessage: async () => deferredMessaging(),
      respondOffer: async () => deferredMessaging(),
    };
  }, [user?.id, refresh, setListQuery]);
  openChatRef.current = actions.openChat;
  notificationsRef.current = actions.loadNotifications;
  return <Context.Provider value={{ ...state, ...actions, loading, error: error || authError }}>{!isLegacyMessages && (error || authError) && <p className="auth-message auth-message--error" role="alert">{error || authError}</p>}{!isLogin && !isLegacyMessages && user && (state.loadedFor !== user.id || state.loadedRoute !== route) ? <p role="status">{error ? 'Không tải được dữ liệu API. ' : 'Đang tải dữ liệu API…'}{error && <button type="button" onClick={() => refresh()}>Thử lại</button>}</p> : children}</Context.Provider>;
}
export function useLiveDomain() { const value = useContext(Context); if (!value) throw new Error('LiveDomainProvider missing'); return value; }
