export default function RequestSelectionDetails({ request }) {
  if (!request.subjects) return null;
  const onlineOnly = request.formats?.length
    ? request.formats.every((format) => format === 'Online')
    : request.format === 'Online';
  const addressLabel =
    request.address ||
    request.location ||
    (Array.isArray(request.areas) ? request.areas.join(', ') : '') ||
    (onlineOnly ? 'Trực tuyến, không cần địa chỉ học' : 'Chưa cung cấp địa chỉ cụ thể');

  return (
    <dl className="request-selection-details">
      <div>
        <dt>Các môn đã chọn</dt>
        <dd>{request.subjects.join(', ')}</dd>
      </div>
      {request.levels?.length > 0 && (
        <div>
          <dt>Cấp độ</dt>
          <dd>{request.levels.join(', ')}</dd>
        </div>
      )}
      <div>
        <dt>Địa chỉ học</dt>
        <dd>{addressLabel}</dd>
      </div>
    </dl>
  );
}
