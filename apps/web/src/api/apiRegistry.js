// Central registry mapping frontend capabilities to rebuildallsrouce backend endpoints.
// Authoritative OpenAPI/source inventory: docs/api/PRODUCTION_ENDPOINT_INVENTORY.md & docs/api/auth-v5.openapi.json

export const API_REGISTRY = [
  // 1. Auth V5 & Account Security
  { feature: 'Đăng nhập theo tài khoản', endpoint: '/api/auth/login', method: 'POST', status: 'LIVE_API', screen: '/login', notes: 'HttpOnly cookies + CSRF + context accountId.' },
  { feature: 'Phiên & tài khoản hiện tại', endpoint: '/api/auth/me', method: 'GET', status: 'LIVE_API', screen: '/login, /account/security', notes: 'Trả về thông tin tài khoản và phiên đang khóa context.' },
  { feature: 'Danh sách vai trò trong UID', endpoint: '/api/auth/accounts', method: 'GET', status: 'LIVE_API', screen: '/account/security', notes: 'Liệt kê các vai trò đã gắn với UID chung.' },
  { feature: 'Lịch sử cảnh cáo và hạn chế', endpoint: '/api/auth/restrictions', method: 'GET', status: 'LIVE_API', screen: '/appeals', notes: 'Chỉ đọc lịch sử của vai trò đang mở, kể cả với phiên giới hạn.' },
  { feature: 'Tạo vai trò thứ hai cùng UID', endpoint: '/api/auth/account/select/create-role', method: 'POST', status: 'LIVE_API', screen: '/auth/create-role', notes: 'Ràng buộc vào luồng chọn vai trò và yêu cầu xác thực lại. Dữ liệu nghiệp vụ quản lý theo từng vai trò.' },
  { feature: 'Chuyển đổi vai trò', endpoint: '/api/auth/account/switch', method: 'POST', status: 'LIVE_API', screen: '/account/security', notes: 'Yêu cầu xác thực lại; giữ cách ly session theo account.' },
  { feature: 'Đăng ký Onboarding Auth V5', endpoint: '/api/auth/signup', method: 'POST', status: 'LIVE_API', screen: '/register, /auth/onboarding', notes: 'Khởi tạo flow đăng ký email/SĐT.' },
  { feature: 'Xác minh flow đăng ký', endpoint: '/api/auth/signup/verify', method: 'POST', status: 'LIVE_API', screen: '/auth/callback, /auth/onboarding', notes: 'Xác minh tokenHash hoặc code gắn nonce flow.' },
  { feature: 'Gắn SĐT chính khi onboarding', endpoint: '/api/auth/signup/phone', method: 'POST', status: 'LIVE_API', screen: '/auth/onboarding', notes: 'Bắt buộc SĐT xác minh cho Learner/Tutor mới (Admin miễn trừ).' },
  { feature: 'Hoàn tất onboarding', endpoint: '/api/auth/signup/complete', method: 'POST', status: 'LIVE_API', screen: '/auth/onboarding', notes: 'Cấp phát tài khoản và phiên nguyên tử.' },
  { feature: 'Khởi tạo OAuth Google/Facebook', endpoint: '/api/auth/providers/{provider}/start', method: 'POST', status: 'LIVE_API', screen: '/login, /account/security', notes: 'Google hỗ trợ signup/login/link; Facebook chỉ linked-login.' },
  { feature: 'Callback OAuth', endpoint: '/api/auth/providers/callback', method: 'POST', status: 'LIVE_API', screen: '/auth/callback', notes: 'Ràng buộc đúng provider identity và account.' },
  { feature: 'Đồng thuận đổi liên hệ chính', endpoint: '/api/auth/primary/consent', method: 'POST', status: 'LIVE_API', screen: '/account/security', notes: 'Yêu cầu đồng thuận theo từng vai trò phụ thuộc.' },
  { feature: 'Xác minh đổi liên hệ chính', endpoint: '/api/auth/primary/verify', method: 'POST', status: 'LIVE_API', screen: '/account/security, /auth/callback', notes: 'Xác minh OTP/email cho liên hệ chính mới.' },
  { feature: 'Đổi mật khẩu theo UID', endpoint: '/api/auth/password/change', method: 'POST', status: 'LIVE_API', screen: '/account/security', notes: 'Đổi mật khẩu chung và thu hồi các phiên thuộc UID.' },
  { feature: 'Đăng xuất mọi phiên của vai trò', endpoint: '/api/auth/logout-all', method: 'POST', status: 'LIVE_API', screen: '/account/security', notes: 'Thu hồi mọi session của account hiện tại.' },

  // 2. Tutor Profile, Offerings, Credentials & Videos
  { feature: 'Xem hồ sơ gia sư', endpoint: '/api/tutors/me/profile', method: 'GET', status: 'LIVE_API', screen: '/tutor/profile', notes: 'Lấy thông tin cá nhân, tiểu sử, kinh nghiệm, địa chỉ cụ thể.' },
  { feature: 'Cập nhật hồ sơ gia sư', endpoint: '/api/tutors/me/profile', method: 'PATCH', status: 'LIVE_API', screen: '/tutor/profile', notes: 'Cập nhật tiểu sử, địa chỉ, khoảng cách di chuyển. Không chứa học phí (D-07).' },
  { feature: 'Danh sách gói môn dạy (Offerings)', endpoint: '/api/tutors/me/offerings', method: 'GET', status: 'LIVE_API', screen: '/tutor/profile', notes: 'Học phí, thời lượng và lịch đề xuất thuộc về từng Offering.' },
  { feature: 'Tạo gói môn dạy mới', endpoint: '/api/tutors/me/offerings', method: 'POST', status: 'LIVE_API', screen: '/tutor/profile, /tutor/post-class', notes: 'Tạo Offering với môn học, thời lượng, học phí/buổi (VND), lịch tuần.' },
  { feature: 'Chi tiết gói môn dạy', endpoint: '/api/tutors/me/offerings/{offeringId}', method: 'GET', status: 'LIVE_API', screen: '/tutor/profile', notes: 'Xem chi tiết và lịch đề xuất của Offering.' },
  { feature: 'Cập nhật gói môn dạy', endpoint: '/api/tutors/me/offerings/{offeringId}', method: 'PATCH', status: 'LIVE_API', screen: '/tutor/profile', notes: 'Chỉ sửa nháp; giá creator-owned bất biến.' },
  { feature: 'Công bố gói môn dạy', endpoint: '/api/tutors/me/offerings/{offeringId}/publish', method: 'POST', status: 'LIVE_API', screen: '/tutor/profile', notes: 'Công bố Offering sau khi có lịch tuần hợp lệ.' },
  { feature: 'Lưu trữ gói môn dạy', endpoint: '/api/tutors/me/offerings/{offeringId}/archive', method: 'POST', status: 'LIVE_API', screen: '/tutor/profile', notes: 'Lưu trữ gói môn dạy; giữ nguyên lịch sử.' },
  { feature: 'Báo cáo gói môn dạy đã công bố', endpoint: '/api/tutors/{tutorId}/offerings/{offeringId}/reports', method: 'POST', status: 'LIVE_API', screen: '/tutors/:id', notes: 'Gửi báo cáo theo đúng phiên bản đang công bố.' },
  { feature: 'Đọc đánh giá công khai của gia sư', endpoint: '/api/tutors/{tutorId}/reviews', method: 'GET', status: 'LIVE_API', screen: '/tutors/:id', notes: 'Nhận xét đã được duyệt từ các buổi học của gia sư.' },
  { feature: 'Đọc đánh giá của vai trò gia sư đang dùng', endpoint: '/api/tutors/me/reviews', method: 'GET', status: 'LIVE_API', screen: '/tutor/profile?view=preview', notes: 'Nhận xét đã được duyệt của chính tài khoản gia sư.' },
  { feature: 'Quản lý chứng chỉ gia sư', endpoint: '/api/tutors/me/documents', method: 'GET', status: 'LIVE_API', screen: '/tutor/profile', notes: 'Danh sách chứng chỉ cá nhân và trạng thái moderation/publication.' },
  { feature: 'Bật/tắt công bố chứng chỉ', endpoint: '/api/tutors/me/documents/{id}/publication', method: 'POST', status: 'LIVE_API', screen: '/tutor/profile', notes: 'Chỉ công bố sau khi Admin duyệt nội dung.' },
  { feature: 'Đọc chứng chỉ gia sư đã công bố', endpoint: '/api/tutors/{tutorId}/documents/{id}/content', method: 'GET', status: 'LIVE_API', screen: '/tutors/:id', notes: 'Trả bytes PNG/JPEG/PDF có kiểm tra hash và eKYC.' },
  { feature: 'Quản lý video giới thiệu gia sư', endpoint: '/api/tutors/me/videos', method: 'GET', status: 'LIVE_API', screen: '/tutor/profile', notes: 'Tối đa 10 video, kiểm tra decode/duration (≤300s) phía server.' },
  { feature: 'Bật/tắt công bố video', endpoint: '/api/tutors/me/videos/{id}/publication', method: 'POST', status: 'LIVE_API', screen: '/tutor/profile', notes: 'Chỉ công bố sau khi Admin duyệt nội dung.' },
  { feature: 'Xem lịch rảnh dùng chung', endpoint: '/api/tutors/me/availability', method: 'GET', status: 'RETIRED', screen: '/tutor/timetable', notes: 'API trả 410. Lịch đề xuất nằm trong Offering; thời khóa biểu chỉ hiển thị Lesson đã xác nhận.' },
  { feature: 'Cập nhật lịch rảnh dùng chung', endpoint: '/api/tutors/me/availability', method: 'PUT', status: 'RETIRED', screen: '/tutor/timetable', notes: 'API trả 410. Cập nhật lịch lặp riêng bằng API Offering.' },

  // 3. Class Lifecycle, Applications, Requests & Commercial Offers
  { feature: 'Tìm kiếm / danh sách lớp học', endpoint: '/api/classes', method: 'GET', status: 'LIVE_API', screen: '/learner/my-classes, /tutor/find-students', notes: 'Hỗ trợ lọc môn, cấp học, học phí, hình thức và khoảng cách HERE.' },
  { feature: 'Đăng tin tìm gia sư', endpoint: '/api/classes', method: 'POST', status: 'LIVE_API', screen: '/learner/post-class', notes: 'Learner tạo lớp với lịch tuần 4 tuần và học phí cố định bất biến.' },
  { feature: 'Chi tiết lớp học', endpoint: '/api/classes/{classId}', method: 'GET', status: 'LIVE_API', screen: '/learner/classes/:id, /tutor/classes/:id', notes: 'Xem thông tin lớp, lịch dự kiến và request liên kết.' },
  { feature: 'Sửa nội dung lớp chờ duyệt', endpoint: '/api/classes/{classId}', method: 'PATCH', status: 'LIVE_API', screen: '/learner/classes/:id', notes: 'Chỉ sửa tiêu đề/mục tiêu khi tin open, pending và chưa có quan hệ.' },
  { feature: 'Hủy tin lớp chưa ghép', endpoint: '/api/classes/{classId}', method: 'DELETE', status: 'LIVE_API', screen: '/learner/classes/:id', notes: 'Hủy mềm tin open chưa chọn ứng viên.' },
  { feature: 'Danh sách ứng tuyển của lớp', endpoint: '/api/classes/{classId}/applications', method: 'GET', status: 'LIVE_API', screen: '/learner/my-classes, /learner/classes/:id', notes: 'Phân trang hồ sơ gia sư đã ứng tuyển.' },
  { feature: 'Danh sách đơn đã ứng tuyển (Gia sư)', endpoint: '/api/tutors/me/applications', method: 'GET', status: 'LIVE_API', screen: '/tutor/find-students', notes: 'Theo dõi trạng thái đơn ứng tuyển của gia sư.' },
  { feature: 'Ứng tuyển lớp học', endpoint: '/api/classes/{classId}/applications', method: 'POST', status: 'LIVE_API', screen: '/tutor/find-students', notes: 'Ứng tuyển theo học phí và lịch cố định của Learner.' },
  { feature: 'Chấp nhận ứng viên & giữ học phí', endpoint: '/api/classes/{classId}/applications/{applicationId}/accept', method: 'POST', status: 'LIVE_API', screen: '/learner/my-classes', notes: 'Yêu cầu paymentConsent=true và xếp lịch theo batch.' },
  { feature: 'Từ chối ứng viên', endpoint: '/api/classes/{classId}/applications/{applicationId}/reject', method: 'POST', status: 'LIVE_API', screen: '/learner/my-classes', notes: 'Learner từ chối đơn ứng tuyển đang mở.' },
  { feature: 'Rút đơn ứng tuyển', endpoint: '/api/classes/{classId}/applications/{applicationId}/withdraw', method: 'POST', status: 'LIVE_API', screen: '/tutor/find-students', notes: 'Tutor rút đơn trước khi được chọn.' },
  { feature: 'Danh sách yêu cầu học', endpoint: '/api/requests', method: 'GET', status: 'LIVE_API', screen: '/requests, /tutor/requests', notes: 'Lọc theo trạng thái và tiến độ hoàn tất.' },
  { feature: 'Tạo yêu cầu học trực tiếp', endpoint: '/api/requests', method: 'POST', status: 'LIVE_API', screen: '/tutors/:id', notes: 'Chọn lịch từ Offering của gia sư.' },
  { feature: 'Giữ học phí cho yêu cầu học', endpoint: '/api/requests/{requestId}/fund', method: 'POST', status: 'LIVE_API', screen: '/requests/:id', notes: 'Pre-match tuition reservation từ số dư khả dụng.' },
  { feature: 'Chấp thuận điều kiện yêu cầu học', endpoint: '/api/requests/{requestId}/accept', method: 'POST', status: 'LIVE_API', screen: '/tutor/requests/:id', notes: 'Ghi nhận chấp thuận của gia sư và trả hạn giữ học phí.' },
  { feature: 'Từ chối yêu cầu học', endpoint: '/api/requests/{requestId}/reject', method: 'POST', status: 'LIVE_API', screen: '/tutor/requests/:id', notes: 'Gia sư từ chối yêu cầu học.' },
  { feature: 'Hủy yêu cầu học', endpoint: '/api/requests/{requestId}/cancel', method: 'POST', status: 'LIVE_API', screen: '/requests/:id', notes: 'Learner hủy yêu cầu direct đang chờ.' },
  { feature: 'Trạng thái xếp lịch micro-batch', endpoint: '/api/requests/{requestId}/scheduling', method: 'GET', status: 'LIVE_API', screen: '/requests/:id, /learner/my-classes', notes: 'Kiểm tra kết quả batch xếp lịch và kiểm tra trùng.' },
  { feature: 'Lời mời thương mại trong chat', endpoint: '/api/commercial-offers', method: 'POST', status: 'DEFERRED_V2', screen: '/messages', notes: 'Website V1 chuyển hướng sang trang theo vai trò; không gọi API lời mời.' },

  // 4. Attendance Capture (4-step), Lesson Completion, Disputes & Evaluation
  { feature: 'Danh sách buổi học', endpoint: '/api/lessons', method: 'GET', status: 'LIVE_API', screen: '/learner/schedule, /tutor/timetable', notes: 'Lấy danh sách buổi học theo tuần hoặc relationshipId.' },
  { feature: 'Bước A điểm danh: tạo capture intent', endpoint: '/api/lessons/{id}/attendance/evidence/upload-intent', method: 'POST', status: 'LIVE_API', screen: '/tutor/timetable, /tutor/classes/:id', notes: 'Cấp captureId, evidenceId và X-Capture-Nonce.' },
  { feature: 'Bước B điểm danh: tải ảnh PNG minh chứng', endpoint: '/api/lessons/{id}/evidence/{evidenceId}/content', method: 'POST', status: 'LIVE_API', screen: '/tutor/timetable, /tutor/classes/:id', notes: 'Multipart PNG với header X-Capture-Nonce.' },
  { feature: 'Bước C điểm danh: ghi nhận GPS (≤3 lần)', endpoint: '/api/lessons/{id}/attendance/gps-attempts', method: 'POST', status: 'LIVE_API', screen: '/tutor/timetable, /tutor/classes/:id', notes: 'Hỗ trợ measured, timeout, unavailable, permission_denied.' },
  { feature: 'Bước D điểm danh: chốt sự kiện check-in/out', endpoint: '/api/lessons/{id}/attendance', method: 'POST', status: 'LIVE_API', screen: '/tutor/timetable, /tutor/classes/:id', notes: 'Chốt ảnh watermark và tạo sự kiện verified/review_required.' },
  { feature: 'Trạng thái hoàn thành buổi học', endpoint: '/api/lessons/{id}/completion', method: 'GET', status: 'LIVE_API', screen: '/learner/schedule, /learner/classes/:id, /tutor/classes/:id', notes: 'Bao gồm attendance, escrow, assessment và cửa sổ 24h.' },
  { feature: 'Nộp báo cáo hoàn thành buổi dạy', endpoint: '/api/lessons/{id}/completion-submit', method: 'POST', status: 'LIVE_API', screen: '/tutor/timetable, /tutor/classes/:id', notes: 'Tutor nộp báo cáo và 1–5 ảnh minh chứng.' },
  { feature: 'Learner duyệt / phản đối hoàn thành', endpoint: '/api/lessons/{id}/completion-review', method: 'POST', status: 'LIVE_API', screen: '/learner/schedule, /learner/classes/:id', notes: 'Phê duyệt hoặc phản đối khóa escrow.' },
  { feature: 'Mở tranh chấp trong 24h sau kết thúc lớp', endpoint: '/api/lessons/{id}/disputes', method: 'POST', status: 'LIVE_API', screen: '/learner/schedule, /learner/classes/:id', notes: 'Khóa escrow chờ Admin giải quyết.' },
  { feature: 'Kháng cáo sự kiện điểm danh', endpoint: '/api/lessons/{id}/attendance/{eventId}/appeals', method: 'POST', status: 'LIVE_API', screen: '/appeals, /learner/classes/:id, /tutor/classes/:id', notes: 'Participant gửi phản hồi cho check-in/check-out.' },
  { feature: 'Kháng cáo vắng mặt (no-show)', endpoint: '/api/lessons/{id}/no-show/appeals', method: 'POST', status: 'LIVE_API', screen: '/appeals, /learner/classes/:id, /tutor/classes/:id', notes: 'Participant gửi phản hồi quyết định vắng mặt.' },
  { feature: 'Đọc đánh giá & xếp hạng lớp của gia sư', endpoint: '/api/tutor/classes/{requestId}/evaluation', method: 'GET', status: 'LIVE_API', screen: '/tutor/classes/:id, /tutor/timetable', notes: 'Hiển thị danh hiệu 4 tuần, rankProjection và hạn chế lớp mới.' },

  // 5. Wallet, PayOS & Ledger
  { feature: 'Số dư ví từ Ledger', endpoint: '/api/wallet/me', method: 'GET', status: 'LIVE_API', screen: '/learner/wallet, /tutor/wallet', notes: 'Số dư khả dụng, escrow và pending dạng decimal string.' },
  { feature: 'Lịch sử giao dịch ví', endpoint: '/api/wallet/me/transactions', method: 'GET', status: 'LIVE_API', screen: '/learner/wallet, /tutor/wallet', notes: 'Bút toán posted authoritative.' },
  { feature: 'Thu nhập gia sư', endpoint: '/api/wallet/me/earnings', method: 'GET', status: 'LIVE_API', screen: '/tutor/income', notes: 'Tổng hợp thu nhập đã ghi sổ của gia sư.' },
  { feature: 'Tạo giao dịch nạp ví PayOS / sandbox', endpoint: '/api/payments/intents', method: 'POST', status: 'LIVE_API', screen: '/learner/wallet', notes: 'Hỗ trợ nạp tiền PayOS / sandbox và theo dõi trạng thái.' },
  { feature: 'Yêu cầu rút tiền gia sư', endpoint: '/api/payout-requests', method: 'POST', status: 'LIVE_API', screen: '/tutor/wallet', notes: 'Tạo và hủy yêu cầu rút từ số dư khả dụng.' },
  { feature: 'Số dư Quỹ Vì Trẻ Em', endpoint: '/api/charity-fund/balance', method: 'GET', status: 'LIVE_API', screen: '/charity-fund', notes: 'Số dư quỹ minh bạch và thống kê đóng góp từ phí nền tảng đủ điều kiện.' },

  // 6. Appeals (Account & Issue Appeals)
  { feature: 'Danh sách sự cố đủ điều kiện kháng cáo', endpoint: '/api/appeals/issues', method: 'GET', status: 'LIVE_API', screen: '/appeals', notes: 'Sự cố nhắm vào người dùng chưa có kháng cáo đang mở.' },
  { feature: 'Danh sách & tạo kháng cáo sự cố', endpoint: '/api/appeals', method: 'POST', status: 'LIVE_API', screen: '/appeals', notes: 'Gửi giải trình 20–10.000 ký tự và 1–3 liên kết bằng chứng.' },
  { feature: 'Bổ sung phản hồi kháng cáo', endpoint: '/api/appeals/{id}/responses', method: 'POST', status: 'LIVE_API', screen: '/appeals', notes: 'Hai bên gửi phản hồi và bằng chứng bổ sung.' },

  // 7. Admin Blind Reviews, Finance Disputes & SuperAdmin
  { feature: 'Tổng quan & danh mục quản trị', endpoint: '/api/admin/dashboard', method: 'GET', status: 'LIVE_API', screen: '/admin/dashboard', notes: 'Thống kê thực tế cho Admin.' },
  { feature: 'Hàng chờ blind eKYC (claim/current/evidence/decide)', endpoint: '/api/admin/identity/reviews/current', method: 'GET', status: 'LIVE_API', screen: '/admin/identity', notes: 'Phân công mù, xác nhận xem đủ ảnh trước khi duyệt.' },
  { feature: 'Hàng chờ blind chứng chỉ gia sư (15m lease)', endpoint: '/api/admin/tutor-credentials/reviews/claim-next', method: 'POST', status: 'LIVE_API', screen: '/admin/tutors', notes: 'Duyệt nội dung tách biệt với authenticityStatus=unverified.' },
  { feature: 'Hàng chờ blind video gia sư (15m lease)', endpoint: '/api/admin/tutor-videos/reviews/claim-next', method: 'POST', status: 'LIVE_API', screen: '/admin/tutors', notes: 'Phát video Range qua backend và quyết định nội dung.' },
  { feature: 'Quản trị gia sư & người dùng', endpoint: '/api/admin/tutors', method: 'GET', status: 'LIVE_API', screen: '/admin/tutors, /admin/users', notes: 'Xem chi tiết, lịch sử và quyết định moderation/trạng thái.' },
  { feature: 'Quản trị tài chính & giải quyết tranh chấp', endpoint: '/api/admin/finance/disputes', method: 'GET', status: 'LIVE_API', screen: '/admin/finance', notes: 'Đọc sổ cái, escrow, payout và giải quyết release/refund.' },
  { feature: 'Phân xử điểm danh & đánh giá lớp (Admin)', endpoint: '/api/admin/lessons/{id}/attendance/{eventId}/decisions', method: 'POST', status: 'LIVE_API', screen: '/admin/finance', notes: 'Admin xem ảnh gốc và ghi nhận quyết định có expectedRevision.' },
  { feature: 'Quản lý Admin (Super Admin, miễn xác minh SĐT)', endpoint: '/api/super-admin/admins', method: 'POST', status: 'LIVE_API', screen: '/super-admin', notes: 'Super Admin tạo/khóa/mở khóa Admin bằng email + mật khẩu ban đầu.' },

  // 8. Unconnected Features / Explicit Boundaries
  { feature: 'Cảnh báo khẩn cấp SOS 113', endpoint: null, method: 'CLIENT_SIMULATION', status: 'BLOCKED', screen: '/safety/trip', notes: 'API mode khóa thao tác: chưa có endpoint SOS. Mô phỏng chỉ trong DEMO mode tường minh.' },
  { feature: 'Báo cáo vi phạm bài đăng lớp', endpoint: '/api/classes/{classId}/reports', method: 'POST', status: 'LIVE_API', screen: '/tutor/find-students, /learner/classes/:id', notes: 'Gửi báo cáo vi phạm bài đăng lớp lên hàng chờ kiểm duyệt Admin.' },
];

export function getConnectedCount() {
  return API_REGISTRY.filter(r => r.status === 'LIVE_API').length;
}

export function getSimulatedCount() {
  return API_REGISTRY.filter(r => r.status === 'SIMULATED').length;
}
