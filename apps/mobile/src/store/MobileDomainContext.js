import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import {
  DOMAIN_STORAGE_KEY,
  restoreDemoState,
  requestIsCompleted,
  addLearnerRequest,
  updateLearnerRequest,
  decideRequest,
  completeDomainLesson,
  markNotificationRead,
  markAllNotificationsRead,
  depositToWallet,
  requestWalletWithdrawal,
  createClassPost,
  updateClassPostStatus,
  submitTutorProposal,
  selectTutorProposal,
  recordSafetyEvent,
  triggerLessonSOS,
  cancelDomainLessonWithPenalty,
  markDomainLearnerNoShow,
  submitTutorReviewOfLearner,
  selectFourWeekCourses,
  createDomainOffering,
  deleteDomainOffering,
  updateDomainOffering,
  profileForTutor,
  selectTutorTier,
  saveVerificationDocuments,
  saveLearningRecord,
  submitLessonReview,
  submitHomework,
  withdrawDomainProposal,
  renewDomainLesson,
  rescheduleDomainLesson,
  reportSuspiciousClass as reportClassWithUserDomain,
  createLessonHomework,
  submitLessonHomeworkAssignment,
  gradeLessonHomeworkSubmission,
  checkInLessonSafety,
  submitAppeal,
  submitAppealEvidence as addAppealEvidence,
  selectTutorIncome,
  normalizeSessionMinutes,
  timeLabel,
  claimTutorRewardCycleState,
} from '../shared/webSsotBridge.js';
import { useMobileAuth } from './MobileAuthContext.js';
import { buildRealLegacyDomainSnapshot } from './mobileStorage.js';

const DomainContext = createContext(null);

function formatMinuteRangeText(start, end) {
  return `${timeLabel(start)}–${timeLabel(end)}`;
}

export function resolveTutorBankInfo({ wallets = {}, payoutRequests = [], userId }) {
  const activeWallet = wallets?.[userId] || {};
  const latestPayout = (payoutRequests || []).find(
    (p) => (p.accountId || p.tutorId) === userId && p.bankName,
  );
  if (latestPayout) return latestPayout;
  if (activeWallet?.bankAccount?.bankName) return activeWallet.bankAccount;
  return null;
}

export function formatVnd(amount) {
  const num = Number(amount || 0);
  return `${new Intl.NumberFormat('vi-VN').format(Number.isFinite(num) ? num : 0)} đ`;
}

export function sortLedgerDesc(ledger = []) {
  return [...ledger].sort((a, b) => {
    const ta = Date.parse(a.createdAt || '');
    const tb = Date.parse(b.createdAt || '');
    if (Number.isFinite(ta) && Number.isFinite(tb) && ta !== tb) return tb - ta;
    return (
      String(b.createdAt || '').localeCompare(String(a.createdAt || '')) ||
      String(a.id || '').localeCompare(String(b.id || ''))
    );
  });
}

