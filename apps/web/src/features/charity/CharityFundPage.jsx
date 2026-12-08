import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  BookOpen,
  Gift,
  HeartHandshake,
  Trophy,
} from 'lucide-react';
import { isApiMode } from '../../api/mode.js';
import { apiClient } from '../../api/client.js';
import { AuthLink } from '../auth/AuthNavigation.jsx';
import useDemoAuth from '../auth/DemoAuthContext.jsx';
import useDemoDomain from '../domain/DemoDomainContext.jsx';
import { PublicFooter, PublicHeader } from '../public/PublicChrome.jsx';
import LearnerHeader from '../learner/LearnerHeader.jsx';
import { TutorShell } from '../tutor/TutorPages.jsx';
import {
  CHARITY_FUND_NAME,
  summarizeCharityFundPool,
} from '../tutor/tutorRewardsModel.js';
import {
  REWARDS_V2_ARTICLES,
} from '../../data/legalPolicyDocuments.js';
import GiantToyGiftBox from './GiantToyGiftBox.jsx';
import './charity-fund.css';

const moneyFmt = (value) =>
  `${new Intl.NumberFormat('vi-VN').format(Math.round(Number(value) || 0))} đ`;

function formatLedgerBalance(data) {
  if (data?.currency !== 'VND' || typeof data.balanceExact !== 'string') return null;
  const amount = /^(-?)(\d+)(?:\.(\d{1,2}))?$/.exec(data.balanceExact);
  if (!amount) return null;
  const [, sign, whole, fraction = ''] = amount;
  const integer = BigInt(whole);
  const decimal = Number(fraction) ? `,${fraction.padEnd(2, '0')}` : '';
  const prefix = integer || decimal ? sign : '';
  return `${prefix}${new Intl.NumberFormat('vi-VN').format(integer)}${decimal} đ`;
}

function LedgerBalance() {
  const [result, setResult] = useState(null);
  useEffect(() => {
    const controller = new AbortController();
    apiClient('/api/charity-fund/balance', { signal: controller.signal }).then(response => {
      if (!controller.signal.aborted) setResult(response);
    });
    return () => controller.abort();
  }, []);

  const balance = result?.ok ? formatLedgerBalance(result.data) : null;
  return <div className="chf-total-crown">
    <span className="chf-total-kicker">SỐ DƯ QUỸ TRẺ EM ĐÃ GHI SỔ</span>
    {!result && <p role="status">Đang tải số dư quỹ…</p>}
    {result && balance === null && <p role="status">Không tải được số dư quỹ.
      {result.requestId && <> Mã yêu cầu {result.requestId}.</>}
    </p>}
    {balance !== null && <strong className="chf-total-amount" data-testid="charity-total-allocated">{balance}</strong>}
  </div>;
}

