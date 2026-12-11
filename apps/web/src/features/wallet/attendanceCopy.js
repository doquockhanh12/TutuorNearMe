const anomalyLabels = {
  geofence_review_required: 'Vị trí hoặc sai số GPS vượt ngưỡng xác minh',
  gps_unavailable: 'Không lấy được tọa độ GPS hợp lệ',
  lesson_location_unavailable: 'Buổi học chưa có tọa độ địa điểm',
  check_in_after_scheduled_end: 'Check-in sau giờ kết thúc dự kiến',
  check_in_unverified: 'Check-in trước đó chưa được xác minh',
  insufficient_recorded_duration: 'Thời lượng ghi nhận ngắn hơn dự kiến',
};

export function attendanceAnomalyLabel(code) {
  return Object.hasOwn(anomalyLabels, code) ? anomalyLabels[code] : 'Minh chứng cần được kiểm tra thêm';
}