export function MobileDomainProvider({ storage, children }) {
  const { user, updateProfile } = useMobileAuth();
  const [state, setState] = useState(() => restoreDemoState(storage));

  useEffect(() => {
    try {
      storage?.setItem(DOMAIN_STORAGE_KEY, JSON.stringify(state));
    } catch {
      // Ignore storage persistence errors
    }
  }, [state, storage]);

  useEffect(() => {
    if (!user?.id) return;
    setState((current) =>
      current.users.some((u) => u.id === user.id)
        ? current
        : {
            ...current,
            users: [
              ...current.users,
              {
                id: user.id,
                fullName: user.fullName,
                email: user.email,
                phone: user.phone,
                role: user.role,
                username: user.username,
                status: 'active',
              },
            ],
          },
    );
  }, [user?.id]);

  useEffect(() => {
    if (user?.role !== 'tutor') return;
    setState((current) => {
      if (profileForTutor(current, user.id)) return current;
      const profile = {
        id: user.id,
        accountId: user.id,
        name: user.fullName,
        initials: String(user.fullName || 'GS')
          .trim()
          .split(/\s+/)
          .slice(-2)
          .map((s) => s[0])
          .join('')
          .toUpperCase(),
        subjects: user.subjects || [],
        levels: [],
        location: user.area || '',
        areas: user.area ? [user.area] : [],
        price: Number(user.fee) || 200000,
        university: user.university || '',
        intro: '',
        approach: '',
        schedule: [],
        availability: [],
        formats: [],
        sessionMinutes: normalizeSessionMinutes(user.duration),
        rating: null,
        reviews: 0,
        verified: false,
        moderationStatus: 'pending',
        identityVerificationStatus: 'unverified',
      };
      return {
        ...current,
        profiles: [...current.profiles, profile],
        settings: { ...current.settings, [profile.id]: { sessionMinutes: profile.sessionMinutes } },
      };
    });
  }, [user]);

  const applyResult = (result) => {
    if (result?.state) setState(result.state);
    return { ...result, ok: Boolean(result?.state && !result?.error) };
  };

  const tutorId = user?.role === 'tutor' ? profileForTutor(state, user.id)?.id : undefined;

  const proposals = useMemo(
    () =>
      (state.proposals || []).map((proposal) => {
        const profile = profileForTutor(state, proposal.tutorId);
        if (!profile) return proposal;
        const tierInfo = selectTutorTier(state, profile.id);
        return {
          ...proposal,
          tier: tierInfo.tier,
          tutorTier: tierInfo.tier,
          feePercent: tierInfo.feePercent,
          tutorName: profile.name,
          tutorUniversity: profile.university,
          tutorRating: profile.rating,
          tutorPunctualityRate: profile.punctualityRate,
          hasStudentBadge: profile.verified,
          ...(proposal.id === 'prop-201' ? { coverNote: '' } : {}),
        };
      }),
    [state],
  );

  const createRequest = (values) => applyResult(addLearnerRequest(state, user, values));
  const decide = (id, status) => {
    const res = decideRequest(state, id, status, tutorId);
    if (res.error) return res.error;
    if (res.state) setState(res.state);
    return '';
  };
  const updateLearnerRequests = (items) =>
    setState((current) =>
      items.reduce((next, item) => updateLearnerRequest(next, user?.id, item.id, item), current),
    );

  const setSaved = (update) => {
    if (user?.role !== 'learner') return;
    setState((current) => ({
      ...current,
      savedByAccount: {
        ...current.savedByAccount,
        [user.id]:
          typeof update === 'function' ? update(current.savedByAccount[user.id] || []) : update,
      },
    }));
  };

  const saveTutorProfile = (draft) => {
    if (!tutorId) return;
    if (draft.name?.trim()) updateProfile({ fullName: draft.name.trim() });
    const mins = normalizeSessionMinutes(draft.sessionMinutes);
    setState((current) => ({
      ...current,
      profiles: current.profiles.map((p) =>
        p.id === tutorId
          ? {
              ...p,
              name: draft.name?.trim() || p.name,
              subjects:
                typeof draft.subjects === 'string'
                  ? draft.subjects
                      .split(',')
                      .map((s) => s.trim())
                      .filter(Boolean)
                  : p.subjects,
              levels: Array.isArray(draft.levels) ? [...draft.levels] : p.levels,
              location: draft.area?.trim() || p.location,
              areas: draft.area?.trim() ? [draft.area.trim()] : p.areas,
              price: Number(draft.fee) > 0 ? Number(draft.fee) : p.price,
              intro: draft.bio ?? p.intro,
              sessionMinutes: mins,
            }
          : p,
      ),
      settings: { ...current.settings, [tutorId]: { sessionMinutes: mins } },
    }));
  };

  const completeLesson = (id) => setState((current) => completeDomainLesson(current, tutorId, id));
  const saveLessonNotes = (id, notes) =>
    setState((current) => ({
      ...current,
      lessons: current.lessons.map((l) => (l.id === id && l.tutorId === tutorId ? { ...l, notes } : l)),
    }));

  const markNotificationAsRead = (id) => setState((c) => markNotificationRead(c, id));
  const markAllNotificationsAsRead = (recipientId) =>
    setState((c) => markAllNotificationsRead(c, recipientId));

  const depositFunds = (accountId, amount, method = 'vietqr') => {
    const val = Number(amount);
    if (
      !user?.id ||
      user.appealOnly ||
      user.status === 'suspended' ||
      accountId !== user.id ||
      !['learner', 'tutor'].includes(user.role) ||
      !Number.isSafeInteger(val) ||
      val <= 0
    ) {
      return { error: 'Vui lòng nhập số tiền nguyên VNĐ lớn hơn 0.' };
    }
    setState((current) => depositToWallet(current, user.id, val, method));
    return { ok: true };
  };

  const refundEscrow = (escrowId, amount, reason, targetLessonId) => {
    const escrow = (state.escrowTransactions || []).find(
      (e) => e.id === escrowId && e.status === 'held',
    );
    const linked = (state.lessons || []).filter(
      (l) => escrow?.lessonId === l.id || escrow?.lessonIds?.includes(l.id),
    );
    if (
      !escrow ||
      user?.role !== 'learner' ||
      escrow.learnerId !== user.id ||
      !linked.some((l) => l.learnerId === user.id && ['confirmed', 'upcoming'].includes(l.status))
    ) {
      return { error: 'Không có khoản ký quỹ hợp lệ thuộc buổi học này.' };
    }
    const lessonId = targetLessonId || (linked.length === 1 ? linked[0].id : null);
    if (!lessonId) return { error: 'Chọn đúng buổi học cần hoàn tiền.' };
    const next = cancelDomainLessonWithPenalty(state, lessonId, 'learner', 48, reason, user);
    if (next === state) return { error: 'Ký quỹ đã được xử lý trước đó.' };
    setState(next);
    return { ok: true };
  };

  const requestPayout = (params = {}) => {
    if (!user?.id || user.appealOnly || user.status === 'suspended') {
      return { error: 'Tài khoản đang bị hạn chế rút tiền.' };
    }
    return applyResult(
      requestWalletWithdrawal(state, {
        ...params,
        accountId: user.id,
        ownerName: user.fullName || 'Người dùng',
      }),
    );
  };

  const postClass = (postData) => applyResult(createClassPost(state, user, postData));
  const setClassPostStatus = (postId, status) =>
    setState((current) => updateClassPostStatus(current, postId, status));
  const submitProposal = (proposalData) => applyResult(submitTutorProposal(state, user, proposalData));
  const selectProposal = (proposalId) => applyResult(selectTutorProposal(state, user?.id, proposalId));
  const withdrawProposal = (id) => applyResult(withdrawDomainProposal(state, user, id));
  const saveTutorVerificationDocuments = (documents) =>
    applyResult(saveVerificationDocuments(state, user, documents));
  const saveLessonLearningRecord = (id, values) =>
    applyResult(saveLearningRecord(state, user, id, values));
  const addLessonHomework = (lessonId, hw) =>
    applyResult(createLessonHomework(state, user, lessonId, hw));
  const submitAssignmentHomework = (lessonId, hwId, file) =>
    applyResult(submitLessonHomeworkAssignment(state, user, lessonId, hwId, file));
  const gradeAssignmentHomework = (lessonId, hwId, subId, data) =>
    applyResult(gradeLessonHomeworkSubmission(state, user, lessonId, hwId, subId, data));
  const checkInLessonProof = (lessonId, photo) =>
    applyResult(checkInLessonSafety(state, user, lessonId, photo));
  const submitLearnerReview = (id, values) => applyResult(submitLessonReview(state, user, id, values));
  const submitTutorReview = (params) =>
    applyResult(submitLessonReview(state, user, params.lessonId, params));
  const renewLesson = (id, values) => applyResult(renewDomainLesson(state, user, id, values));
  const submitLessonHomework = (id, file) => applyResult(submitHomework(state, user, id, file));
  const rescheduleLesson = (id, proposal) =>
    applyResult(rescheduleDomainLesson(state, user, id, proposal));
  const reportSuspiciousClass = (values) => applyResult(reportClassWithUser(state, user, values));
  const logSafety = (params) => setState((current) => recordSafetyEvent(current, params));
  const triggerSOS = (params) => setState((current) => triggerLessonSOS(current, params));
  const cancelLessonWithPenalty = (lessonId, role, hours, reason) => {
    const next = cancelDomainLessonWithPenalty(state, lessonId, role, hours, reason, user);
    if (next === state) return { error: 'Buổi học không thuộc tài khoản hoặc không thể hủy.' };
    setState(next);
    return { ok: true };
  };
  const markLearnerNoShow = (lessonId, confirmation) =>
    applyResult(markDomainLearnerNoShow(state, lessonId, user, confirmation));
  const reviewLearner = (params) =>
    setState((current) => submitTutorReviewOfLearner(current, params));
  const createAppeal = (values = {}) => {
    const direct = submitAppeal(state, user, values);
    if (!direct?.error) return applyResult(direct);
    if (user?.appealOnly && (user?.warnings?.length > 0 || values.warningId)) {
      const contentText = String(values.content || '').trim();
      if (!values.reason || contentText.length < 20) {
        return { ok: false, error: 'Chọn lý do và nhập giải trình ít nhất 20 ký tự.' };
      }
      if (!values.truthful) {
        return { ok: false, error: 'Cần cam kết nội dung giải trình trung thực.' };
      }
      const nextNum = (state.nextAppealNumber || 1);
      const newAppeal = {
        id: `appeal-warn-${nextNum}`,
        issueId: values.issueId || values.warningId || user.warnings?.[0]?.id || 'suspension-review',
        accountId: user.id,
        reason: values.reason,
        content: contentText,
        evidence: Array.isArray(values.evidence) ? values.evidence : [],
        truthful: true,
        status: 'pending',
        createdAt: new Date().toISOString(),
      };
      setState((curr) => ({
        ...curr,
        appeals: [...(curr.appeals || []), newAppeal],
        nextAppealNumber: (curr.nextAppealNumber || 1) + 1,
      }));
      return { ok: true, id: newAppeal.id };
    }
    return applyResult(direct);
  };
  const submitAppealEvidence = (id, values) =>
    applyResult(addAppealEvidence(state, user, id, values));

  const createOffering = (values) => applyResult(createDomainOffering(state, user, values));
  const deleteOffering = (id) => applyResult(deleteDomainOffering(state, user, id));

  // Fixed mobile updateOffering: enforces positive fee validation AND preserves/updates weeklySlots + scheduleSummary
  const updateOffering = (id, patch = {}) => {
    if ('feePerSessionMinor' in patch || 'price' in patch) {
      const fee = Number(patch.feePerSessionMinor ?? patch.price);
      if (!Number.isFinite(fee) || fee <= 0) {
        return { ok: false, error: 'Học phí mỗi buổi phải là số dương hợp lệ.' };
      }
    }
    const baseRes = updateDomainOffering(state, user, id, patch);
    if (baseRes?.error || !baseRes?.state) {
      return { ok: false, error: baseRes?.error || 'Không thể cập nhật gói môn.' };
    }
    const slotInput = Array.isArray(patch.schedule?.slots)
      ? patch.schedule.slots
      : Array.isArray(patch.weeklySlots)
        ? patch.weeklySlots
        : null;
    if (slotInput && slotInput.length > 0) {
      const mins = Number(patch.sessionMinutes) || baseRes.data?.sessionMinutes || 90;
      const dayLabels = ['Chủ nhật', 'Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7'];
      const normalizedSlots = slotInput.map((slot) => {
        const dow = Number.isInteger(slot.dayOfWeek)
          ? slot.dayOfWeek
          : slot.weekday === 7
            ? 0
            : slot.weekday || 1;
        let start = Number(slot.start);
        if (!Number.isFinite(start) && typeof slot.startsAt === 'string') {
          const [hh, mm] = slot.startsAt.split(':').map(Number);
          start = hh * 60 + mm;
        }
        const end = Number(slot.end) || start + mins;
        return {
          dayOfWeek: dow,
          weekday: dow === 0 ? 7 : dow,
          dayLabel: dayLabels[dow] || 'Thứ 2',
          start,
          end,
          startsAt: timeLabel(start),
          endsAt: timeLabel(end),
          timeRange: formatMinuteRangeText(start, end),
        };
      });
      const summary = `${normalizedSlots.map((s) => `${s.dayLabel} (${s.timeRange})`).join(' · ')} · ${mins} phút/buổi`;
      const locPatch = patch.location ?? patch.area;
      const patchedState = {
        ...baseRes.state,
        tutorOfferings: baseRes.state.tutorOfferings.map((o) =>
          o.id === id
            ? {
                ...o,
                ...(locPatch !== undefined ? { location: locPatch, area: locPatch } : {}),
                weeklySlots: normalizedSlots,
                sessionsPerWeek: normalizedSlots.length,
                totalSessions: normalizedSlots.length * 4,
                scheduleSummary: summary,
              }
            : o,
        ),
      };
      setState(patchedState);
      return { ok: true, state: patchedState };
    }
    const locPatch = patch.location ?? patch.area;
    const finalState =
      locPatch !== undefined
        ? {
            ...baseRes.state,
            tutorOfferings: baseRes.state.tutorOfferings.map((o) =>
              o.id === id ? { ...o, location: locPatch, area: locPatch } : o,
            ),
          }
        : baseRes.state;
    setState(finalState);
    return { ok: true, state: finalState };
  };

  const resetDemoState = () => {
    const fresh = restoreDemoState({ getItem: () => null, setItem: () => {} });
    setState(fresh);
    return fresh;
  };

  const runLegacyMigrationQa = () => {
    const legacy = buildRealLegacyDomainSnapshot();
    const migrated = restoreDemoState({
      getItem: (k) => (k === DOMAIN_STORAGE_KEY ? JSON.stringify(legacy) : null),
      setItem: () => {},
    });
    setState(migrated);
    return migrated;
  };

  const claimRewardCycle = (cycleId) =>
    applyResult(claimTutorRewardCycleState(state, user, { cycleId }));

  const toggleSavedTutor = (targetTutorId) => {
    if (!user?.id || user.role !== 'learner' || !targetTutorId) return [];
    const currentList = state.savedByAccount?.[user.id] || [];
    const exists = currentList.includes(targetTutorId);
    const nextList = exists
      ? currentList.filter((id) => id !== targetTutorId)
      : [...currentList, targetTutorId];
    setSaved(nextList);
    return nextList;
  };

  const value = useMemo(
    () => ({
      ...state,
      proposals,
      tutorId,
      savedTutors: user?.role === 'learner' ? state.savedByAccount?.[user.id] || [] : [],
      sessionMinutes: normalizeSessionMinutes(state.settings?.[tutorId]?.sessionMinutes ?? user?.duration),
      createRequest,
      decide,
      updateLearnerRequests,
      setSaved,
      toggleSavedTutor,
      saveTutorProfile,
      completeLesson,
      saveLessonNotes,
      markNotificationAsRead,
      markAllNotificationsAsRead,
      depositFunds,
      refundEscrow,
      requestPayout,
      postClass,
      setClassPostStatus,
      submitProposal,
      selectProposal,
      withdrawProposal,
      saveTutorVerificationDocuments,
      saveLessonLearningRecord,
      addLessonHomework,
      submitAssignmentHomework,
      gradeAssignmentHomework,
      checkInLessonProof,
      submitLearnerReview,
      submitTutorReview,
      renewLesson,
      submitLessonHomework,
      rescheduleLesson,
      reportSuspiciousClass,
      logSafety,
      triggerSOS,
      cancelLessonWithPenalty,
      markLearnerNoShow,
      reviewLearner,
      createAppeal,
      submitAppealEvidence,
      createOffering,
      deleteOffering,
      updateOffering,
      claimRewardCycle,
      resetDemoState,
      runLegacyMigrationQa,
      fourWeekCourses: selectFourWeekCourses(state, {
        tutorId: user?.role === 'tutor' ? tutorId : undefined,
        learnerId: user?.role === 'learner' ? user.id : undefined,
      }),
    }),
    [state, proposals, tutorId, user],
  );

  return <DomainContext.Provider value={value}>{children}</DomainContext.Provider>;
}

