import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  BookOpen,
  Download,
  ExternalLink,
  FileCheck2,
  FileText,
  HeartHandshake,
  LockKeyhole,
  Scale,
  ScrollText,
  ShieldCheck,
} from 'lucide-react';
import { PublicFooter, PublicHeader } from './PublicChrome.jsx';
import { AnalyticsPreference } from '../analytics/FirebaseAnalytics.jsx';
import {
  ADMINISTRATIVE_DOCUMENTS,
  DATA_COLLECTION_NOTICE,
  FORM_03_TEACHER_REPORT,
  OFFICIAL_LEGAL_DOCUMENTS,
  PLATFORM_POLICY_SECTIONS,
  PLATFORM_SECURITY_STANDARDS,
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
  { id: 'commitments', label: 'Bản cam kết & Biểu mẫu', icon: FileCheck2 },
  { id: 'rewards', label: 'Khen thưởng & Quỹ Trẻ Em', icon: HeartHandshake },
  { id: 'laws', label: 'Văn bản pháp luật', icon: Scale },
];

const TUTOR_BRANCH_TABS = [
  { id: 'student', label: '01 · Sinh viên' },
  { id: 'university_lecturer', label: '02 · Giảng viên đại học' },
  { id: 'active_school_teacher', label: '03 · Giáo viên đang công tác' },
  { id: 'other', label: '04 · Nghề nghiệp khác' },
];

const LEARNER_VARIANT_TABS = [
  { id: 'self', label: '05 · Tự đăng ký học' },
  { id: 'guardian', label: '06 · Phụ huynh / Đại diện hợp pháp' },
];

function OfficialCommitmentPaper({ doc, warnTone = true }) {
  return (
    <div className="lgc-commit-paper" data-testid="official-commitment-paper">
      <div className="lgc-commit-paper__toolbar">
        <span className="lpp-card__badge">{doc.branchSubtitle}</span>
        <a
          href={doc.fileUrl}
          download={doc.downloadName}
          className="lgc-btn lgc-btn--primary"
          data-testid="download-official-docx-link"
        >
          <Download size={15} aria-hidden="true" />
          <span>Tải bản Word (.docx)</span>
        </a>
      </div>

      <div className="lgc-commit-paper__header">
        <strong>{doc.headerLine1}</strong>
        <span>{doc.headerLine2}</span>
        <p className="lgc-commit-paper__date">{doc.dateLine}</p>
        <h3>{doc.title}</h3>
        <p className="lgc-commit-paper__subtitle">{doc.subtitle}</p>
        <p className="lgc-commit-paper__branch">{doc.branchSubtitle}</p>
        <span>{doc.recipient}</span>
      </div>

      <dl className="lgc-commit-paper__fields">
        {doc.fields.map((f) => (
          <div key={f.label}>
            <dt>{f.label}</dt>
            <dd>{f.value}</dd>
          </div>
        ))}
      </dl>

      <p style={{ margin: 0, fontWeight: 700 }}>{doc.intro}</p>
      <ul className="lgc-commit-paper__clauses">
        {doc.clauses.map((c) => (
          <li key={c}>{c}</li>
        ))}
      </ul>

      <div className={`lgc-banner ${warnTone ? 'is-warn' : 'is-info'}`}>
        <p className="lgc-banner__detail">
          <strong>Lưu ý pháp lý:</strong> {doc.disclaimer}
        </p>
      </div>

      <p style={{ margin: 0, fontSize: 13.5, fontStyle: 'italic' }}>{doc.affirmation}</p>

      <div className="lgc-commit-paper__sign-block">
        <strong>{doc.signerHeading}</strong>
        <span>{doc.signerSub}</span>
      </div>
    </div>
  );
}

