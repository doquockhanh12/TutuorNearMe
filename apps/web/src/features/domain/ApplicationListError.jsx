import Button from '../../components/Button.jsx';
import './lesson-homework.css';

export default function ApplicationListError({ message, requestId, retry }) {
  return (
    <div className="tnm-domain-feedback">
      <p role="alert" className="tnm-domain-feedback__alert">
        <span>
          {message || 'Không tải được hồ sơ ứng tuyển.'}
          {requestId && <> Mã yêu cầu {requestId}.</>}
        </span>
        <Button variant="secondary" size="sm" onClick={retry}>Thử tải lại ứng tuyển</Button>
      </p>
    </div>
  );
}
