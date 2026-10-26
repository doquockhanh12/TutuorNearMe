export const schedulingPending = receipt => ['queued', 'processing'].includes(receipt?.status);

export function schedulingMessage(receipt) {
  if (schedulingPending(receipt)) return 'Đã gửi xác nhận. Máy chủ đang tối ưu lịch; chưa xác nhận ghép lớp.';
  if (receipt?.status === 'completed') return receipt.winnerIds?.includes(receipt.requestId)
    ? 'Máy chủ đã xác nhận ghép lớp và lịch học.' : 'Yêu cầu chưa được ghép lớp trong đợt tối ưu lịch này.';
  if (receipt?.status === 'failed') return 'Máy chủ chưa hoàn tất tối ưu lịch. Chưa xác nhận ghép lớp.';
  return 'Chưa có kết quả ghép lớp từ máy chủ.';
}
