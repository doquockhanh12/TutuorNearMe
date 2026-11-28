import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import useDemoAuth from '../auth/DemoAuthContext.jsx';
import { apiClient } from '../../api/client.js';
import { useLocation, useMatch } from 'react-router-dom';
import { apiPage, financeView } from '../../api/page.js';
import { invitationPayload, loadInvitationOfferings } from '../../api/invitations.js';
import { financialError } from '../../api/payments.js';
import { loadLearnerDomain, createLearnerActions, learnerRead, mapClass, mapSlot } from '../../api/learner.js';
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

function messagesFor(threadId, rows) {
  return [...rows].reverse().map(row => ({ id: row.id, threadId,
    senderId: row.sender_id, type: row.type, text: row.body || '', content: row.body || '', createdAt: row.created_at,
    offerData: row.invitation ? { id: row.invitation.id, status: row.invitation.status, offeringId: row.invitation.offering_id,
      sessionFee: row.invitation.fee_per_session_minor, sessionsCount: row.invitation.sessions_count,
      proposals: row.invitation.offer_session_slots.map(mapSlot), format: row.invitation.format } : undefined }));
}
function threadsFor(user, threads) { return threads.map(thread => ({ id: thread.id, kind: thread.kind, classPostId: thread.class_post_id, participants: [user.id],
      learnerId: user.role === 'learner' ? user.id : undefined, tutorId: user.role === 'tutor' ? user.id : undefined,
      tutorName: `Hội thoại ${thread.id.slice(0, 8)}`, learnerName: `Hội thoại ${thread.id.slice(0, 8)}`,
      lastMessageText: '', unreadCount: 0, createdAt: thread.created_at })); }
