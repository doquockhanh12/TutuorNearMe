import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowDown, CheckCircle2, Download, FileText, ShieldCheck, X } from 'lucide-react';
import useDialogFocus from '../hooks/useDialogFocus.js';
import {
  DATA_COLLECTION_NOTICE,
  POLICY_VERSIONS,
  TERMS_CHECKBOX_LABEL,
  TERMS_OF_SERVICE_ARTICLES,
  buildLearnerCommitmentDocument,
  buildTutorCommitmentDocument,
} from '../data/legalPolicyDocuments.js';
import './legal-compliance.css';

function downloadPlainText(filename, content) {
  try {
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  } catch {
    // Ignore download errors in headless environments
  }
}

/**
 * Popup 2 bước tuần tự bắt buộc khi đăng ký tài khoản:
 * - Bước 1: Thông báo xử lý dữ liệu + Điều khoản sử dụng (15 Điều) -> cuộn hết để mở khóa checkbox (mặc định bỏ tích).
 * - Bước 2: Bản cam kết theo vai trò (4 nhánh Tutor / 2 nhánh Learner) -> cuộn hết để mở khóa checkbox (mặc định bỏ tích).
 * - Hỗ trợ Từ chối, Tải bản Word (.docx), Quay lại và trả về bản ghi chấp thuận có version + contentHash + timestamp.
 */
