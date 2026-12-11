import { apiClient } from './client.js';

export const financialMoney = value => value == null ? 'Chưa có dữ liệu' : `${BigInt(value).toLocaleString('vi-VN')} đ`;

export function financialHundredths(value) {
  if (typeof value !== 'string' || !/^\d+$/.test(value)) return 'Chưa có dữ liệu';
  const amount = BigInt(value);
  const fraction = (amount % 100n).toString().padStart(2, '0').replace(/0+$/, '');
  return `${(amount / 100n).toLocaleString('vi-VN')}${fraction ? `,${fraction}` : ''} đ`;
}

export function financialError(result) {
  const messages = {
    ATTENDANCE_REVIEW_REQUIRED: 'Minh chứng điểm danh cần được xem xét trước khi xác nhận hoàn thành.',
    ATTENDANCE_REQUIRED: 'Cần gửi ảnh và vị trí điểm danh lúc đến và lúc kết thúc trước khi nộp báo cáo.',
    TF014: 'Minh chứng điểm danh cần được xem xét trước khi xác nhận hoàn thành.',
    TF015: 'Cần gửi ảnh và vị trí điểm danh lúc đến và lúc kết thúc trước khi nộp báo cáo.',
    INVALID_ATTENDANCE: 'Ảnh hoặc thông tin vị trí chưa hợp lệ. Hãy chọn ảnh và lấy lại vị trí.',
    INVALID_ATTENDANCE_INPUT: 'Thông tin phiên chụp hoặc vị trí điểm danh chưa hợp lệ.',
    ATTENDANCE_ACCESS_DENIED: 'Tài khoản không có quyền thực hiện thao tác điểm danh này.',
    LOCATION_PERMISSION_REQUIRED: 'Bạn chưa cấp quyền truy cập vị trí. Hãy cấp quyền định vị trước khi tiếp tục.',
    ATTENDANCE_NOT_FOUND: 'Không tìm thấy phiên điểm danh hoặc buổi học.',
    LESSON_LOCATION_REQUIRED: 'Buổi học trực tiếp chưa có tọa độ địa điểm đã lưu trên hệ thống.',
    ATTENDANCE_STATE_CONFLICT: 'Trạng thái điểm danh đã thay đổi. Hãy tải lại trước khi thử tiếp.',
    ATTENDANCE_GROUP_CHANGED: 'Lịch nhóm buổi học đã thay đổi. Hãy tải lại trước khi điểm danh.',
    ATTENDANCE_CAPTURE_EXPIRED: 'Phiên chụp điểm danh (5 phút) đã hết hạn. Hãy tạo phiên chụp mới.',
    ATTENDANCE_NEW_PHOTO_REQUIRED: 'Cần chụp ảnh mới cho lượt điểm danh này; không dùng lại ảnh đã sử dụng.',
    ATTENDANCE_EVIDENCE_INCOMPLETE: 'Cần tải ảnh PNG hợp lệ và hoàn tất kiểm tra GPS trước khi chốt điểm danh.',
    ATTENDANCE_PROCESSING: 'Yêu cầu điểm danh đang được xử lý. Hãy giữ nguyên mã thao tác và thử lại.',
    ATTENDANCE_CHECKOUT_TOO_EARLY: 'Chỉ được check-out từ sau giờ kết thúc dự kiến của buổi học.',
    ATTENDANCE_CAPTURE_REQUIRED: 'Cần khởi tạo phiên chụp điểm danh hợp lệ trước khi tiếp tục.',
    ATTENDANCE_STORAGE_UNAVAILABLE: 'Kho lưu trữ ảnh điểm danh tạm thời gián đoạn. Hãy thử lại cùng phiên chụp.',
    ATTENDANCE_DATABASE_UNAVAILABLE: 'Chưa xác nhận được kết quả điểm danh. Hãy kiểm tra lại phiên hoặc thử lại cùng mã thao tác.',
    ATTENDANCE_IMAGE_PROCESSING_UNAVAILABLE: 'Bộ xử lý ảnh điểm danh tạm thời gián đoạn. Hãy thử lại cùng phiên chụp.',
    PRE_MATCH_FUNDING_REQUIRED: 'Cần giữ toàn bộ học phí trước khi chốt lớp. Hãy tải lại trạng thái yêu cầu.',
    FUNDING_EXPIRED: 'Yêu cầu hoặc khoản giữ học phí đã hết hạn. Hãy tải lại yêu cầu.',
    PAYMENT_CONSENT_REQUIRED: 'Cần xác nhận giữ toàn bộ học phí trước khi chốt lớp.',
    CLASS_APPLICATION_NOT_SELECTABLE: 'Đơn ứng tuyển không còn hiệu lực. Vui lòng tải lại danh sách ứng viên.',
    TUITION_NOT_FUNDED: 'Học phí chưa được giữ đủ cho toàn bộ buổi học. Hãy kiểm tra yêu cầu và xác nhận thanh toán.',
    INVALID_REQUEST_STATE: 'Yêu cầu đã thay đổi hoặc không còn cho phép thao tác. Hãy tải lại.',
    LESSON_FUNDING_REQUIRED: 'Buổi học chưa có khoản học phí được giữ hợp lệ.',
    DISPUTE_NOT_ALLOWED: 'Chỉ có thể mở tranh chấp tài chính khi buổi học có khoản học phí đang được giữ hợp lệ.',
    DISPUTE_WINDOW_CLOSED: 'Cửa sổ tranh chấp 24 giờ sau khi lớp kết thúc đã đóng.',
    INSUFFICIENT_CONFIRMED_EARNINGS: 'Thu nhập đã được xác nhận không đủ để rút. Tiền nạp và tiền fixture không phải thu nhập.',
    LEARNER_CONFIRMATION_REQUIRED: 'Cần Learner xác nhận hoặc quyết định Admin; Tutor không thể tự giải ngân.',
    INVALID_EVIDENCE_IMAGE: 'Ảnh chưa đúng định dạng PNG hợp lệ. Hãy chọn ảnh khác.',
    EVIDENCE_TOO_LARGE: 'Ảnh vượt giới hạn 5 MiB.',
    EVIDENCE_IMMUTABLE: 'Ảnh minh chứng đã khóa, không thể thay thế.',
    EVIDENCE_STORAGE_UNCONFIRMED: 'Chưa xác nhận tải ảnh. Hãy thử lại cùng ảnh để tránh tạo bản trùng.',
    INSUFFICIENT_BALANCE: 'Số dư khả dụng không đủ.',
    FINANCIAL_STATE_CONFLICT: 'Giao dịch đã thay đổi hoặc không còn cho phép thao tác. Hãy tải lại.',
    TUTOR_NEW_CLASSES_RESTRICTED: 'Gia sư đang bị hạn chế nhận nghĩa vụ dạy mới. Hãy xem kết quả đánh giá lớp hoặc liên hệ quản trị viên.',
    REAL_TUITION_FUNDING_NOT_ENABLED: 'Luồng dùng tiền nạp payOS để giữ học phí chưa được mở. Không có học phí nào bị giữ bởi thao tác này.',
    TOPUP_KYC_REQUIRED: 'Tài khoản phải đang hoạt động và hoàn tất KYC để nạp tiền.',
    INVALID_TOPUP_AMOUNT: 'Số tiền nạp tối thiểu 10.000 VNĐ và phải là số nguyên được cổng thanh toán hỗ trợ.',
    PAYOS_NOT_CONFIGURED: 'Cổng payOS chưa được cấu hình. Không có khoản tiền nào được tự ghi có.',
    PAYOS_DISABLED: 'Cổng payOS chưa được bật cho môi trường này.',
    PAYOS_RESULT_UNCONFIRMED: 'Chưa xác nhận được kết quả từ payOS. Hãy thử lại cùng lệnh nạp; không tạo thanh toán khác ngay.',
    PAYOS_RECONCILIATION_REQUIRED: 'Thanh toán đang cần đối soát. Chưa ghi có vào ví.',
    PAYOS_RESPONSE_INVALID: 'Liên kết thanh toán từ cổng payOS chưa được xác nhận hợp lệ.',
    PAYMENT_STATE_CONFLICT: 'Lệnh nạp đã thay đổi hoặc mã thao tác được dùng với nội dung khác. Hãy tải lại.',
    PAYMENT_DATABASE_UNAVAILABLE: 'Chưa xác nhận được trạng thái lệnh nạp. Hãy giữ nguyên mã thao tác và thử lại.',
    PAYMENT_TRANSACTION_UNAVAILABLE: 'Chưa xác nhận được giao dịch tài chính. Hãy tải lại trước khi thử tiếp.',
    FINANCIAL_ELIGIBILITY_REQUIRED: 'Tài khoản chưa đủ điều kiện giao dịch sandbox.',
    INVALID_FINANCIAL_INPUT: 'Số tiền hoặc thông tin giao dịch không hợp lệ.',
    REQUEST_ALREADY_MATCHED: 'Yêu cầu đã được ghép lịch. Hãy tải lại để xem các buổi học.',
    PAYMENT_PROVIDER_UNAVAILABLE: 'Sandbox chỉ hoạt động trên môi trường Staging được chỉ định.',
    PAYMENT_DATABASE_CAPABILITY_UNAVAILABLE: 'Hệ thống sandbox chưa sẵn sàng.',
    SANDBOX_PROVIDER_DELIVERY_PENDING: 'Chưa xác nhận được kết quả. Hãy tải lại hoặc xử lý lại cùng yêu cầu.',
    RATE_LIMITED: 'Bạn đã gửi quá nhiều yêu cầu. Vui lòng thử lại sau.',
  };
  return `${messages[result.code] || (
    result.status === 401 ? 'Phiên đăng nhập đã hết hạn.'
      : result.status === 403 ? 'Bạn không có quyền thực hiện thao tác này.'
      : result.status === 400 ? 'Thông tin giao dịch chưa hợp lệ.'
      : result.status === 404 ? 'Không tìm thấy giao dịch của bạn.'
      : result.status === 429 ? 'Bạn đã gửi quá nhiều yêu cầu. Vui lòng thử lại sau.'
      : 'Chưa xác nhận được kết quả. Vui lòng tải lại trước khi thử tiếp.'
  )}${result.requestId ? ` Mã yêu cầu: ${result.requestId}` : ''}`;
}

