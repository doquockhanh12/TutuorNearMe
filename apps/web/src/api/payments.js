import { apiClient } from './client.js';
export const financialMoney=value=>value==null?'Chưa có dữ liệu':`${BigInt(value).toLocaleString('vi-VN')} đ`;
export function financialError(result){
  const messages={INSUFFICIENT_CONFIRMED_EARNINGS:'Thu nhập đã được xác nhận không đủ để rút. Tiền nạp và tiền fixture không phải thu nhập.',LEARNER_CONFIRMATION_REQUIRED:'Cần Learner xác nhận hoặc quyết định Admin; Tutor không thể tự giải ngân.',INVALID_EVIDENCE_IMAGE:'Ảnh chưa đúng định dạng PNG hợp lệ. Hãy chọn ảnh khác.',EVIDENCE_TOO_LARGE:'Ảnh vượt giới hạn 5 MiB.',EVIDENCE_IMMUTABLE:'Ảnh minh chứng đã khóa, không thể thay thế.',EVIDENCE_STORAGE_UNCONFIRMED:'Chưa xác nhận tải ảnh. Hãy thử lại cùng ảnh để tránh tạo bản trùng.',INSUFFICIENT_BALANCE:'Số dư khả dụng không đủ.',FINANCIAL_STATE_CONFLICT:'Giao dịch đã thay đổi hoặc không còn cho phép thao tác. Hãy tải lại.',
    FINANCIAL_ELIGIBILITY_REQUIRED:'Tài khoản chưa đủ điều kiện giao dịch sandbox.',INVALID_FINANCIAL_INPUT:'Số tiền hoặc thông tin giao dịch không hợp lệ.',
    PAYMENT_PROVIDER_UNAVAILABLE:'Sandbox chỉ hoạt động trên môi trường Staging được chỉ định.',
    PAYMENT_DATABASE_CAPABILITY_UNAVAILABLE:'Hệ thống sandbox chưa sẵn sàng.',SANDBOX_PROVIDER_DELIVERY_PENDING:'Chưa xác nhận được kết quả. Hãy tải lại hoặc xử lý lại cùng yêu cầu.'};
  return `${messages[result.code]||(result.status===401?'Phiên đăng nhập đã hết hạn.':result.status===403?'Bạn không có quyền thực hiện thao tác này.':result.status===400?'Thông tin giao dịch chưa hợp lệ.':result.status===404?'Không tìm thấy giao dịch của bạn.':'Chưa xác nhận được kết quả. Vui lòng tải lại trước khi thử tiếp.')}${result.requestId?` Mã yêu cầu: ${result.requestId}`:''}`;
}
export const paymentMutation=(path,input)=>apiClient(`/api/${path}`,{method:'POST',body:input});
