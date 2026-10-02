export default function RequestSelectionDetails({ request }) {
  if (!request.subjects) return null;
  return <dl><div><dt>Các môn đã chọn</dt><dd>{request.subjects.join(', ')}</dd></div>{request.levels?.length > 0 && <div><dt>Cấp độ</dt><dd>{request.levels.join(', ')}</dd></div>}<div><dt>Khu vực mong muốn</dt><dd>{request.areas?.length ? request.areas.join(', ') : 'Không yêu cầu khu vực — học online'}</dd></div></dl>;
}