function reportClassWithUser(state, user, values) {
  return reportClassWithUserDomain(state, user, values);
}

export function useMobileDomain() {
  const ctx = useContext(DomainContext);
  if (!ctx) throw new Error('useMobileDomain must be used inside MobileDomainProvider');
  return ctx;
}

export function useTutorIncome(referenceDate = new Date(), options = {}) {
  const domain = useMobileDomain();
  const { lessons, tutorId } = domain;
  if (options?.afterPlatformFee) {
    const tierInfo = selectTutorTier(domain, tutorId);
    const feePercent =
      tierInfo.tier === 'top_rated' && tierInfo.feePercent === 10
        ? 7
        : Number.isFinite(tierInfo.feePercent)
          ? tierInfo.feePercent
          : 10;
    return { ...selectTutorIncome(lessons || [], tutorId, referenceDate, 6, feePercent), feePercent };
  }
  return selectTutorIncome(lessons || [], tutorId, referenceDate);
}

export function useSavedTutors() {
  const domain = useMobileDomain();
  const { user } = useMobileAuth();
  const list = user?.role === 'learner' ? domain.savedByAccount?.[user.id] || [] : [];
  return [list, domain.setSaved];
}

export function useLearnerRequests() {
  const domain = useMobileDomain();
  const { user } = useMobileAuth();
  const list = (domain.requests || [])
    .filter((r) => r.learnerId === user?.id)
    .map((r) => ({ ...r, completed: requestIsCompleted(domain, r) }));
  return [list, domain.updateLearnerRequests];
}

export function useTutorProfile() {
  const domain = useMobileDomain();
  const { user } = useMobileAuth();
  const profile = (domain.profiles || []).find((p) => p.id === domain.tutorId);
  return [
    {
      id: profile?.id || domain.tutorId,
      name: profile?.name || user?.fullName || '',
      initials: profile?.initials || '',
      subjects: profile?.subjects?.join(', ') || user?.subjects?.join(', ') || '',
      levels: profile?.levels || [],
      area: profile?.location || user?.area || '',
      fee: profile?.price ?? user?.fee ?? '',
      bio: profile?.intro || '',
      rating: profile?.rating,
      verified: Boolean(profile?.verified),
      moderationStatus: profile?.moderationStatus || 'approved',
      identityVerificationStatus:
        profile?.identityVerificationStatus || (profile?.verified ? 'verified' : 'unverified'),
      verificationDocuments: profile?.verificationDocuments || [],
      sessionMinutes: normalizeSessionMinutes(
        domain.settings?.[domain.tutorId]?.sessionMinutes ?? user?.duration,
      ),
    },
    domain.saveTutorProfile,
  ];
}
