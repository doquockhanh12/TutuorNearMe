import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  BookOpen,
  ExternalLink,
  FileCheck2,
  HeartHandshake,
  Scale,
  ScrollText,
  ShieldCheck,
} from 'lucide-react';
import { PublicFooter, PublicHeader } from './PublicChrome.jsx';
import {
  DATA_COLLECTION_NOTICE,
  OFFICIAL_LEGAL_DOCUMENTS,
  PLATFORM_POLICY_SECTIONS,
  REWARDS_V2_ARTICLES,
  TERMS_OF_SERVICE_ARTICLES,
  buildLearnerCommitmentDocument,
  buildTutorCommitmentDocument,
} from '../../data/legalPolicyDocuments.js';
import '../../components/legal-compliance.css';
import './public.css';

const TABS = [
  { id: 'terms', label: 'Điều khoản sử dụng', icon: ScrollText },
  { id: 'policies', label: 'Chính sách vận hành', icon: ShieldCheck },
  { id: 'commitments', label: 'Bản cam kết', icon: FileCheck2 },
  { id: 'rewards', label: 'Khen thưởng & Quỹ Trẻ Em', icon: HeartHandshake },
  { id: 'laws', label: 'Văn bản pháp luật', icon: Scale },
];

const TUTOR_COMMITMENT_DEMOS = {
  student: {
    label: 'Mẫu 1 · Sinh viên',
    legalFullName: 'Nguyễn Minh Quân',
    verifiedDob: '14/05/2003 (đủ 18 tuổi)',
    accountId: 'ACC-TUTOR-SV01',
    occupationDisplay: 'Sinh viên',
    workplaceDisplay: 'Trường Đại học Sư phạm TP. Hồ Chí Minh',
    specialtyDisplay: 'Sư phạm Toán học',
  },
  university_lecturer: {
    label: 'Mẫu 2 · Giảng viên đại học',
    legalFullName: 'TS. Trần Gia Bảo',
    verifiedDob: '22/09/1991 (đủ 18 tuổi)',
    accountId: 'ACC-TUTOR-GV02',
    occupationDisplay: 'Giảng viên đại học',
    workplaceDisplay: 'Trường Đại học Khoa học Tự nhiên – ĐHQG TP.HCM',
    specialtyDisplay: 'Giải tích & Toán ứng dụng',
  },
  active_school_teacher: {
    label: 'Mẫu 3 · Giáo viên đang công tác',
    legalFullName: 'Lê Thị Thu Hà',
    verifiedDob: '08/11/1989 (đủ 18 tuổi)',
    accountId: 'ACC-TUTOR-PT03',
    occupationDisplay: 'Giáo viên còn đang công tác',
    workplaceDisplay: 'Trường THCS Lê Quý Đôn (Công lập)',
    specialtyDisplay: 'Toán THCS (Lớp 6–9)',
  },
  other: {
    label: 'Mẫu 4 · Nghề nghiệp khác',
    legalFullName: 'Phạm Hoàng Nam',
    verifiedDob: '19/03/1995 (đủ 18 tuổi)',
    accountId: 'ACC-TUTOR-KH04',
    occupationDisplay: 'Kỹ sư phần mềm & Gia sư luyện thi IELTS',
    workplaceDisplay: 'Công ty TNHH Giải pháp Công nghệ Minh Việt',
    specialtyDisplay: 'IELTS Academic & Lập trình Python',
  },
};

