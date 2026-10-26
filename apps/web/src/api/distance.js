export function distanceLabel(row, online = false) {
  if (online || row.distanceStatus === 'online') return 'Trực tuyến';
  return Number.isFinite(row.distanceKm) && Number.isFinite(row.travelMinutes)
    ? `${new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 1 }).format(row.distanceKm)} km · khoảng ${row.travelMinutes} phút`
    : 'Chưa xác định khoảng cách';
}