export default function LegalPoliciesPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const initialTab = searchParams.get('tab');
  const initialDocParam = searchParams.get('doc');

  const [activeTab, setActiveTab] = useState(
    TABS.some((t) => t.id === initialTab) ? initialTab : 'terms',
  );
  const [commitmentCategory, setCommitmentCategory] = useState(
    initialDocParam === 'mau-03'
      ? 'form03'
      : initialDocParam?.startsWith('learner')
        ? 'learner'
        : 'tutor',
  );
  const [tutorBranchPreview, setTutorBranchPreview] = useState('student');
  const [learnerVariantPreview, setLearnerVariantPreview] = useState('self');

  useEffect(() => {
    const paramTab = searchParams.get('tab');
    const paramDoc = searchParams.get('doc');
    if (paramTab && TABS.some((t) => t.id === paramTab)) {
      setActiveTab(paramTab);
    }
    if (paramDoc === 'mau-03') {
      setCommitmentCategory('form03');
    } else if (paramDoc === 'learner-self') {
      setCommitmentCategory('learner');
      setLearnerVariantPreview('self');
    } else if (paramDoc === 'learner-guardian') {
      setCommitmentCategory('learner');
      setLearnerVariantPreview('guardian');
    } else if (paramDoc && TUTOR_BRANCH_TABS.some((b) => b.id === paramDoc)) {
      setCommitmentCategory('tutor');
      setTutorBranchPreview(paramDoc);
    }
  }, [searchParams]);

  const selectTab = (tabId) => {
    setActiveTab(tabId);
    setSearchParams({ tab: tabId }, { replace: true });
  };

  const tutorCommitmentDoc = useMemo(
    () => buildTutorCommitmentDocument({ branch: tutorBranchPreview }),
    [tutorBranchPreview],
  );

  const learnerCommitmentDoc = useMemo(
    () => buildLearnerCommitmentDocument({ variant: learnerVariantPreview }),
    [learnerVariantPreview],
  );

  const openDocumentFromCatalog = (doc) => {
    if (doc.category === 'regulatory_form') {
      setCommitmentCategory('form03');
    } else if (doc.category === 'learner_commitment') {
      setCommitmentCategory('learner');
      setLearnerVariantPreview(doc.variant);
    } else {
      setCommitmentCategory('tutor');
      setTutorBranchPreview(doc.variant);
    }
  };

  return (
    <div className="public-page public-page--home nl-v4">
      <PublicHeader kind="home" />
      <main className="lpp-page" id="main-content">
        <header className="lpp-hero">
          <span className="lpp-hero__kicker">
            <BookOpen size={14} aria-hidden="true" />
            <span>Trung tâm Pháp lý, Điều khoản &amp; Giấy tờ hành chính TutorNearMe</span>
          </span>
          <h1>Điều khoản sử dụng, Chính sách &amp; Biểu mẫu chính thức</h1>
          <p>
            Toàn bộ quy định dành cho Người học, Phụ huynh và Gia sư được công bố đầy đủ — bao gồm 15 Điều khoản sử dụng, Chính sách bảo vệ dữ liệu trẻ em và quyền người tiêu dùng, Thể lệ khen thưởng gia sư, Quỹ Quyên Góp Trẻ Em Nghèo Học Tập và bộ 7 văn bản hành chính Word (.docx) chính thức.
          </p>
        </header>

        <AnalyticsPreference />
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
          <section aria-label="Điều khoản sử dụng 15 điều" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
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
              {TERMS_OF_SERVICE_ARTICLES.map((article, index) => (
                <article
                  key={article.number}
                  className={`lpp-card ${index === 0 ? 'lpp-card--full' : ''}`}
                >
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
          <section aria-label="Chính sách vận hành phần B đến G và An ninh hệ thống" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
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

            <article className="lpp-policy-block">
              <div className="lpp-policy-block__head">
                <span className="lpp-policy-code" aria-hidden="true">
                  <LockKeyhole size={15} />
                </span>
                <h2 style={{ margin: 0, fontSize: 18 }}>An ninh mạng, Bảo mật dữ liệu &amp; Cam kết chất lượng dịch vụ</h2>
              </div>
              <div className="lpp-policy-items">
                {PLATFORM_SECURITY_STANDARDS.map((item) => (
                  <div key={item.heading} className="lpp-policy-item">
                    <h4>{item.heading}</h4>
                    <p>{item.body}</p>
                  </div>
                ))}
              </div>
            </article>
          </section>
        )}

        {activeTab === 'commitments' && (
          <section aria-label="Bản cam kết và Biểu mẫu hành chính" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <div className="lpp-commit-switcher">
              <button
                type="button"
                className={`lpp-tab ${commitmentCategory === 'tutor' ? 'is-active' : ''}`}
                onClick={() => setCommitmentCategory('tutor')}
                data-commitment-role="tutor"
              >
                Bản cam kết Gia sư (4 mẫu)
              </button>
              <button
                type="button"
                className={`lpp-tab ${commitmentCategory === 'learner' ? 'is-active' : ''}`}
                onClick={() => setCommitmentCategory('learner')}
                data-commitment-role="learner"
              >
                Bản cam kết Người học (2 mẫu)
              </button>
              <button
                type="button"
                className={`lpp-tab ${commitmentCategory === 'form03' ? 'is-active' : ''}`}
                onClick={() => setCommitmentCategory('form03')}
                data-commitment-role="form03"
              >
                Mẫu số 03 · Báo cáo dạy thêm
              </button>
            </div>

            {commitmentCategory === 'tutor' && (
              <>
                <div className="lpp-commit-switcher">
                  {TUTOR_BRANCH_TABS.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      className={`lgc-btn ${tutorBranchPreview === item.id ? 'lgc-btn--primary' : 'lgc-btn--secondary'}`}
                      onClick={() => setTutorBranchPreview(item.id)}
                      data-tutor-branch-tab={item.id}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
                <OfficialCommitmentPaper doc={tutorCommitmentDoc} warnTone />
              </>
            )}

            {commitmentCategory === 'learner' && (
              <>
                <div className="lpp-commit-switcher">
                  {LEARNER_VARIANT_TABS.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      className={`lgc-btn ${learnerVariantPreview === item.id ? 'lgc-btn--primary' : 'lgc-btn--secondary'}`}
                      onClick={() => setLearnerVariantPreview(item.id)}
                      data-learner-variant-tab={item.id}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
                <OfficialCommitmentPaper doc={learnerCommitmentDoc} warnTone={false} />
              </>
            )}

            {commitmentCategory === 'form03' && (
              <div className="lgc-commit-paper" data-testid="form-03-paper">
                <div className="lgc-commit-paper__toolbar">
                  <span className="lpp-card__badge">{FORM_03_TEACHER_REPORT.codeLabel} · VBHN 04/VBHN-BGDĐT (2026)</span>
                  <a
                    href={FORM_03_TEACHER_REPORT.fileUrl}
                    download={FORM_03_TEACHER_REPORT.downloadName}
                    className="lgc-btn lgc-btn--primary"
                    data-testid="download-form-03-link"
                  >
                    <Download size={15} aria-hidden="true" />
                    <span>Tải Mẫu số 03 (.docx)</span>
                  </a>
                </div>

                <div className="lgc-form03-header">
                  <div className="lgc-form03-header__col">
                    {FORM_03_TEACHER_REPORT.agencyLines.map((line) => (
                      <span key={line}>{line}</span>
                    ))}
                    <span className="lgc-form03-rule" aria-hidden="true">-------</span>
                  </div>
                  <div className="lgc-form03-header__col">
                    <strong>{FORM_03_TEACHER_REPORT.nationalHeaderLine1}</strong>
                    <span>{FORM_03_TEACHER_REPORT.nationalHeaderLine2}</span>
                    <span className="lgc-form03-rule" aria-hidden="true">-------------------</span>
                  </div>
                </div>

                <div className="lgc-commit-paper__header">
                  <h3>{FORM_03_TEACHER_REPORT.codeLabel}. {FORM_03_TEACHER_REPORT.title}</h3>
                  <span>{FORM_03_TEACHER_REPORT.recipient}</span>
                </div>

                <dl className="lgc-commit-paper__fields">
                  {FORM_03_TEACHER_REPORT.teacherFields.map((f) => (
                    <div key={f.label}>
                      <dt>{f.label}</dt>
                      <dd>{f.value}</dd>
                    </div>
                  ))}
                </dl>

                <p style={{ margin: 0, fontSize: 14, lineHeight: 1.65 }}>{FORM_03_TEACHER_REPORT.intro}</p>
                <ul className="lgc-commit-paper__clauses">
                  {FORM_03_TEACHER_REPORT.items.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
                <p style={{ margin: 0, fontSize: 13.5, fontStyle: 'italic' }}>
                  {FORM_03_TEACHER_REPORT.closingStatement}
                </p>

                <div className="lgc-commit-paper__sign-block">
                  <strong>{FORM_03_TEACHER_REPORT.signerHeading}</strong>
                  <span>{FORM_03_TEACHER_REPORT.signerSub}</span>
                </div>

                <div className="lgc-form03-footnotes">
                  <strong>Ghi chú hướng dẫn theo Thông tư 19/2026/TT-BGDĐT &amp; VBHN 04/VBHN-BGDĐT:</strong>
                  <ul>
                    {FORM_03_TEACHER_REPORT.footnotes.map((note) => (
                      <li key={note}>{note}</li>
                    ))}
                  </ul>
                  <p className="lgc-form03-footnotes__source">{FORM_03_TEACHER_REPORT.sourceFooter}</p>
                </div>
              </div>
            )}

            <div className="lpp-policy-block" style={{ marginTop: 4 }}>
              <div className="lpp-policy-block__head">
                <span className="lpp-policy-code" aria-hidden="true">
                  <FileText size={15} />
                </span>
                <h2 style={{ margin: 0, fontSize: 18 }}>Trọn bộ {ADMINISTRATIVE_DOCUMENTS.length} giấy tờ hành chính chính thức (.docx)</h2>
              </div>
              <div className="lpp-doc-downloads">
                {ADMINISTRATIVE_DOCUMENTS.map((doc, idx) => (
                  <article
                    key={doc.id}
                    className={`lpp-law-card ${idx === ADMINISTRATIVE_DOCUMENTS.length - 1 ? 'lpp-card--full' : ''}`}
                  >
                    <div>
                      <span className="lpp-card__badge">{doc.code}</span>
                      <strong style={{ display: 'block', marginTop: 8 }}>{doc.title}</strong>
                      <p>{doc.subtitle}</p>
                    </div>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                      <button
                        type="button"
                        className="lgc-btn lgc-btn--secondary"
                        onClick={() => openDocumentFromCatalog(doc)}
                      >
                        <FileText size={14} aria-hidden="true" />
                        <span>Xem nội dung</span>
                      </button>
                      <a
                        href={doc.fileUrl}
                        download={doc.downloadName}
                        className="lgc-btn lgc-btn--primary"
                      >
                        <Download size={14} aria-hidden="true" />
                        <span>Tải .docx</span>
                      </a>
                    </div>
                  </article>
                ))}
              </div>
            </div>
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
                <small>95%: R từ 30,00% – 49,99% · 5%: R từ 50,00% – 80,00% (xác định ngẫu nhiên một lần).</small>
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
              {REWARDS_V2_ARTICLES.map((article, index) => (
                <article
                  key={article.number}
                  className={`lpp-card ${index === REWARDS_V2_ARTICLES.length - 1 ? 'lpp-card--full' : ''}`}
                >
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
          <section aria-label={`${OFFICIAL_LEGAL_DOCUMENTS.length} Văn bản pháp luật tham chiếu chính thức`} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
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
