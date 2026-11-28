import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ShieldCheck } from 'lucide-react';
import useDemoDomain from '../domain/DemoDomainContext.jsx';
import { isApiMode } from '../../api/mode.js';
import { fetchTutorEvaluation } from '../../api/tutorEvaluation.js';
import { selectTutorTier } from '../domain/commerce.js';
import TNMIcon from '../../design-system/TNMIcon.jsx';
import { ScrollReveal } from '../../design-system/motion/MotionSystem.jsx';

const RANK_LABELS = {
  standard: 'Chưa có danh hiệu nâng cao',
  elite: 'Gia sư ưu tú',
  inspiring: 'Gia sư truyền lửa',
  tutor_of_the_year: 'Gia sư của năm',
};

const RANK_ICON = {
  elite: 'rank_elite',
  inspiring: 'rank_inspiring',
  tutor_of_the_year: 'rank_tutor_of_the_year',
};

const PERIOD_STATUS_LABELS = {
  qualified: 'Đạt chuẩn kỳ 4 tuần',
  pending: 'Đang chờ tổng kết',
  failed: 'Chưa đạt kỳ 4 tuần',
};

const PERIOD_REASON_LABELS = {
  first_taught_course_required: 'Cần có khóa học đầu tiên hoàn tất để neo chu kỳ 4 tuần.',
  class_evaluation_facts_changed: 'Dữ liệu đánh giá lớp đã thay đổi, cần đối soát lại.',
  earlier_period_pending: 'Kỳ 4 tuần trước đó chưa tổng kết xong.',
  full_contract_maturity_and_final_evaluations_required: 'Chờ đủ 4 tuần hợp đồng và toàn bộ đánh giá cuối lớp.',
};

const EVENT_LABELS = {
  promoted: 'Thăng hạng',
  demoted: 'Hạ hạng',
  requalified: 'Đạt lại chuẩn',
  qualified_period: 'Đạt kỳ 4 tuần',
  streak_reset: 'Đặt lại chuỗi',
  failed_period: 'Không đạt kỳ',
};

const statBoxStyle = {
  background: 'var(--surface-container-low, #fff5f2)',
  borderRadius: '14px',
  padding: '0.85rem 1rem',
  border: '1px solid var(--surface-container, #ffebe5)',
};