async function commonData(user, { path, search, queries, chatOpen, activeChat }) {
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
  if (path === '/messages' || chatOpen) {
    const threads = await apiPage('/api/conversations', queries.conversations);
    if (!threads.ok) throw new Error(threads.error);
    result.chatThreads = threadsFor(user, threads.data); result.activeChatThread = null; result.listMeta.conversations = threads.meta;
    if (activeChat && !result.chatThreads.some(row => row.id === activeChat)) {
      const selected = await apiPage('/api/conversations', { id: activeChat });
      if (!selected.ok) throw new Error(selected.error);
      result.activeChatThread = threadsFor(user, selected.data)[0] || null;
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
  const [state, setState] = useState(empty), [loading, setLoading] = useState(false), [error, setError] = useState('');
  const stateRef = useRef(state), version = useRef(0), operations = useRef(new Map()), pending = useRef(null);
  const queries = useRef({}), refreshRef = useRef(null), activeChat = useRef(null), chatOpen = useRef(false), chatVersion = useRef(0), invitationVersion = useRef(0);
  stateRef.current = state;
  const refresh = useCallback(async (options = {}) => {
    if (!user) return;
    const revision = ++version.current; setLoading(true);
    try {
      const plan = { path: location.pathname, search: location.search, queries: queries.current, ...options };
      const key = JSON.stringify([user.id, route, plan]);
      if (pending.current?.key !== key) {
        const promise = Promise.all([user.role === 'learner' ? loadLearnerDomain(user, plan) : user.role==='tutor' ? loadTutorDomain(user, plan) : Promise.resolve({listMeta:{}}), commonData(user, { ...plan, chatOpen: chatOpen.current, activeChat: activeChat.current || new URLSearchParams(location.search).get('thread') })]);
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
  useEffect(() => { version.current++; queries.current = {}; chatOpen.current = false; activeChat.current = null; chatVersion.current++; invitationVersion.current++; operations.current.clear(); pending.current = null; setState(empty()); stateRef.current = empty(); }, [user?.id, user?.context]);
  useEffect(() => { queries.current = {}; chatOpen.current = false; activeChat.current = null; invitationVersion.current++; }, [location.pathname]);
  useEffect(() => { if (user) refresh(); return () => { version.current++; chatVersion.current++; }; }, [user?.id, user?.context, refresh]);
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
    const mutate = async (path, body, method = 'POST') => { const result = await apiClient(`/api/${path}`, { method, body }); if (result.ok) { await refresh({ availabilityWindow: getState().availabilityMeta }); if (activeChat.current) await openChatRef.current?.(activeChat.current, true); if (path.startsWith('notifications/')) await notificationsRef.current?.(); } else setError(`${result.status}: ${result.error}`); return result; };
    const operation = async (kind, payload, run) => { const key = `${kind}:${JSON.stringify(payload)}`; if (!operations.current.has(key)) operations.current.set(key, crypto.randomUUID()); const result = await run(operations.current.get(key)); if (result.ok) operations.current.delete(key); return result; };
    return { ...Object.fromEntries(unavailable.map(name => [name, blocked])), ...roleActions,
      setListQuery,
      changeAvailabilityWindow: (from, to) => {
        const meta = getState().availabilityMeta;
        if (meta?.from === from && meta?.to === to) return;
        queries.current = { ...queries.current, lessons: { from, to, order: 'asc', page: 1, limit: 20 } };
        return refresh({ availabilityWindow: { from, to } });
      },
      loadConversations: async () => { if (getState().listMeta.conversations && (chatOpen.current || location.pathname === '/messages')) return; chatOpen.current = true; return refreshRef.current(); },
      closeChat: () => { chatOpen.current = false; activeChat.current = null; chatVersion.current++; setState(previous=>({ ...previous, loadedChat:null, messages:[] })); },
      openChat: async (id, force = false) => {
        if (!id || !force && getState().loadedChat === id) return;
        if (activeChat.current !== id) queries.current = { ...queries.current, messages: {} };
        const revision = ++chatVersion.current; activeChat.current = id;
        const result = await apiPage(`/api/conversations/${id}/messages`, { order: 'desc', ...queries.current.messages });
        if (revision !== chatVersion.current) return result;
        if (!result.ok) { setError(`${result.status}: ${result.error}`); return result; }
        let post;
        const thread = getState().chatThreads.find(row => row.id === id) || getState().activeChatThread;
        if (thread?.classPostId) { try { post = mapClass(await learnerRead(`/classes/${thread.classPostId}`), user); } catch (failure) { setError(failure.message); } }
        if (revision !== chatVersion.current) return result;
        setState(previous => ({ ...previous, loadedChat: id, messages: messagesFor(id, result.data),
          ...(post ? { classPosts: [post] } : {}), listMeta: { ...previous.listMeta, messages: result.meta } }));
        return result;
      },
      prepareInvitation: async (_thread, selectedOfferingId, page = 1) => {
        const revision = ++invitationVersion.current;
        setState(previous=>({ ...previous, tutorOfferings: [], invitationOfferingsLoading: true, invitationOfferingsError: '' }));
        const result = await loadInvitationOfferings({ page, offeringId: selectedOfferingId });
        if (revision !== invitationVersion.current || getState().loadedFor !== user.id) return { ok: false, error: 'Phiên dữ liệu đã thay đổi.' };
        setState(previous=>({ ...previous, tutorOfferings: result.ok ? result.data : [], invitationOfferingsLoading: false,
          invitationOfferingsError: result.ok ? '' : result.error || 'Chưa tải được gói môn dạy.',
          listMeta: { ...previous.listMeta, ...(result.ok ? { invitationOfferings: result.meta } : {}) } }));
        return result;
      },
      loadNotifications: async () => {
        const revision = version.current;
        const result = await apiPage('/api/notifications', queries.current.notifications);
        if (revision !== version.current) return result;
        if (!result.ok) { setError(result.error); return result; }
        setState(previous=>({ ...previous, notifications: result.data.map(row=>({ ...row, recipientId:user.id, isRead:Boolean(row.read_at),createdAt:row.created_at,link:row.action_url })), listMeta:{ ...previous.listMeta,notifications:result.meta } })); return result;
      },
      refresh, sendOffer: async (threadId, input) => {
        try {
          return await operation(`invitation:${threadId}`, input, operationId => mutate(`conversations/${threadId}/invitations`,
            invitationPayload(operationId, input, { thread: getState().chatThreads.find(row => row.id === threadId) || getState().activeChatThread, classPosts: getState().classPosts })));
        } catch (failure) { return { ok: false, error: failure.message }; }
      }, markNotificationAsRead: id => mutate(`notifications/${id}/read`, {}, 'PATCH'),
      markAllNotificationsAsRead: async () => { for (const row of getState().notifications.filter(item => !item.isRead)) { const result = await apiClient(`/api/notifications/${row.id}/read`, { method: 'PATCH', body: {} }); if (!result.ok) { setError(result.error); await notificationsRef.current?.(); return result; } } await notificationsRef.current?.(); return { ok: true }; },
      openConversation: async (tutorId, classId) => {
        const profile = getState().profiles.find(item => item.id === tutorId);
        let accountId = profile?.accountId;
        if (!accountId) { const detail = await apiClient(`/api/tutors/${tutorId}`); if (!detail.ok) return detail; accountId = detail.data.users_tutor_profiles_user_idTousers?.id; }
        if (!accountId) return { ok: false, error: 'API chưa trả định danh người tham gia.' };
        const contextClassId = getState().classPosts.find(row => row.id === classId && row.status === 'open' && row.moderationStatus !== 'rejected')?.id;
        return operation('conversation', { tutorId, classId: contextClassId }, async operationId => { const result = await mutate('conversations', { operationId, counterpartyUserId: accountId, ...(contextClassId ? { classId: contextClassId } : {}) }); return result.ok ? { ...result, threadId: result.data.id } : result; });
      },
      sendMessage: (id, text) => operation(`message:${id}`, { text }, operationId => mutate(`conversations/${id}/messages`, { operationId, text })),
      respondOffer: async (messageId, status, input) => {
        const message = getState().messages.find(row => row.id === messageId);
        if (!message?.offerData?.id) return { ok: false, error: 'Không tìm thấy lời mời.' };
        if (status !== 'accepted') return mutate(`commercial-offers/${message.offerData.id}/reject`, {});
        if (input?.paymentConsent !== true) return { ok: false, error: 'Cần xác nhận giữ toàn bộ học phí.' };
        const result = await operation(`accept-offer:${message.offerData.id}`, {}, operationId => mutate(`commercial-offers/${message.offerData.id}/accept`, { operationId, paymentConsent: true }));
        return result.ok ? result : { ...result, error: financialError(result) };
      },
    };
  }, [user?.id, refresh, setListQuery]);
  openChatRef.current = actions.openChat;
  notificationsRef.current = actions.loadNotifications;
  return <Context.Provider value={{ ...state, ...actions, loading, error: error || authError }}>{(error || authError) && <p className="auth-message auth-message--error" role="alert">{error || authError}</p>}{!isLogin && user && (state.loadedFor !== user.id || state.loadedRoute !== route) ? <p role="status">{error ? 'Không tải được dữ liệu API. ' : 'Đang tải dữ liệu API…'}{error && <button type="button" onClick={() => refresh()}>Thử lại</button>}</p> : children}</Context.Provider>;
}
export function useLiveDomain() { const value = useContext(Context); if (!value) throw new Error('LiveDomainProvider missing'); return value; }
