import { useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import useDialogFocus from '../../hooks/useDialogFocus.js';
import '../../components/legal-compliance.css';

const titles = {
  terms_and_policy: 'Điều khoản sử dụng và Chính sách',
  role_commitment: 'Bản cam kết',
};

function PolicyDocumentStep({ document, last, onAdvance, onDecline }) {
  const titleId = useId();
  const dialog = useDialogFocus(onDecline);
  const scroll = useRef(null);
  const [read, setRead] = useState(false);
  const [checked, setChecked] = useState(false);

  function checkEnd(element) {
    if (Math.ceil(element.scrollTop + element.clientHeight) >= element.scrollHeight - 1) setRead(true);
  }

  useLayoutEffect(() => { checkEnd(scroll.current); }, []);

  return createPortal(
    <div className="lgc-modal-backdrop">
      <section ref={dialog} className="lgc-modal" role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1}>
        <header className="lgc-modal__head">
          <div>
            <h2 id={titleId}>{titles[document.kind]}</h2>
            <p className="lgc-modal__sub">Cuộn đến cuối văn bản để mở ô chấp thuận.</p>
          </div>
        </header>
        <div className="lgc-modal__scroll" tabIndex={0} ref={scroll} onScroll={event => checkEnd(event.currentTarget)}
          data-testid="consent-scroll-container">
          <p className="lgc-modal__article" style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{document.content}</p>
        </div>
        <div className="lgc-modal__foot">
          <label className={read ? 'lgc-modal__checkbox-row' : 'lgc-modal__checkbox-row is-locked'}><input type="checkbox" disabled={!read} checked={checked} onChange={event => setChecked(event.target.checked)} /> Tôi đã đọc và chấp thuận.</label>
          <div className="lgc-modal__actions">
            <a className="auth-button auth-button--secondary" download={`TutorNearMe-${document.kind}.txt`}
              href={`data:text/plain;charset=utf-8,${encodeURIComponent(document.content)}`}>Tải văn bản</a>
            <div className="lgc-modal__actions-group">
              <button className="auth-button auth-button--secondary" type="button" onClick={onDecline}>Từ chối</button>
              <button className="auth-button auth-button--primary" type="button" disabled={!checked} onClick={onAdvance}>
                {last ? 'Lưu chấp thuận' : 'Tiếp tục'}
              </button>
            </div>
          </div>
        </div>
      </section>
    </div>, window.document.body,
  );
}

export default function EffectivePolicyReview({ documents, onDecline, onComplete }) {
  const [step, setStep] = useState(0);
  const document = documents[step];
  const last = step === documents.length - 1;
  return <PolicyDocumentStep key={document.kind} document={document} last={last} onDecline={onDecline}
    onAdvance={() => last ? onComplete(documents) : setStep(step + 1)} />;
}