// No tier-based pricing. Every tutor uses the same standard platform fee.
export default function TutorTierSummary({ requestId: propRequestId } = {}) {
  const state = useDemoDomain();
  const apiMode = isApiMode();
  const profile = state.profiles?.find((item) => item.id === state.tutorId);
  const stats = selectTutorTier(state, state.tutorId) || {
    feePercent: 10,
    completedCount: 0,
    rating: null,
    punctuality: null,
  };

  const requestChoices = useMemo(() => {
    if (!apiMode) return [];
    const seen = new Map();
    for (const lesson of state.lessons || []) {
      const id = lesson.requestId || lesson.request_id;
      if (id && !seen.has(id)) {
        seen.set(id, `${lesson.subject || 'Lớp học'}${lesson.learner ? ` · ${lesson.learner}` : ''}`);
      }
    }
    return [...seen.entries()].map(([id, label]) => ({ id, label }));
  }, [apiMode, state.lessons]);

  const [selectedRequestId, setSelectedRequestId] = useState(propRequestId || '');
  const activeRequestId = propRequestId || selectedRequestId || requestChoices[0]?.id || '';
  const [evaluation, setEvaluation] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!apiMode || !activeRequestId) {
      setEvaluation(null);
      setError('');
      return undefined;
    }
    let active = true;
    setLoading(true);
    fetchTutorEvaluation(activeRequestId).then((res) => {
      if (!active) return;
      setLoading(false);
      if (!res.ok) {
        setEvaluation(null);
        setError(res.error || 'Chưa tải được dữ liệu đánh giá lớp & xếp hạng.');
        return;
      }
      setEvaluation(res.data);
      setError('');
    });
    return () => { active = false; };
  }, [apiMode, activeRequestId]);

  const isVerified = Boolean(profile?.verified || profile?.identityVerificationStatus === 'verified');

  if (apiMode) {
    const projection = evaluation?.rankProjection;
    const reward = projection?.annualReward;
    const displayRank = projection?.projectedRankCode || projection?.rankCode || 'standard';
    const rankIcon = RANK_ICON[displayRank] || 'trophy_reward';

    return (
      <ScrollReveal
        as="section"
        className="flow-summary tutor-tier tutor-tier-card"
        aria-label="Danh hiệu gia sư"
      >
        <div className="tutor-tier__head">
          <div className="tutor-tier__title-row">
            <TNMIcon name={rankIcon} size={38} confirmed={displayRank !== 'standard'} animated />
            <h2>Danh hiệu &amp; Chu kỳ 4 tuần</h2>
          </div>
          {isVerified && (
            <span className="coral-badge-3d coral-badge-3d--verified">
              <TNMIcon name="id_verified" size={28} confirmed={true} animated />
              <span>Đã xác thực</span>
            </span>
          )}
        </div>

        <p className="tutor-tier__intro">
          Trạng thái danh tính: <strong>{profile?.identityVerificationStatus || 'Chưa tải'}</strong> · Phí nền tảng áp dụng chung cho mọi gia sư (không phân hạng biểu phí).
        </p>

        {requestChoices.length > 1 && (
          <label style={{ display: 'grid', gap: '0.35rem', marginBottom: '0.85rem', fontSize: '0.82rem', fontWeight: 600 }}>
            Lớp đối chiếu đánh giá & chu kỳ 4 tuần
            <select
              className="tutor-stitch-input"
              value={activeRequestId}
              onChange={(e) => setSelectedRequestId(e.target.value)}
            >
              {requestChoices.map((choice) => (
                <option key={choice.id} value={choice.id}>{choice.label}</option>
              ))}
            </select>
          </label>
        )}

        {loading && (
          <p role="status" style={{ margin: '0.5rem 0', fontSize: '0.85rem', color: 'var(--on-surface-variant)' }}>
            Đang tải dữ liệu đánh giá & dự báo chu kỳ 4 tuần…
          </p>
        )}

        {error && (
          <p role="alert" style={{ margin: '0.5rem 0', fontSize: '0.85rem', color: 'var(--error)', fontWeight: 600 }}>
            {error}
          </p>
        )}

        {!activeRequestId && !loading && (
          <div style={statBoxStyle}>
            <p style={{ margin: 0, fontSize: '0.84rem', color: 'var(--on-surface-variant)' }}>
              Chưa có lớp học nào để tính đánh giá & dự báo xếp hạng theo chu kỳ 4 tuần. Danh hiệu được xét tự động khi các khóa 4 tuần hoàn tất.
            </p>
          </div>
        )}

        {evaluation && projection && (
          <div style={{ display: 'grid', gap: '0.9rem' }}>
            {evaluation.newClassAllowed === false && (
              <div className="tutor-restriction-banner" role="status">
                <strong>Hạn chế nhận lớp mới:</strong>
                <span>Tài khoản đang bị hạn chế nhận nghĩa vụ dạy mới do kết quả vắng mặt đã được xác minh.</span>
              </div>
            )}

            {projection.reconciliationRequired && (
              <p role="status" style={{ margin: 0, padding: '0.65rem 0.85rem', borderRadius: '10px', background: 'var(--status-warning-bg, #fffbeb)', color: 'var(--status-warning, #d97706)', fontSize: '0.82rem', fontWeight: 600 }}>
                Dữ liệu đánh giá đã thay đổi. Cần đối soát lịch sử trước khi cập nhật danh hiệu.
              </p>
            )}

            <dl className="tutor-tier__stats">
              <div className="tutor-tier__stat">
                <dt className="tutor-tier__label">Xếp hạng đã lưu</dt>
                <dd className="tutor-tier__value tutor-tier__value--compact">
                  {RANK_LABELS[projection.rankCode] || projection.rankCode}
                </dd>
                <small className="tutor-tier__sub">{projection.qualifyingWeeks} tuần chuỗi</small>
              </div>
              <div className="tutor-tier__stat">
                <dt className="tutor-tier__label">Dự báo hiện tại</dt>
                <dd className="tutor-tier__value tutor-tier__value--compact is-accent">
                  {projection.projectedRankCode ? (RANK_LABELS[projection.projectedRankCode] || projection.projectedRankCode) : 'Chờ đối soát'}
                </dd>
                <small className="tutor-tier__sub">
                  {projection.projectedQualifyingWeeks != null ? `${projection.projectedQualifyingWeeks} tuần chuỗi · Tổng ${projection.totalQualifiedWeeks ?? 0} tuần đạt` : 'Chưa thể dự báo'}
                </small>
              </div>
              <div className="tutor-tier__stat tutor-tier__stat--full">
                <dt className="tutor-tier__label">Đánh giá lớp hiện tại</dt>
                <dd className={`tutor-tier__value ${evaluation.averageRating == null ? 'tutor-tier__value--fallback' : 'tutor-tier__value--compact'}`}>
                  {evaluation.averageRating == null ? 'Chưa có điểm duyệt' : `${Number(evaluation.averageRating).toLocaleString('vi-VN')} / 10`}
                </dd>
                <small className="tutor-tier__sub">
                  Vắng xác minh: {evaluation.verifiedNoShowLessons ?? 0} · Tài liệu: {evaluation.materialsPoints ?? 0}/{evaluation.materialsMaxPoints ?? 0}
                </small>
              </div>
            </dl>

            {Array.isArray(projection.periods) && projection.periods.length > 0 && (
              <div>
                <h3 style={{ margin: '0 0 0.45rem', fontSize: '0.88rem', fontWeight: 700, color: 'var(--on-surface)' }}>
                  Các chu kỳ 4 tuần ({projection.policyTimezone || 'UTC'})
                </h3>
                <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: '0.45rem' }}>
                  {projection.periods.map((period) => (
                    <li key={period.index} style={{ ...statBoxStyle, padding: '0.6rem 0.85rem', fontSize: '0.8rem', display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.4rem' }}>
                      <span>
                        <strong>Kỳ #{period.index + 1}</strong> · {new Date(period.startsAt).toLocaleDateString('vi-VN')} – {new Date(period.endsAt).toLocaleDateString('vi-VN')}
                        {period.reason && (
                          <small style={{ display: 'block', color: 'var(--on-surface-variant)' }}>
                            {PERIOD_REASON_LABELS[period.reason] || period.reason}
                          </small>
                        )}
                      </span>
                      <span className={`tutor-stitch-badge ${period.status === 'qualified' ? 'tutor-stitch-badge--success' : period.status === 'failed' ? 'tutor-stitch-badge--danger' : 'tutor-stitch-badge--neutral'}`}>
                        {PERIOD_STATUS_LABELS[period.status] || period.status}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {reward && (
              <div style={{ ...statBoxStyle, fontSize: '0.8rem' }}>
                <strong>Thưởng chu kỳ {reward.teachingWeeksRequired} tuần ({(reward.rateBps || 2000) / 100}% thu nhập đủ điều kiện): </strong>
                <span>
                  {reward.qualifiedTeachingWeeks ?? 0}/{reward.teachingWeeksRequired} tuần đạt chuẩn ·{' '}
                  {reward.status === 'blocked' ? 'Chưa đủ điều kiện chi thưởng; chưa tạo giao dịch thưởng.' : reward.status}
                </span>
              </div>
            )}

            {Array.isArray(projection.history) && projection.history.length > 0 && (
              <div style={{ fontSize: '0.78rem', color: 'var(--on-surface-variant)' }}>
                <strong>Lịch sử mốc gần nhất: </strong>
                {projection.history.slice(-3).map((evt) => (
                  <span key={evt.id} style={{ marginRight: '0.65rem' }}>
                    {EVENT_LABELS[evt.eventType] || evt.eventType} ({RANK_LABELS[evt.rankCode] || evt.rankCode})
                  </span>
                ))}
              </div>
            )}
            <div style={{ paddingTop: '0.35rem' }}>
              <Link to="/tutor/rewards" style={{ fontWeight: 700, fontSize: '0.85rem', color: 'var(--brand-primary, #d83d2e)', textDecoration: 'none' }}>
                Mở trang Xét thưởng Gia sư của năm →
              </Link>
            </div>
          </div>
        )}
      </ScrollReveal>
    );
  }

  return (
    <ScrollReveal
      as="section"
      className="flow-summary tutor-tier tutor-tier-card"
      aria-label="Danh hiệu gia sư"
    >
      <div className="tutor-tier__head">
        <div className="tutor-tier__title-row">
          <TNMIcon name="progress_growth" size={38} animated />
          <h2>Thống kê giảng dạy</h2>
        </div>
        {isVerified && (
          <span className="coral-badge-3d coral-badge-3d--verified">
            <TNMIcon name="id_verified" size={28} confirmed={true} animated />
            <span>Đã xác thực CCCD</span>
          </span>
        )}
      </div>
      <p className="tutor-tier__intro">
        Phí nền tảng tiêu chuẩn: <strong className="tutor-tier__fee-value">{stats.feePercent}%</strong> (áp dụng chung, không phân hạng ưu đãi).
      </p>
      <dl className="tutor-tier__stats">
        <div className="tutor-tier__stat">
          <dt className="tutor-tier__label">Buổi đã hoàn tất</dt>
          <dd className="tutor-tier__value">{stats.completedCount}</dd>
        </div>
        <div className="tutor-tier__stat">
          <dt className="tutor-tier__label">Điểm đánh giá</dt>
          <dd className={`tutor-tier__value${Number.isFinite(stats.rating) ? '' : ' tutor-tier__value--fallback'}`}>
            {Number.isFinite(stats.rating) ? `${stats.rating}/5` : 'Chưa đủ dữ liệu xác nhận'}
          </dd>
        </div>
        <div className="tutor-tier__stat tutor-tier__stat--full">
          <dt className="tutor-tier__label">Tỷ lệ đúng giờ</dt>
          <dd className={`tutor-tier__value${Number.isFinite(stats.punctuality) ? '' : ' tutor-tier__value--fallback'}`}>
            {Number.isFinite(stats.punctuality) ? `${stats.punctuality}%` : 'Chưa đủ dữ liệu xác nhận'}
          </dd>
        </div>
      </dl>
      <p className="tutor-tier__footnote">
        <ShieldCheck size={18} color="var(--status-success, #059669)" />
        <span>
          {profile?.verified
            ? 'Trạng thái giấy tờ đã xác minh trong bản DEMO; không đại diện kết quả KYC thật.'
            : 'Tài khoản được sử dụng sau đăng ký. Xác minh CCCD/giấy tờ là quy trình riêng.'}
        </span>
      </p>
      <div style={{ paddingTop: '0.5rem' }}>
        <Link to="/tutor/rewards" style={{ fontWeight: 700, fontSize: '0.86rem', color: 'var(--brand-primary, #d83d2e)', textDecoration: 'none' }}>
          Mở trang Xét thưởng Gia sư của năm →
        </Link>
      </div>
    </ScrollReveal>
  );
}