export default function SequentialConsentModal({
  open,
  role = 'learner',
  learnerVariant = 'self',
  occupationType = 'student',
  schoolType = '',
  legalFullName = '',
  verifiedDob = '',
  accountId = 'Đang cấp phát',
  occupationDisplay = '',
  workplaceDisplay = '',
  specialtyDisplay = '',
  relationshipDisplay = '',
  studentFullName = '',
  gradeDisplay = '',
  schoolDisplay = '',
  onDecline,
  onComplete,
}) {
  const [step, setStep] = useState(1);
  const [termsScrolledEnd, setTermsScrolledEnd] = useState(false);
  const [termsChecked, setTermsChecked] = useState(false);
  const [commitScrolledEnd, setCommitScrolledEnd] = useState(false);
  const [commitChecked, setCommitChecked] = useState(false);

  const scrollBoxRef = useRef(null);
  const titleId = useId();
  const dialogRef = useDialogFocus(onDecline);

  useEffect(() => {
    if (!open) return;
    setStep(1);
    setTermsScrolledEnd(false);
    setTermsChecked(false);
    setCommitScrolledEnd(false);
    setCommitChecked(false);
  }, [open, role]);

  useEffect(() => {
    if (!open) return;
    const el = scrollBoxRef.current;
    if (!el) return;
    el.scrollTop = 0;
    const checkFits = () => {
      if (el.scrollHeight <= el.clientHeight + 24) {
        if (step === 1) setTermsScrolledEnd(true);
        else setCommitScrolledEnd(true);
      }
    };
    const timer = setTimeout(checkFits, 60);
    return () => clearTimeout(timer);
  }, [open, step]);

  const nowDisplay = useMemo(
    () => new Date().toLocaleString('vi-VN', { hour12: false }),
    [open],
  );

  const commitmentDoc = useMemo(() => {
    if (role === 'tutor') {
      return buildTutorCommitmentDocument({
        branch: occupationType,
        legalFullName: legalFullName || '..................................................',
        verifiedDob: verifiedDob || '……/……/………',
        accountId,
        occupationDisplay: occupationDisplay || '..................................................',
        workplaceDisplay: workplaceDisplay || '..................................................',
        specialtyDisplay: specialtyDisplay || '..................................................',
        schoolType: schoolType || '……………',
        timestampLabel: nowDisplay,
      });
    }
    return buildLearnerCommitmentDocument({
      variant: learnerVariant,
      legalFullName: legalFullName || '..................................................',
      verifiedDob: verifiedDob || '……/……/………',
      accountId,
      relationshipDisplay: relationshipDisplay || '..................................................',
      studentFullName: studentFullName || '..................................................',
      gradeDisplay: gradeDisplay || '……………',
      schoolDisplay: schoolDisplay || '……………………………',
      timestampLabel: nowDisplay,
    });
  }, [
    role,
    learnerVariant,
    occupationType,
    schoolType,
    legalFullName,
    verifiedDob,
    accountId,
    occupationDisplay,
    workplaceDisplay,
    specialtyDisplay,
    relationshipDisplay,
    studentFullName,
    gradeDisplay,
    schoolDisplay,
    nowDisplay,
  ]);

  if (!open) return null;

  const handleScroll = (event) => {
    const el = event.currentTarget;
    if (el.scrollTop + el.clientHeight >= el.scrollHeight - 28) {
      if (step === 1) setTermsScrolledEnd(true);
      else setCommitScrolledEnd(true);
    }
  };

  const handleJumpBottom = () => {
    const el = scrollBoxRef.current;
    if (el) {
      el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
    }
    if (step === 1) setTermsScrolledEnd(true);
    else setCommitScrolledEnd(true);
  };

  const handleDownloadCurrent = () => {
    if (step === 1) {
      const text = [
        POLICY_VERSIONS.terms.title,
        `Phiên bản: ${POLICY_VERSIONS.terms.version} | Hash: ${POLICY_VERSIONS.terms.contentHash}`,
        '',
        DATA_COLLECTION_NOTICE.title,
        ...DATA_COLLECTION_NOTICE.points.map((p, i) => `  ${i + 1}. ${p}`),
        '',
        ...TERMS_OF_SERVICE_ARTICLES.map((a) => `${a.number}. ${a.title}\n${a.body}\n`),
      ].join('\n');
      downloadPlainText('TutorNearMe-Dieu-khoan-su-dung.txt', text);
      return;
    }

    const lines =
      role === 'tutor'
        ? [
            commitmentDoc.headerLine1,
            commitmentDoc.headerLine2,
            commitmentDoc.title,
            commitmentDoc.recipient,
            '',
            ...commitmentDoc.fields.map((f) => `${f.label}: ${f.value}`),
            '',
            commitmentDoc.intro,
            ...commitmentDoc.clauses,
            '',
            commitmentDoc.signerLine,
            '',
            commitmentDoc.disclaimer,
          ]
        : [
            commitmentDoc.title,
            '',
            ...commitmentDoc.fields.map((f) => `${f.label}: ${f.value}`),
            '',
            commitmentDoc.body,
            '',
            commitmentDoc.disclaimer,
          ];
    downloadPlainText(
      role === 'tutor' ? 'TutorNearMe-Ban-cam-ket-Tutor.txt' : 'TutorNearMe-Ban-cam-ket-Learner.txt',
      lines.join('\n'),
    );
  };

  const handleConfirmFinal = () => {
    if (!termsChecked || !commitChecked) return;
    const acceptedAt = new Date().toISOString();
    const commitMeta = role === 'tutor' ? POLICY_VERSIONS.tutorCommitment : POLICY_VERSIONS.learnerCommitment;
    onComplete?.({
      termsAcceptance: {
        type: POLICY_VERSIONS.terms.type,
        role,
        version: POLICY_VERSIONS.terms.version,
        contentHash: POLICY_VERSIONS.terms.contentHash,
        acceptedAt,
      },
      commitmentAcceptance: {
        type: commitMeta.type,
        role,
        version: commitMeta.version,
        contentHash: commitMeta.contentHash,
        acceptedAt,
      },
    });
  };

  const isScrolledEnd = step === 1 ? termsScrolledEnd : commitScrolledEnd;

  return createPortal(
    <div
      className="lgc-modal-backdrop"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget) onDecline?.();
      }}
    >
      <section
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className="lgc-modal"
        data-testid="sequential-consent-modal"
      >
        <div className="lgc-modal__head">
          <div>
            <div className="lgc-modal__steps">
              <span className={`lgc-modal__step-pill ${step === 1 ? 'is-active' : 'is-done'}`}>
                Bước 1/2 · Điều khoản sử dụng
              </span>
              <span className={`lgc-modal__step-pill ${step === 2 ? 'is-active' : ''}`}>
                Bước 2/2 · Bản cam kết {role === 'tutor' ? 'Gia sư' : 'Người học / Phụ huynh'}
              </span>
            </div>
            <h2 id={titleId}>
              {step === 1
                ? 'Điều khoản sử dụng và Chính sách TutorNearMe'
                : role === 'tutor'
                  ? 'Bản cam kết khai báo & tuân thủ giảng dạy'
                  : 'Bản cam kết Chủ tài khoản Người học / Phụ huynh'}
            </h2>
            <p className="lgc-modal__sub">
              Vui lòng cuộn đọc toàn văn văn bản để mở khóa ô xác nhận.
            </p>
          </div>
          <button
            type="button"
            className="lgc-modal__close"
            onClick={onDecline}
            aria-label="Đóng cửa sổ chấp thuận"
          >
            <X size={18} />
          </button>
        </div>

        <div
          ref={scrollBoxRef}
          className="lgc-modal__scroll"
          onScroll={handleScroll}
          data-testid="consent-scroll-container"
        >
          {step === 1 ? (
            <>
              <div className="lgc-banner is-info">
                <div className="lgc-banner__head">
                  <ShieldCheck size={18} className="lgc-banner__icon" aria-hidden="true" />
                  <div className="lgc-banner__title-wrap">
                    <span className="lgc-banner__code">{DATA_COLLECTION_NOTICE.lawRef}</span>
                    <p className="lgc-banner__message">{DATA_COLLECTION_NOTICE.title}</p>
                    <ul style={{ margin: '6px 0 0', paddingLeft: 18, fontSize: 13, lineHeight: 1.55 }}>
                      {DATA_COLLECTION_NOTICE.points.map((pt) => (
                        <li key={pt}>{pt}</li>
                      ))}
                    </ul>
                  </div>
                </div>
              </div>

              {TERMS_OF_SERVICE_ARTICLES.map((article) => (
                <article key={article.number} className="lgc-modal__article">
                  <h3>
                    {article.number}. {article.title}
                  </h3>
                  <p>{article.body}</p>
                </article>
              ))}
            </>
          ) : (
            <div className="lgc-commit-paper">
              <div className="lgc-commit-paper__header">
                <strong>{commitmentDoc.headerLine1}</strong>
                <span>{commitmentDoc.headerLine2}</span>
                <p className="lgc-commit-paper__date">{commitmentDoc.dateLine}</p>
                <h3>{commitmentDoc.title}</h3>
                <p className="lgc-commit-paper__subtitle">{commitmentDoc.subtitle}</p>
                <p className="lgc-commit-paper__branch">{commitmentDoc.branchSubtitle}</p>
                {commitmentDoc.recipient && <span>{commitmentDoc.recipient}</span>}
              </div>

              <dl className="lgc-commit-paper__fields">
                {commitmentDoc.fields.map((field) => (
                  <div key={field.label}>
                    <dt>{field.label}</dt>
                    <dd>{field.value}</dd>
                  </div>
                ))}
              </dl>

              <p style={{ margin: 0, fontWeight: 700, fontSize: 13.5 }}>{commitmentDoc.intro}</p>
              <ul className="lgc-commit-paper__clauses">
                {commitmentDoc.clauses.map((clause) => (
                  <li key={clause}>{clause}</li>
                ))}
              </ul>

              <div className={`lgc-banner ${role === 'tutor' ? 'is-warn' : 'is-info'}`}>
                <p className="lgc-banner__detail">
                  <strong>Lưu ý pháp lý:</strong> {commitmentDoc.disclaimer}
                </p>
              </div>

              <p style={{ margin: 0, fontSize: 13.5, fontStyle: 'italic' }}>{commitmentDoc.affirmation}</p>

              <div className="lgc-commit-paper__sign-block">
                <strong>{commitmentDoc.signerHeading}</strong>
                <span>{commitmentDoc.signerSub}</span>
              </div>
            </div>
          )}
        </div>

        <div className="lgc-modal__foot">
          {!isScrolledEnd && (
            <div className="lgc-modal__scroll-gate">
              <span>Vui lòng cuộn xuống cuối văn bản để mở khóa ô xác nhận.</span>
              <button type="button" className="lgc-btn lgc-btn--secondary" onClick={handleJumpBottom}>
                <ArrowDown size={15} />
                <span>Cuộn xuống cuối</span>
              </button>
            </div>
          )}

          {step === 1 ? (
            <label className={`lgc-modal__checkbox-row ${!termsScrolledEnd ? 'is-locked' : ''}`}>
              <input
                type="checkbox"
                checked={termsChecked}
                disabled={!termsScrolledEnd}
                onChange={(e) => setTermsChecked(e.target.checked)}
                data-testid="consent-terms-checkbox"
              />
              <span>{TERMS_CHECKBOX_LABEL}</span>
            </label>
          ) : (
            <label className={`lgc-modal__checkbox-row ${!commitScrolledEnd ? 'is-locked' : ''}`}>
              <input
                type="checkbox"
                checked={commitChecked}
                disabled={!commitScrolledEnd}
                onChange={(e) => setCommitChecked(e.target.checked)}
                data-testid="consent-commitment-checkbox"
              />
              <span>{commitmentDoc.checkboxLabel}</span>
            </label>
          )}

          <div className="lgc-modal__actions">
            <div className="lgc-modal__actions-group">
              {step === 1 ? (
                <button type="button" className="lgc-btn lgc-btn--secondary" onClick={handleDownloadCurrent}>
                  <Download size={15} />
                  <span>Tải Điều khoản (.txt)</span>
                </button>
              ) : (
                <a
                  href={commitmentDoc.fileUrl}
                  download={commitmentDoc.downloadName}
                  className="lgc-btn lgc-btn--secondary"
                >
                  <Download size={15} />
                  <span>Tải bản Word (.docx)</span>
                </a>
              )}
              <button type="button" className="lgc-btn lgc-btn--ghost" onClick={onDecline}>
                Từ chối
              </button>
            </div>

            <div className="lgc-modal__actions-group">
              {step === 2 && (
                <button
                  type="button"
                  className="lgc-btn lgc-btn--secondary"
                  onClick={() => setStep(1)}
                >
                  ← Xem lại Điều khoản
                </button>
              )}

              {step === 1 ? (
                <button
                  type="button"
                  className="lgc-btn lgc-btn--primary"
                  disabled={!termsChecked}
                  onClick={() => setStep(2)}
                  data-testid="consent-next-step-btn"
                >
                  <FileText size={15} />
                  <span>Tiếp tục sang Bản cam kết</span>
                </button>
              ) : (
                <button
                  type="button"
                  className="lgc-btn lgc-btn--primary"
                  disabled={!commitChecked}
                  onClick={handleConfirmFinal}
                  data-testid="consent-final-confirm-btn"
                >
                  <CheckCircle2 size={15} />
                  <span>Xác nhận &amp; Lưu chấp thuận</span>
                </button>
              )}
            </div>
          </div>
        </div>
      </section>
    </div>,
    document.body,
  );
}
