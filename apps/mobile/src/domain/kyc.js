export const STEPS = Object.freeze([
  { id: 'front', name: 'Mặt trước CCCD', summary: 'Chụp mặt trước rõ nét, đủ sáng.' },
  { id: 'back', name: 'Mặt sau CCCD', summary: 'Chụp mặt sau, giữ đủ bốn góc thẻ.' },
  { id: 'nfc', name: 'Xác thực chip NFC', summary: 'Đọc và xác thực chip bằng SDK được cấp quyền.' },
  { id: 'face', name: 'Khuôn mặt & liveness', summary: 'Kiểm tra người thật và đối chiếu chân dung.' },
  { id: 'finish', name: 'Kiểm chứng từ server', summary: 'NestJS kiểm tra toàn bộ bằng chứng và trả kết quả.' },
]);
export const STATUS = Object.freeze({ WAITING:'waiting', RUNNING:'running', PASS:'pass', ERROR:'error' });
export function createFlow() {
  return Object.fromEntries(STEPS.map(s => [s.id, { status: STATUS.WAITING, message: '', evidence: null }]));
}
export function setFlowResult(flow, id, status, message = '', evidence = null) {
  if (!STEPS.some(s => s.id === id)) throw new Error('Unknown step');
  if (!Object.values(STATUS).includes(status)) throw new Error('Unknown status');
  const next = { ...flow, [id]: { status, message, evidence } };
  // If an upstream step is retried, all dependent evidence becomes invalid.
  if (status !== STATUS.PASS) {
    const start = STEPS.findIndex(s => s.id === id);
    for (const s of STEPS.slice(start + 1)) next[s.id] = { status: STATUS.WAITING, message: '', evidence: null };
  }
  return next;
}
export function mayStart(flow, id) {
  const idx = STEPS.findIndex(s=>s.id===id);
  return idx >= 0 && STEPS.slice(0,idx).every(s => flow[s.id]?.status === STATUS.PASS);
}
export function maySubmit(flow) {
  return ['front','back','nfc','face'].every(id => flow[id]?.status === STATUS.PASS);
}
export function stepMessage(id, code) {
  const lookup = {
    CAMERA_DENIED:'Ứng dụng chưa được cấp quyền camera. Hãy cấp quyền trong Cài đặt rồi thử lại.',
    PHOTO_BLUR:'Ảnh bị mờ hoặc nhòe. Lau ống kính, giữ máy chắc và chụp lại.',
    PHOTO_GLARE:'Ảnh bị phản sáng. Đổi góc chụp và tránh ánh đèn chiếu thẳng vào thẻ.',
    PHOTO_DARK:'Ảnh quá tối. Di chuyển tới nơi đủ sáng và chụp lại.',
    PHOTO_CROPPED:'Không thấy đủ bốn góc CCCD. Đặt cả thẻ vào khung và chụp lại.',
    DOC_UNSUPPORTED:'Không nhận dạng được loại giấy tờ. Hãy kiểm tra CCCD và thử lại.',
    NFC_UNAVAILABLE:'Thiết bị hoặc bản cài đặt chưa hỗ trợ đọc NFC CCCD.',
    NFC_DISABLED:'NFC đang tắt. Hãy bật NFC và thử lại.',
    NFC_TIMEOUT:'Mất kết nối NFC. Giữ thẻ sát vị trí anten NFC tới khi hoàn thành.',
    NFC_INVALID:'Không xác thực được dữ liệu chip. Vui lòng thử lại hoặc liên hệ hỗ trợ.',
    FACE_NOT_FOUND:'Không thấy khuôn mặt. Hãy đưa mặt vào khung hình và thử lại.',
    LIVENESS_FAILED:'Chưa xác minh được người thật. Ở nơi đủ sáng và làm theo hướng dẫn trên màn hình.',
    FACE_MISMATCH:'Khuôn mặt không khớp với dữ liệu CCCD. Hãy thử lại hoặc yêu cầu hỗ trợ.',
    LICENSE_MISSING:'Chưa có license SDK phù hợp. Không thể xác minh danh tính thật.',
    PROVIDER_UNAVAILABLE:'Dịch vụ xác minh đang gián đoạn. Bạn có thể thử lại sau.',
    SESSION_EXPIRED:'Phiên xác minh đã hết hạn. Hãy bắt đầu lại từ bước được yêu cầu.',
    NETWORK_ERROR:'Không thể kết nối máy chủ. Kiểm tra mạng và thử lại.',
    SERVER_NOT_CONFIGURED:'Backend KYC chưa được tích hợp. Không thể cấp trạng thái đã xác minh.',
  };
  return lookup[code] || `Không thể hoàn tất ${id}. Vui lòng thử lại hoặc liên hệ hỗ trợ.`;
}