export default function LegalPoliciesPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const initialTab = searchParams.get('tab');
  const [activeTab, setActiveTab] = useState(
    TABS.some((t) => t.id === initialTab) ? initialTab : 'terms',
  );
  const [commitmentRole, setCommitmentRole] = useState('tutor');
  const [tutorBranchPreview, setTutorBranchPreview] = useState('student');

  useEffect(() => {
    const paramTab = searchParams.get('tab');
    if (paramTab && TABS.some((t) => t.id === paramTab)) {
      setActiveTab(paramTab);
    }
  }, [searchParams]);

  const selectTab = (tabId) => {
    setActiveTab(tabId);
    setSearchParams({ tab: tabId }, { replace: true });
  };

  const tutorCommitmentPreview = useMemo(
    () =>
      buildTutorCommitmentDocument({
        ...TUTOR_COMMITMENT_DEMOS[tutorBranchPreview],
        timestampLabel: 'Ghi nhận tự động khi xác nhận',
      }),
    [tutorBranchPreview],
  );

  const learnerCommitmentPreview = useMemo(
    () =>
      buildLearnerCommitmentDocument({
        legalFullName: 'Nguyễn Thị Lan Anh',
        accountId: 'ACC-LEARNER-01',
        timestampLabel: 'Ghi nhận tự động khi xác nhận',
      }),
    [],
  );

  return (
    <div className="public-page public-page--home nl-v4">
      <PublicHeader kind="home" />
      <main className="lpp-page" id="main-content">
        <header className="lpp-hero">
          <span className="lpp-hero__kicker">
            <BookOpen size={14} aria-hidden="true" />
            <span>Trung tâm Pháp lý &amp; Điều khoản TutorNearMe</span>
          </span>
          <h1>Điều khoản sử dụng, Chính sách &amp; Bản cam kết</h1>
          <p>
            Toàn bộ quy định dành cho Người học, Phụ huynh và Gia sư được công bố đầy đủ, minh bạch — bao gồm chính sách bảo vệ dữ liệu trẻ em, quy tắc lớp học, thể lệ khen thưởng gia sư và Quỹ Quyên Góp Trẻ Em Nghèo Học Tập.
          </p>
        </header>

        <nav className="lpp-tabs" aria-label="Danh mục tài liệu pháp lý và chính sách" role="tablist">
          {TABS.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                className={`lpp-tab ${active ? 'is-active' : ''}`}
                onClick={() => selectTab(tab.id)}
                data-policy-tab={tab.id}
              >
                <Icon size={16} aria-hidden="true" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </nav>

        {activeTab === 'terms' && (
          <section aria-label="Điều khoản sử dụng 10 điều" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <div className="lgc-banner is-info">
              <div className="lgc-banner__head">
                <ShieldCheck size={18} className="lgc-banner__icon" aria-hidden="true" />
                <div className="lgc-banner__title-wrap">
                  <span className="lgc-banner__code">{DATA_COLLECTION_NOTICE.lawRef}</span>
                  <p className="lgc-banner__message">{DATA_COLLECTION_NOTICE.title}</p>
                  <ul style={{ margin: '6px 0 0', paddingLeft: 18, fontSize: 13.5, lineHeight: 1.6 }}>
                    {DATA_COLLECTION_NOTICE.points.map((pt) => (
                      <li key={pt}>{pt}</li>
                    ))}
                  </ul>
                </div>
              </div>
            </div>

            <div className="lpp-section-grid">
              {TERMS_OF_SERVICE_ARTICLES.map((article) => (
                <article key={article.number} className="lpp-card">
                  <div className="lpp-card__head">
                    <span className="lpp-card__badge">{article.number}</span>
                  </div>
                  <h2>{article.title}</h2>
                  <p>{article.body}</p>
                </article>
              ))}
            </div>
          </section>
        )}

        {activeTab === 'policies' && (
          <section aria-label="Chính sách vận hành phần B đến G" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            {PLATFORM_POLICY_SECTIONS.map((sec) => (
              <article key={sec.code} className="lpp-policy-block">
                <div className="lpp-policy-block__head">
                  <span className="lpp-policy-code">{sec.code}</span>
                  <h2 style={{ margin: 0, fontSize: 18 }}>{sec.title}</h2>
                </div>
                <div className="lpp-policy-items">
                  {sec.items.map((item) => (
                    <div key={item.heading} className="lpp-policy-item">
                      <h4>{item.heading}</h4>
                      <p>{item.body}</p>
                    </div>
                  ))}
                </div>
              </article>
            ))}
          </section>
        )}

        {activeTab === 'commitments' && (
          <section aria-label="Bản cam kết theo vai trò" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <div className="lpp-commit-switcher">
              <button
                type="button"
                className={`lpp-tab ${commitmentRole === 'tutor' ? 'is-active' : ''}`}
                onClick={() => setCommitmentRole('tutor')}
                data-commitment-role="tutor"
              >
                Bản cam kết Gia sư
              </button>
              <button
                type="button"
                className={`lpp-tab ${commitmentRole === 'learner' ? 'is-active' : ''}`}
                onClick={() => setCommitmentRole('learner')}
                data-commitment-role="learner"
              >
                Bản cam kết Người học / Phụ huynh
              </button>
            </div>

            {commitmentRole === 'tutor' ? (
              <>
                <div className="lpp-commit-switcher">
                  {Object.entries(TUTOR_COMMITMENT_DEMOS).map(([key, item]) => (
                    <button
                      key={key}
                      type="button"
                      className={`lgc-btn ${tutorBranchPreview === key ? 'lgc-btn--primary' : 'lgc-btn--secondary'}`}
                      onClick={() => setTutorBranchPreview(key)}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>

                <div className="lgc-commit-paper">
                  <div className="lgc-commit-paper__header">
                    <strong>{tutorCommitmentPreview.headerLine1}</strong>
                    <span>{tutorCommitmentPreview.headerLine2}</span>
                    <h3>{tutorCommitmentPreview.title}</h3>
                    <span>{tutorCommitmentPreview.recipient}</span>
                  </div>

                  <dl className="lgc-commit-paper__fields">
                    {tutorCommitmentPreview.fields.map((f) => (
                      <div key={f.label}>
                        <dt>{f.label}</dt>
                        <dd>{f.value}</dd>
                      </div>
                    ))}
                  </dl>

                  <p style={{ margin: 0, fontWeight: 700 }}>{tutorCommitmentPreview.intro}</p>
                  <ul className="lgc-commit-paper__clauses">
                    {tutorCommitmentPreview.clauses.map((c) => (
                      <li key={c}>{c}</li>
                    ))}
                  </ul>
                  <p className="lgc-commit-paper__signer">{tutorCommitmentPreview.signerLine}</p>

                  <div className="lgc-banner is-warn">
                    <p className="lgc-banner__detail">
                      <strong>Tuyên bố bắt buộc:</strong> {tutorCommitmentPreview.disclaimer}
                    </p>
                  </div>
                </div>
              </>
            ) : (
              <div className="lgc-commit-paper">
                <div className="lgc-commit-paper__header">
                  <h3>{learnerCommitmentPreview.title}</h3>
                </div>
                <dl className="lgc-commit-paper__fields">
                  {learnerCommitmentPreview.fields.map((f) => (
                    <div key={f.label}>
                      <dt>{f.label}</dt>
                      <dd>{f.value}</dd>
                    </div>
                  ))}
                </dl>
                <p style={{ margin: 0, fontSize: 14.5, lineHeight: 1.7 }}>{learnerCommitmentPreview.body}</p>
                <div className="lgc-banner is-info">
                  <p className="lgc-banner__detail">{learnerCommitmentPreview.disclaimer}</p>
                </div>
              </div>
            )}
          </section>
        )}

        {activeTab === 'rewards' && (
          <section aria-label="Thể lệ Khen thưởng Gia sư và Quỹ Quyên Góp Trẻ Em Nghèo Học Tập" style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
            <div className="lpp-rewards-summary">
              <div className="lpp-kpi">
                <span>Cơ sở tính thưởng (F)</span>
                <strong>Phí nền tảng thực thu</strong>
                <small>Tổng phí nền tảng đã quyết toán của đủ 12 kỳ (48 tuần) đạt chuẩn.</small>
              </div>
              <div className="lpp-kpi">
                <span>Xác suất 2 tầng độc lập</span>
                <strong>95% / 5%</strong>
                <small>95%: R từ 30,00% – 49,99% · 5%: R từ 50,00% – 80,00% (xác định ngẫu nhiên minh bạch 1 lần).</small>
              </div>
              <div className="lpp-kpi">
                <span>Trần thưởng trước thuế (T)</span>
                <strong>40.000.000 đ / chu kỳ</strong>
                <small>T = min(F × R, 40 triệu). Để đạt trần 40 triệu ở mức 80%, F cần từ 50 triệu đồng.</small>
              </div>
              <div className="lpp-kpi">
                <span>Quỹ Trẻ Em Nghèo Học Tập (D)</span>
                <strong>D = F × max(0, 50% − R)</strong>
                <small>Trích hoàn toàn từ doanh thu nền tảng, không trừ thưởng Gia sư hay học phí Học viên.</small>
              </div>
            </div>

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
              <Link to="/charity" className="lgc-law-link">
                <span>Mở trang Quỹ Quyên Góp Trẻ Em (Công khai)</span>
              </Link>
              <Link to="/tutor/rewards" className="lgc-law-link">
                <span>Mở trang Xét thưởng Gia sư</span>
              </Link>
            </div>

            <div className="lpp-section-grid">
              {REWARDS_V2_ARTICLES.map((article) => (
                <article key={article.number} className="lpp-card">
                  <div className="lpp-card__head">
                    <span className="lpp-card__badge">{article.number}</span>
                  </div>
                  <h3>{article.title}</h3>
                  <p>{article.body}</p>
                </article>
              ))}
            </div>
          </section>
        )}

        {activeTab === 'laws' && (
          <section aria-label="14 Văn bản pháp luật tham chiếu chính thức" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <p style={{ margin: 0, fontSize: 14, color: 'var(--muted, #475569)' }}>
              Danh mục đầy đủ {OFFICIAL_LEGAL_DOCUMENTS.length} văn bản quy phạm pháp luật Việt Nam làm căn cứ xây dựng Điều khoản, Chính sách và Thể lệ TutorNearMe (Cổng Thông tin điện tử Chính phủ — <code>vanban.chinhphu.vn</code>):
            </p>
            <div className="lpp-law-grid">
              {OFFICIAL_LEGAL_DOCUMENTS.map((doc, index) => (
                <article key={doc.id} className="lpp-law-card">
                  <div>
                    <span className="lpp-card__badge">Văn bản #{index + 1}</span>
                    <strong style={{ display: 'block', marginTop: 8 }}>{doc.code}</strong>
                    <p>{doc.scope}</p>
                  </div>
                  <div>
                    <a
                      href={doc.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="lgc-law-link"
                    >
                      <span>Tra cứu trên vanban.chinhphu.vn</span>
                      <ExternalLink size={12} aria-hidden="true" />
                    </a>
                  </div>
                </article>
              ))}
            </div>
          </section>
        )}
      </main>
      <PublicFooter />
    </div>
  );
}
