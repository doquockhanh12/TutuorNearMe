// Central registry mapping frontend tutor capabilities to backend OpenAPI endpoints.
// LIVE_API means observed local HTTP success; each entry cites runtime evidence.
// Authoritative OpenAPI source: docs/api/openapi.json

export const API_REGISTRY = [
  { feature: 'Công bố gói môn dạy', endpoint: '/api/tutors/me/offerings/{offeringId}/publish', method: 'POST', status: 'LIVE_API',
    evidence: 'artifacts/frontend-local-integration/http-evidence-17168.json', screen: '/tutor/profile', notes: 'Đã kiểm chứng HTTP local; không chứng nhận production.' },

  { feature: 'Chi tiết gói môn dạy', endpoint: '/api/tutors/me/offerings/{offeringId}', method: 'GET', status: 'LIVE_API',
    evidence: 'artifacts/frontend-local-integration/http-evidence-17848.json', screen: '/tutor/profile', notes: 'Đã kiểm chứng HTTP local; không chứng nhận production.' },

  // 1. Tutor Profile Management
  {
    feature: 'Xem hồ sơ gia sư',
    endpoint: '/api/tutors/me/profile',
    method: 'GET',
    status: 'LIVE_API',
    evidence: 'artifacts/frontend-local-integration/http-evidence-7800.json',
    screen: '/tutor/profile',
    notes: 'Lấy thông tin cá nhân, tiểu sử, kinh nghiệm, địa chỉ cụ thể.'
  },
  {
    feature: 'Cập nhật hồ sơ gia sư',
    endpoint: '/api/tutors/me/profile',
    method: 'PATCH',
    status: 'LIVE_API',
    evidence: 'artifacts/frontend-local-integration/http-evidence-8436.json',
    screen: '/tutor/profile',
    notes: 'Cập nhật tiểu sử, địa chỉ, khoảng cách di chuyển. Không chứa học phí (theo chuẩn D-07).'
  },

  // 2. Offerings Management (Rule D-07)
  {
    feature: 'Danh sách môn dạy & học phí (Offerings)',
    endpoint: '/api/tutors/me/offerings',
    method: 'GET',
    status: 'LIVE_API',
    evidence: 'artifacts/frontend-local-integration/http-evidence-7800.json',
    screen: '/tutor/profile',
    notes: 'Quy tắc D-07: Học phí và thời lượng thuộc về từng Offering (class_listing_prices).'
  },
  {
    feature: 'Tạo gói môn dạy mới',
    endpoint: '/api/tutors/me/offerings',
    method: 'POST',
    status: 'LIVE_API',
    evidence: 'artifacts/frontend-local-integration/http-evidence-17848.json',
    screen: '/tutor/profile',
    notes: 'Tạo Offering với môn học, thời lượng (phút), học phí/buổi (VND), hình thức dạy.'
  },
  {
    feature: 'Cập nhật gói môn dạy',
    endpoint: '/api/tutors/me/offerings/{offeringId}',
    method: 'PATCH',
    status: 'LIVE_API',
    evidence: 'artifacts/frontend-local-integration/http-evidence-17848.json',
    screen: '/tutor/profile',
    notes: 'Chỉ sửa nháp; giá creator-owned bất biến. Publish/archive dùng endpoint riêng.'
  },
  {
    feature: 'Xóa / Lưu trữ gói môn dạy',
    endpoint: '/api/tutors/me/offerings/{offeringId}/archive',
    method: 'POST',
    status: 'LIVE_API',
    evidence: 'artifacts/frontend-local-integration/http-evidence-17168.json',
    screen: '/tutor/profile',
    notes: 'Lưu trữ gói môn dạy; giữ nguyên lịch sử.'
  },

  // 3. Centralized Availability Slots (Rule D-07)
  {
    feature: 'Xem lịch rảnh dùng chung',
    endpoint: '/api/tutors/me/availability',
    method: 'GET',
    status: 'LIVE_API',
    evidence: 'artifacts/frontend-local-integration/persistent-security-evidence.json',
    screen: '/tutor/timetable',
    notes: 'Quy tắc D-07: Một pool lịch rảnh duy nhất cho tất cả các môn/lớp.'
  },
  {
    feature: 'Cập nhật lịch rảnh dùng chung',
    endpoint: '/api/tutors/me/availability',
    method: 'PUT',
    status: 'LIVE_API',
    evidence: 'artifacts/frontend-local-integration/persistent-security-evidence.json',
    screen: '/tutor/timetable',
    notes: 'Lưu danh sách slot {from, to, expectedRevision, slots:[{startsAt, endsAt}]} tự do không ép khung cố định.'
  },

  // 4. Requests (Yêu cầu học)
  {
    feature: 'Danh sách yêu cầu gửi đến gia sư',
    endpoint: '/api/requests',
    method: 'GET',
    status: 'LIVE_API',
    evidence: 'artifacts/frontend-local-integration/http-evidence-7800.json',
    screen: '/tutor/requests',
    notes: 'Lấy các yêu cầu học trực tiếp từ phụ huynh/học viên.'
  },
  {
    feature: 'Chấp nhận yêu cầu học',
    endpoint: '/api/requests/{id}/accept',
    method: 'POST',
    status: 'LIVE_API',
    evidence: 'artifacts/frontend-local-integration/persistent-security-evidence.json',
    screen: '/tutor/requests/:id',
    notes: 'Tạo buổi học và vô hiệu hóa các slot lịch rảnh bị chiếm.'
  },
  {
    feature: 'Từ chối yêu cầu học',
    endpoint: '/api/requests/{id}/reject',
    method: 'POST',
    status: 'LIVE_API',
    evidence: 'artifacts/frontend-local-integration/http-evidence-19364.json',
    screen: '/tutor/requests/:id',
    notes: 'Từ chối yêu cầu và ghi nhận lý do.'
  },

  // 5. Classes & Proposals (Tìm học viên & Ứng tuyển)
  {
    feature: 'Tìm kiếm lớp học phụ huynh đăng',
    endpoint: '/api/classes',
    method: 'GET',
    status: 'LIVE_API',
    evidence: 'artifacts/frontend-local-integration/http-evidence-7800.json',
    screen: '/tutor/find-students',
    notes: 'Tìm lớp theo môn và học phí cố định. Area/radius chưa hỗ trợ.'
  },
  {
    feature: 'Xem chi tiết lớp đăng',
    endpoint: '/api/classes/{id}',
    method: 'GET',
    status: 'LIVE_API',
    evidence: 'artifacts/frontend-local-integration/http-evidence-7800.json',
    screen: '/tutor/classes/:id',
    notes: 'Xem thông tin người học, yêu cầu kiến thức và khung giờ đề xuất.'
  },
  {
    feature: 'Ứng tuyển lớp học (Gửi đề xuất)',
    endpoint: '/api/classes/{id}/applications',
    method: 'POST',
    status: 'LIVE_API',
    evidence: 'artifacts/frontend-local-integration/persistent-security-evidence.json',
    screen: '/tutor/find-students',
    notes: 'Ứng tuyển theo học phí và lịch cố định của Learner, không counter-offer.'
  },

  // 6. Lessons & Completion (Buổi dạy & Báo cáo)
  {
    feature: 'Xem lịch sử buổi dạy',
    endpoint: '/api/lessons',
    method: 'GET',
    status: 'LIVE_API',
    evidence: 'artifacts/frontend-local-integration/http-evidence-7800.json',
    screen: '/tutor/timetable',
    notes: 'Lấy danh sách buổi học sắp diễn ra và đã hoàn thành.'
  },
  {
    feature: 'Đánh dấu hoàn tất buổi dạy',
    endpoint: '/api/lessons/{id}/completion-submit',
    method: 'POST',
    status: 'LIVE_API',
    evidence: 'artifacts/frontend-local-integration/http-evidence-17168.json',
    screen: '/tutor/timetable',
    notes: 'Tutor nộp báo cáo và ảnh private để chờ Learner xác nhận. Chỉ xác nhận hợp lệ hoặc phân xử Admin mới giải ngân.'
  },

  // 7. Wallet & Earnings (Ví & Thu nhập)
  {
    feature: 'Số dư ví thử nghiệm từ Ledger',
    endpoint: '/api/wallet/me',
    method: 'GET',
    status: 'LIVE_API',
    evidence: 'artifacts/frontend-local-integration/persistent-security-evidence.json',
    screen: '/tutor/wallet',
    notes: 'Số dư user_available authoritative dạng decimal string. Escrow chưa có dữ liệu, không suy diễn.'
  },
  {
    feature: 'Lịch sử giao dịch ví',
    endpoint: '/api/wallet/me/transactions',
    method: 'GET',
    status: 'LIVE_API',
    evidence: 'artifacts/frontend-local-integration/http-evidence-7800.json',
    screen: '/tutor/wallet',
    notes: 'Bút toán posted authoritative; không suy diễn refund/payout/settlement.'
  },

  // 8. Unconnected Features / Local Simulations (Explicitly Documented)
  {
    feature: 'Cảnh báo khẩn cấp SOS 113',
    endpoint: null,
    method: 'CLIENT_SIMULATION',
    status: 'BLOCKED',
    screen: '/tutor/timetable, /safety/trip',
    notes: 'API mode khóa thao tác: chưa có endpoint SOS. Mô phỏng chỉ trong DEMO mode tường minh.'
  },
  {
    feature: 'Rút tiền qua Napas VietQR 24/7',
    endpoint: null,
    method: 'CLIENT_SIMULATION',
    status: 'BLOCKED',
    screen: '/tutor/wallet',
    notes: 'API mode khóa chi trả: thiếu chính sách/provider được duyệt. Không tạo giao dịch giả.'
  },
  {
    feature: 'Báo cáo vi phạm bài đăng',
    endpoint: null,
    method: 'CLIENT_SIMULATION',
    status: 'BLOCKED',
    screen: '/tutor/classes/:id',
    notes: 'Chưa có contract báo cáo lớp; API mode không giả tạo báo cáo hoặc kháng cáo thành công.'
  }
];

export function getConnectedCount() {
  return API_REGISTRY.filter(r => r.status === 'LIVE_API').length;
}

export function getSimulatedCount() {
  return API_REGISTRY.filter(r => r.status === 'SIMULATED').length;
}
