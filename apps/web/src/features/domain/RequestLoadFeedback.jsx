import './lesson-homework.css';

export default function RequestLoadFeedback({ loading, error, retry }) {
  if (loading) return <p role="status" className="tnm-domain-feedback__status">Đang tải yêu cầu học…</p>;
  if (!error) return null;
  return (
    <div className="tnm-domain-feedback">
      <p role="alert" className="tnm-domain-feedback__alert">
        <span>Không tải được yêu cầu học.{error.requestId && ` Mã yêu cầu: ${error.requestId}`}</span>
        <button className="button button--secondary button--sm" type="button" onClick={() => retry()}>
          Thử lại
        </button>
      </p>
    </div>
  );
}