function CharityFundContent({ role = 'guest' }) {
  const domain = useDemoDomain();
  const { user, authenticated } = useDemoAuth();
  const apiMode = isApiMode();
  const canReadBalance = authenticated && user?.context && !user.appealOnly
    && !['onboarding', 'limited'].includes(user.accessScope) && user.role !== 'super_admin';
  const charitySummary = useMemo(() => apiMode ? { fundName: CHARITY_FUND_NAME }
    : summarizeCharityFundPool(domain?.charityFundPool), [apiMode, domain?.charityFundPool]);

  const officialArticles = useMemo(
    () => REWARDS_V2_ARTICLES.filter((a) => a.number === 'Điều 8' || a.number === 'Điều 9'),
    [],
  );

  const transferredMinor = charitySummary.totalTransferredMinor ?? 0;
  const pendingMinor = charitySummary.pendingTransferMinor ?? 0;

  return (
    <div className="chf-page" data-testid="charity-fund-page">
      {/* Header separated cleanly from Tutor Rewards */}
      <header className="chf-header">
        <div className="chf-header__main">
          <span className="chf-eyebrow">
            <Gift size={14} aria-hidden="true" />
            <span>QUỸ QUYÊN GÓP DO HỆ THỐNG TỰ CHI TRẢ</span>
          </span>
          <h1>{charitySummary.fundName || CHARITY_FUND_NAME}</h1>
          <p className="chf-subtitle">
            Không gian dành riêng cho Quỹ Quyên Góp Trẻ Em Nghèo Học Tập. Toàn bộ nguồn tiền do hệ thống TutorNearMe tự trích từ doanh thu nền tảng — người dùng không cần và không nạp tiền vào quỹ.
          </p>
        </div>

        <div className="chf-header__actions">
          <Link to="/policies?tab=rewards" className="chf-btn chf-btn--secondary">
            <BookOpen size={16} aria-hidden="true" />
            <span>Thể lệ chương trình</span>
          </Link>
          {role === 'tutor' && (
            <Link to="/tutor/rewards" className="chf-btn chf-btn--primary">
              <Trophy size={16} aria-hidden="true" />
              <span>Sang trang Xét thưởng</span>
            </Link>
          )}
        </div>
      </header>

      {/* CENTERPIECE: System Cumulative Contribution directly above Giant Toy-Filled Gift Box */}
      <section
        className="chf-gift-stage"
        aria-label="Hộp quà quyên góp"
        data-testid="charity-gift-hero"
      >
        {apiMode && canReadBalance && <LedgerBalance key={user.context} />}
        {!authenticated && (
          <div className="chf-total-crown">
            <AuthLink to="/charity" className="chf-btn chf-btn--primary">
              Đăng nhập để xem số dư quỹ
            </AuthLink>
          </div>
        )}
        {!apiMode && authenticated && role !== 'guest' && <div className="chf-total-crown">
          <span className="chf-total-kicker">TỔNG SỐ TIỀN HỆ THỐNG ĐÃ ĐÓNG GÓP VÀO QUỸ TRẺ EM</span>
          <strong className="chf-total-amount" data-testid="charity-total-allocated">
            {moneyFmt(charitySummary.totalAllocatedMinor)}
          </strong>
          <p className="chf-total-meta">
            <span>
              100% do hệ thống TutorNearMe tự trích từ doanh thu nền tảng — Không nhận nạp tiền từ người dùng
            </span>
          </p>

          <div
            className="chf-principle-grid"
            style={{ width: '100%', textAlign: 'left', marginTop: 6 }}
            data-testid="charity-accounting-breakdown"
          >
            <div className="chf-principle-card">
              <h3>Đã phân bổ vào quỹ</h3>
              <p><strong>{moneyFmt(charitySummary.totalAllocatedMinor)}</strong></p>
            </div>
            <div className="chf-principle-card">
              <h3>Đã chuyển cho đơn vị tiếp nhận</h3>
              <p>
                {transferredMinor > 0 ? (
                  <>
                    <strong>{moneyFmt(transferredMinor)}</strong>
                    {pendingMinor > 0 ? ` (${moneyFmt(pendingMinor)} chờ đợt giải ngân định kỳ)` : ''}
                  </>
                ) : (
                  <strong>0 đ (chờ đợt giải ngân định kỳ)</strong>
                )}
              </p>
            </div>
          </div>
        </div>}

        <GiantToyGiftBox fundName={charitySummary.fundName} />
      </section>

      {/* GRATITUDE MESSAGE HONORING LEARNERS & COMMUNITY */}
      <section
        className="chf-gratitude-card"
        aria-labelledby="chf-gratitude-heading"
        data-testid="charity-gratitude-message"
      >
        <span className="chf-gratitude-card__icon" aria-hidden="true">
          <HeartHandshake size={22} />
        </span>
        <div className="chf-gratitude-card__body">
          <span className="chf-section-kicker">TRI ÂN SỰ ĐỒNG HÀNH CỦA NGƯỜI HỌC</span>
          <h2 id="chf-gratitude-heading">Lời cảm ơn sự gắn bó của bạn cùng TutorNearMe</h2>
          <p>
            TutorNearMe trân trọng cảm ơn công lao gắn bó, niềm tin và sự đồng hành bền bỉ của quý Học viên, Phụ huynh cùng đội ngũ Gia sư trên từng chặng đường học tập. Chính sự tin tưởng và gắn bó của người học với hệ thống đã tạo nên nguồn lực để TutorNearMe tự trích doanh thu nền tảng xây dựng quỹ từ thiện dành cho trẻ em nghèo hiếu học.
          </p>
          <p>
            Mọi khoản đóng góp đều được hệ thống toàn bộ tự chi trả, không có tính năng nạp tiền từ người dùng, không thu thêm phụ phí từ Học viên và không khấu trừ vào tiền thưởng của Gia sư.
          </p>
        </div>
      </section>

      {/* REGULATIONS & POLICY ONLY DIRECTLY BELOW */}
      <section
        className="chf-policy-section"
        aria-labelledby="chf-policy-heading"
        data-testid="charity-policy-section"
      >
        <div className="chf-section-head">
          <div>
            <span className="chf-section-kicker">ĐIỀU LỆ &amp; CHÍNH SÁCH QUỸ</span>
            <h2 id="chf-policy-heading">Điều lệ Chương trình Quyên góp Trẻ Em Nghèo Học Tập</h2>
            <p>
              Toàn bộ điều lệ hình thành quỹ, nguyên tắc hệ thống tự chi trả và cam kết sử dụng nguồn quỹ minh bạch vì trẻ em khó khăn.
            </p>
          </div>
          <Link to="/policies?tab=rewards" className="chf-inline-link">
            Xem đầy đủ thể lệ
          </Link>
        </div>

        {/* Official Articles 8 & 9 from legalPolicyDocuments SSOT */}
        <div className="chf-articles-grid">
          {officialArticles.map((article) => (
            <article key={article.number} className="chf-article-card">
              <span className="chf-pill-code">{article.number}</span>
              <h3>{article.title}</h3>
              <p>{article.body}</p>
            </article>
          ))}
        </div>
      </section>
    </div>
  );
}

export default function CharityFundPage({ shellMode = 'auto' }) {
  const { user } = useDemoAuth();
  const publicOnly = user?.appealOnly || ['onboarding', 'limited'].includes(user?.accessScope);
  const roleShell = ['learner', 'tutor'].includes(user?.role) ? user.role : 'public';
  const effectiveShell = publicOnly ? 'public' : (shellMode === 'auto' ? roleShell : shellMode);

  if (effectiveShell === 'learner') {
    return (
      <div className="public-page public-page--learner learner-search-page learner-stitch density-comfortable">
        <LearnerHeader stitch />
        <main id="main-content" className="learner-container learner-dashboard-main">
          <CharityFundContent role="learner" />
        </main>
      </div>
    );
  }

  if (effectiveShell === 'tutor') {
    return (
      <TutorShell title="Quỹ từ thiện">
        <CharityFundContent role="tutor" />
      </TutorShell>
    );
  }

  return (
    <div className="public-page public-page--home nl-v4">
      <PublicHeader kind="home" />
      <main id="main-content" className="chf-public-main">
        <CharityFundContent role={publicOnly ? 'guest' : user?.role || 'guest'} />
      </main>
      <PublicFooter />
    </div>
  );
}
