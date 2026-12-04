import React, { useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { CoralBadge, CoralButton, CoralEmptyState, CoralInput } from '../../components/coral/CoralControls';
import { CoralIcon3D, subjectToCoralIconName } from '../../components/coral/CoralIcon3D';
import { CoralCard, CoralHeader, CoralScreen } from '../../components/coral/CoralLayout';
import { LucianBottomSheet } from '../../components/lucian/LucianBottomSheet';
import { LucianCategoryBar } from '../../components/lucian/LucianCategoryBar';
import { LucianEmptySearch } from '../../components/lucian/LucianEmptySearch';
import { LucianInlineAlert } from '../../components/lucian/LucianToastAndAlert';
import {
  canonicalCategoryPills,
  detectSameSubjectOrUidConflict,
  detectSchoolConflict,
  evaluatePrimaryCurriculumGuard,
} from '../../shared/webSsotBridge';
import { useMobileAuth } from '../../store/MobileAuthContext';
import { formatVnd, useMobileDomain, useTutorProfile } from '../../store/MobileDomainContext';
import { useAppTheme } from '../../theme/ThemeContext';
import { spacing, typography } from '../../theme/tokens';

/**
 * M19 — Tutor Find Students / Open Class Posts Screen.
 * Enforces School Conflict, Same Auth UID/eKYC conflict, and Primary Curriculum Guard on submit.
 */
export default function TutorFindStudentsScreen({ bottomTabs, headerChrome = {} }) {
  const { colors } = useAppTheme();
  const { user } = useMobileAuth();
  const [tutorProfile] = useTutorProfile();
  const {
    classPosts = [],
    proposals = [],
    users = [],
    submitProposal,
    reportSuspiciousClass,
  } = useMobileDomain();

  const [query, setQuery] = useState('');
  const [subjectFilter, setSubjectFilter] = useState('all');
  const [applyPost, setApplyPost] = useState(null);
  const [proposedFee, setProposedFee] = useState('');
  const [pitch, setPitch] = useState('');
  const [applyError, setApplyError] = useState('');
  const [notice, setNotice] = useState(null);

  const categories = useMemo(() => {
    return (canonicalCategoryPills || []).map((cat, idx) => {
      const label = typeof cat === 'string' ? cat : cat?.name || cat?.label || '';
      const isAll = idx === 0 || cat?.id === 'all' || label.toLowerCase().includes('tất cả');
      const key = isAll ? 'all' : cat?.id || label;
      return {
        key,
        label: isAll ? 'Tất cả' : label,
        keywords: Array.isArray(cat?.keywords) ? cat.keywords : [],
        icon3d: isAll ? 'graduation_books' : subjectToCoralIconName(label),
      };
    });
  }, []);

  const activeCategory = useMemo(
    () => categories.find((c) => c.key === subjectFilter) || null,
    [categories, subjectFilter],
  );

  const openPosts = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (classPosts || []).filter((p) => {
      if (p.status !== 'open') return false;
      if (subjectFilter !== 'all' && activeCategory) {
        const haySub = `${p.subject || ''} ${p.title || ''}`.toLowerCase();
        const kws = activeCategory.keywords || [];
        const matched = kws.length
          ? kws.some((kw) => haySub.includes(String(kw).toLowerCase()))
          : haySub.includes(activeCategory.label.toLowerCase());
        if (!matched) return false;
      }
      if (!q) return true;
      const hay = `${p.title || ''} ${p.subject || ''} ${p.level || ''} ${p.area || ''} ${p.districtLabel || ''}`.toLowerCase();
      return hay.includes(q);
    });
  }, [classPosts, query, subjectFilter, activeCategory]);

  const handleOpenApply = (post) => {
    setApplyPost(post);
    setProposedFee(
      String(post.fee ?? post.budget ?? post.budgetAmount ?? post.maxBudget ?? post.feePerSessionMinor ?? 200000),
    );
    setPitch('');
    setApplyError('');
  };

  const handleSubmitProposal = () => {
    if (!applyPost) return;
    setApplyError('');
    const learnerAcc = (users || []).find((u) => u.id === applyPost.learnerId);
    const tutorSchools = user?.occupationProfile?.schoolIds?.length
      ? user.occupationProfile.schoolIds
      : user?.occupationProfile?.schoolId
        ? [user.occupationProfile.schoolId]
        : [];
    const schoolConflict = detectSchoolConflict({
      tutorSchoolIds: tutorSchools,
      studentSchoolId: learnerAcc?.studentProfile?.schoolId || applyPost.studentSchoolId || null,
    });
    if (schoolConflict.conflict) {
      setApplyError('Bạn đang công tác cùng trường với học viên nên không thể ứng tuyển lớp này.');
      return;
    }
    const uidConflict = detectSameSubjectOrUidConflict({
      learnerAuthUid: applyPost.learnerId,
      tutorAuthUid: user?.id,
      learnerEkycSubjectHash: learnerAcc?.ekycSubjectHash,
      tutorEkycSubjectHash: user?.ekycSubjectHash,
    });
    if (uidConflict.conflict) {
      setApplyError('Không thể tự ứng tuyển vào lớp học của chính bạn.');
      return;
    }
    const primaryGuard = evaluatePrimaryCurriculumGuard({
      subjectName: applyPost.subject,
      grades: [applyPost.level || applyPost.grade || ''],
    });
    if (primaryGuard.blocked) {
      setApplyError('Lớp văn hóa Tiểu học (Lớp 1–5) không thuộc phạm vi nhận dạy thêm.');
      return;
    }
    const feeVal = Number(String(proposedFee).replace(/[^\d]/g, ''));
    if (!Number.isFinite(feeVal) || feeVal < 50000) {
      setApplyError('Học phí đề xuất tối thiểu 50.000 đ/buổi.');
      return;
    }

    const res = submitProposal?.({
      classPostId: applyPost.id,
      tutorId: tutorProfile?.id,
      proposedFee: feeVal,
      fee: feeVal,
      coverNote: pitch.trim() || 'Tôi có kinh nghiệm dạy sát đề thi và theo sát tiến độ học viên.',
    });
    if (res?.error) {
      setApplyError(res.error);
      return;
    }
    setApplyPost(null);
    setNotice({ tone: 'success', msg: 'Đã gửi hồ sơ ứng tuyển lớp thành công!' });
  };

  const handleReportPost = (post) => {
    const res = reportSuspiciousClass?.({
      classPostId: post.id,
      reason: 'Thông tin lớp học cần kiểm tra lại mức phí và mục tiêu học.',
    });
    setApplyPost(null);
    if (res?.error) {
      setNotice({ tone: 'warning', msg: res.error });
      return;
    }
    setNotice({ tone: 'info', msg: 'Đã ghi nhận báo cáo tin đăng để bộ phận an toàn xem xét.' });
  };

  return (
    <CoralScreen
      bottomTabs={bottomTabs}
      header={
        <CoralHeader
          title="Tìm lớp dạy"
          subtitle={`${openPosts.length} lớp đang mở`}
          showThemeToggle
          {...headerChrome}
        />
      }
    >
      {notice ? (
        <LucianInlineAlert tone={notice.tone} message={notice.msg} onDismiss={() => setNotice(null)} />
      ) : null}

      <CoralInput
        value={query}
        onChangeText={setQuery}
        placeholder="Tìm theo môn, khối lớp hoặc khu vực..."
      />

      <LucianCategoryBar items={categories} activeKey={subjectFilter} onSelect={setSubjectFilter} />

      {openPosts.length === 0 ? (
        query || subjectFilter !== 'all' ? (
          <LucianEmptySearch
            suggestions={[
              ...(subjectFilter !== 'all' && activeCategory
                ? [
                    {
                      key: 'subj',
                      currentLabel: `Môn: ${activeCategory.label}`,
                      resultCount: (classPosts || []).filter((p) => p.status === 'open').length,
                      onRemove: () => setSubjectFilter('all'),
                    },
                  ]
                : []),
            ]}
            onResetAll={() => {
              setQuery('');
              setSubjectFilter('all');
            }}
          />
        ) : (
          <CoralEmptyState
            icon3d="no_applications"
            title="Chưa có lớp mới mở"
            message="Kiểm tra lại bộ lọc môn học hoặc cập nhật hồ sơ để tăng cơ hội kết nối."
          />
        )
      ) : (
        <View style={styles.listGap}>
          {openPosts.map((post) => {
            const alreadyApplied = (proposals || []).some(
              (pr) =>
                (pr.tutorId === user?.id ||
                  pr.tutorId === tutorProfile?.id ||
                  pr.tutorProfileId === tutorProfile?.id) &&
                pr.classPostId === post.id &&
                pr.status !== 'withdrawn',
            );
            const postFee = Number(
              post.fee ?? post.budget ?? post.budgetAmount ?? post.maxBudget ?? post.feePerSessionMinor ?? 0,
            );
            const feeLabel =
              post.budgetMode === 'negotiable'
                ? 'Học phí thỏa thuận'
                : post.budgetMode === 'range' && post.minBudget && post.maxBudget
                  ? `${formatVnd(post.minBudget)}–${formatVnd(post.maxBudget)}/buổi`
                  : `${formatVnd(postFee)}/buổi`;
            const postArea = String(post.area || post.districtLabel || post.location || 'Linh hoạt').trim();
            const postFmt = post.format === 'offline' ? 'Tại nhà' : post.format === 'online' ? 'Online' : post.format || 'Tại nhà';
            const metaLine = [
              postArea,
              postFmt && !postArea.toLowerCase().includes(String(postFmt).toLowerCase()) ? postFmt : null,
              post.scheduleSummary || post.scheduleDesc || 'Trao đổi thêm',
            ]
              .filter(Boolean)
              .join(' · ');

            return (
              <CoralCard key={post.id} style={{ gap: spacing.sm }}>
                <View style={styles.rowTop}>
                  <CoralIcon3D name={subjectToCoralIconName(post.subject)} size={42} pedestal tone="sun" />
                  <View style={styles.rowCol}>
                    <Text style={[typography.bodyMedium, { color: colors.inkPrimary }]}>
                      {post.title || `${post.subject} · ${post.grade || post.level || ''}`.trim()}
                    </Text>
                    <Text style={[typography.caption, { color: colors.inkSecondary }]}>{metaLine}</Text>
                    {post.learningGoal || post.goal ? (
                      <Text numberOfLines={2} style={[typography.meta, { color: colors.inkMuted }]}>
                        {post.learningGoal || post.goal}
                      </Text>
                    ) : null}
                  </View>
                </View>

                <View style={styles.footRow}>
                  <View style={styles.badgeWrap}>
                    <CoralBadge tone="coral" label={feeLabel} />
                    {post.trialLessonRequested ? <CoralBadge tone="sky" label="Học thử 45p" /> : null}
                  </View>
                  {alreadyApplied ? (
                    <CoralBadge tone="lime" icon="check-circle" label="Đã ứng tuyển" />
                  ) : (
                    <CoralButton
                      label="Ứng tuyển lớp"
                      variant="sun"
                      onPress={() => handleOpenApply(post)}
                    />
                  )}
                </View>
              </CoralCard>
            );
          })}
        </View>
      )}

      <LucianBottomSheet
        visible={Boolean(applyPost)}
        onClose={() => setApplyPost(null)}
        title="Gửi đề xuất nhận lớp"
        subtitle={applyPost?.title || applyPost?.subject}
        footer={
          <View style={{ gap: spacing.xs }}>
            <CoralButton label="Gửi hồ sơ ứng tuyển" onPress={handleSubmitProposal} />
            {applyPost ? (
              <CoralButton
                label="Báo cáo tin đăng bất thường"
                variant="ghost"
                onPress={() => handleReportPost(applyPost)}
              />
            ) : null}
          </View>
        }
      >
        {applyError ? (
          <LucianInlineAlert tone="danger" message={applyError} onDismiss={() => setApplyError('')} />
        ) : null}
        <CoralInput
          label="Mức học phí đề xuất / buổi (VNĐ)"
          value={proposedFee}
          onChangeText={setProposedFee}
          keyboardType="numeric"
          required
        />
        <CoralInput
          label="Lời nhắn giới thiệu"
          value={pitch}
          onChangeText={setPitch}
          placeholder="Kinh nghiệm giảng dạy, giáo trình dự kiến..."
          multiline
        />
      </LucianBottomSheet>
    </CoralScreen>
  );
}

const styles = StyleSheet.create({
  listGap: {
    gap: spacing.sm,
  },
  rowTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  rowCol: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  footRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  badgeWrap: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
  },
});
