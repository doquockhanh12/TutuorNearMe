import Button from '../../components/Button.jsx';

export default function ApplicationListError({ message, requestId, retry }) {
  return (
    <div>
      <p role="alert">
        {message || 'Không tải được hồ sơ ứng tuyển.'}
        {requestId && <> Mã yêu cầu {requestId}.</>}
      </p>
      <Button variant="secondary" size="sm" onClick={retry}>Thử tải lại ứng tuyển</Button>
    </div>
  );
}
