export default function RequestLoadFeedback({ loading, error, retry }) {
  if (loading) return <p role="status">Đang tải yêu cầu học…</p>;
  if (!error) return null;
  return (
    <div>
      <p role="alert">
        Không tải được yêu cầu học.{error.requestId && ` Mã yêu cầu: ${error.requestId}`}
      </p>
      <button className="button button--secondary button--sm" type="button" onClick={() => retry()}>
        Thử lại
      </button>
    </div>
  );
}