export const createPaymentIntent = input =>
  apiClient('/api/payments/intents', { method: 'POST', body: input });
export const fetchPaymentIntents = (params = {}) =>
  apiClient(`/api/payments/intents?${new URLSearchParams(params)}`);
export const fetchPaymentIntent = id =>
  apiClient(`/api/payments/${encodeURIComponent(id)}`);
export const reconcilePayosTopup = (id, operationId) =>
  apiClient(`/api/payments/${encodeURIComponent(id)}/process`, { method: 'POST', body: { operationId } });
export const processSandboxPayment = (id, operationId) =>
  apiClient(`/api/payments/${encodeURIComponent(id)}/process`, { method: 'POST', body: { operationId } });
export const requestSandboxRefund = (id, input) =>
  apiClient(`/api/payments/${encodeURIComponent(id)}/refund-request`, { method: 'POST', body: input });
export const createPayoutRequest = input =>
  apiClient('/api/payout-requests', { method: 'POST', body: input });
export const fetchPayoutRequests = (params = {}) =>
  apiClient(`/api/payout-requests?${new URLSearchParams(params)}`);
export const cancelPayoutRequest = (id, operationId) =>
  apiClient(`/api/payout-requests/${encodeURIComponent(id)}/cancel`, { method: 'POST', body: { operationId } });
export const isValidPayosCheckoutUrl = url => typeof url === 'string' && /^https:\/\/pay\.payos\.vn\/web\/[A-Za-z0-9_-]+$/i.test(url);

export const fundingLabel = funding => ({
  unfunded: 'Chưa thanh toán',
  reserved: 'Đã giữ học phí',
  bound: 'Đã giữ học phí cho lịch học',
  refunded: 'Đã hoàn học phí',
  expired: 'Đã hết hạn',
}[funding?.fundingStatus] || 'Chưa có trạng thái thanh toán');

export const hasRequestFunding = request => ['reserved', 'bound'].includes(request?.funding?.fundingStatus);

export const wholeCourseAmount = (feeMinor, count) =>
  /^\d+$/.test(String(feeMinor)) && Number.isSafeInteger(count) && count > 0
    ? (BigInt(feeMinor) * BigInt(count)).toString()
    : null;
