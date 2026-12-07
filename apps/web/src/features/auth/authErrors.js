export function authErrorMessage(result, operation = 'login') {
  const outcome = result.data?.passwordUpdate;
  const messages = {
    AUTH_ACCOUNT_CONTEXT_CHANGED: 'Tài khoản đang mở đã thay đổi. Vui lòng đăng nhập lại hoặc tải lại trang.',
    AUTH_SESSION_CONTRACT_INVALID: 'Không thể khôi phục phiên an toàn. Vui lòng đăng nhập lại.',
    AUTH_PROVIDER_NOT_CONFIGURED: 'Phương thức đăng nhập này chưa được cấu hình. Vui lòng dùng phương thức đã liên kết khác.',
    AUTH_PROVIDER_PROOF_INVALID: 'Không xác minh được phiên đăng nhập nhà cung cấp. Hãy bắt đầu lại từ trang đăng nhập.',
    AUTH_PROVIDER_UNAVAILABLE: 'Nhà cung cấp xác thực tạm thời không phản hồi. Vui lòng thử lại sau.',
    AUTH_PROVIDER_RESPONSE_INVALID: 'Không xác nhận được phản hồi nhà cung cấp. Vui lòng bắt đầu lại.',
    AUTH_PROVIDER_CLEANUP_UNCONFIRMED: 'Chưa thể hoàn tất phiên xác thực an toàn. Vui lòng thử lại sau.',
    AUTH_FLOW_INVALID: 'Phiên xác minh không hợp lệ. Hãy bắt đầu lại.',
    AUTH_FLOW_EXPIRED: 'Phiên xác minh đã hết hạn. Hãy bắt đầu lại.',
    AUTH_ONBOARDING_INCOMPLETE: 'Chưa thể kích hoạt. Hãy kiểm tra trạng thái eKYC, hồ sơ vai trò và hai chấp thuận.',
    AUTH_UID_PASSWORD_REQUIRED: 'Cần thiết lập mật khẩu TutorNearMe cho tài khoản trước khi chọn phương thức này.',
    AUTH_UID_PASSWORD_CONFLICT: 'Mật khẩu các hồ sơ cũ cần được hỗ trợ chuyển đổi. Vui lòng liên hệ TutorNearMe.',
    AUTH_PRIMARY_EMAIL_EXISTS: 'Email này đã tồn tại. Vui lòng chọn email khác.',
    AUTH_PRIMARY_PHONE_EXISTS: 'Số điện thoại này đã tồn tại. Vui lòng chọn số điện thoại khác.',
    ROLE_POLICY_VERSION_CHANGED: 'Tài liệu đã được cập nhật. Hãy mở lại bước điều khoản để đọc phiên bản hiện hành.',
    AUTH_PHONE_VERIFICATION_REQUIRED: 'Bạn cần xác minh số điện thoại chính trước khi kích hoạt tài khoản mới.',
    AUTH_EMAIL_VERIFICATION_REQUIRED: 'Bạn cần xác minh email chính trước khi thực hiện thao tác này.',
    AUTH_REAUTHENTICATION_REQUIRED: 'Hãy xác nhận mật khẩu của tài khoản đang mở trước khi tiếp tục.',
    AUTH_PROVIDER_REAUTH_REQUIRED: 'Hãy đăng nhập lại bằng phương thức đã liên kết trước khi thực hiện thao tác này.',
    AUTH_METHOD_NOT_LINKED: 'Phương thức đăng nhập này chưa được liên kết với tài khoản. Hãy dùng phương thức đã liên kết.',
    AUTH_FACEBOOK_SIGNUP_DISABLED: 'Facebook chỉ dùng để đăng nhập sau khi được liên kết trong Cài đặt bảo mật.',
    AUTH_ACCOUNT_ALREADY_EXISTS: 'Không thể tạo thêm tài khoản với lựa chọn này. Hãy kiểm tra tài khoản và phương thức đã liên kết.',
    AUTH_PASSWORD_POLICY: 'Mật khẩu mới phải dài từ 12 đến 128 ký tự.',
    AUTH_FLOW_UNAVAILABLE: 'Chưa thể hoàn tất xác minh lúc này. Hãy đợi và kiểm tra trạng thái trước khi thử lại.',
    OTP_PROVIDER_NOT_CONFIGURED: 'Dịch vụ gửi mã xác minh chưa được cấu hình. Vui lòng thử lại sau.',
    OTP_DELIVERY_DISABLED: 'Dịch vụ gửi mã xác minh hiện chưa sẵn sàng. Vui lòng thử lại sau.',
    AUTH_LAST_LOGIN_METHOD_REQUIRED: 'Không thể gỡ phương thức đăng nhập cuối cùng. Hãy liên kết phương thức khác trước.',
    AUTH_OPERATION_CONFLICT: 'Trạng thái xác thực đã thay đổi. Hãy tải lại và kiểm tra trước khi thử tiếp.',
    AUTH_INVALID_CREDENTIALS: 'Email hoặc mật khẩu không chính xác.',
    AUTH_ACCOUNT_UNAVAILABLE: 'Tài khoản hiện không thể đăng nhập. Vui lòng liên hệ hỗ trợ.',
    AUTH_ACCOUNT_NOT_PROVISIONED: 'Chưa thể hoàn tất hồ sơ đăng nhập. Vui lòng liên hệ hỗ trợ.',
    AUTH_ACCOUNT_LOOKUP_UNAVAILABLE: 'Không thể kiểm tra hồ sơ tài khoản lúc này. Vui lòng thử lại sau; nếu tiếp tục lỗi, hãy liên hệ hỗ trợ.',
    AUTH_SESSION_VALIDATION_UNAVAILABLE: 'Không thể xác minh phiên đăng nhập lúc này vì dịch vụ đang gián đoạn. Vui lòng thử lại sau; nếu tiếp tục lỗi, hãy liên hệ hỗ trợ.',
    AUTH_REGISTRY_UNAVAILABLE: 'Không thể kiểm tra trạng thái bảo mật phiên đăng nhập lúc này. Vui lòng thử lại sau hoặc liên hệ hỗ trợ.',
    AUTH_JWT_VERIFICATION_UNAVAILABLE: 'Dịch vụ xác minh đăng nhập tạm thời không phản hồi. Vui lòng thử lại sau.',
    AUTH_COOKIE_ESTABLISHMENT_FAILED: 'Không thể thiết lập phiên đăng nhập an toàn. Vui lòng kiểm tra cài đặt cookie của trình duyệt và thử lại.',
    AUTH_UPSTREAM_TIMEOUT: 'Dịch vụ xác thực phản hồi quá chậm. Vui lòng thử lại sau.',
    AUTH_UPSTREAM_NETWORK_ERROR: 'Không thể kết nối dịch vụ xác thực. Vui lòng thử lại sau.',
    AUTH_UPSTREAM_UNAVAILABLE: 'Dịch vụ xác thực tạm thời gián đoạn. Vui lòng thử lại sau.',
    AUTH_UPSTREAM_RESPONSE_INVALID: 'Không thể xác nhận phản hồi từ dịch vụ xác thực. Vui lòng thử lại sau.',
    AUTH_OPERATION_UNAVAILABLE: 'Hệ thống chưa thể hoàn tất yêu cầu lúc này. Vui lòng thử lại sau.',
    AUTH_LOCAL_REVOCATION_UNAVAILABLE: 'Chưa thể xác nhận việc thu hồi phiên đăng nhập. Vui lòng liên hệ hỗ trợ.',
    AUTH_SESSION_INVALID: 'Phiên đăng nhập đã hết hạn hoặc bị thu hồi. Vui lòng đăng nhập lại.',
    AUTH_RECOVERY_LINK_INVALID: 'Liên kết khôi phục đã hết hạn hoặc không còn hiệu lực. Vui lòng yêu cầu liên kết mới.',
    INVALID_NEW_PASSWORD: 'Mật khẩu mới chưa đáp ứng yêu cầu bảo mật. Hãy dùng mật khẩu khác và yêu cầu liên kết khôi phục mới.',
    AUTH_RECOVERY_CONFIG_INVALID: 'Chưa thể gửi email khôi phục do cấu hình máy chủ. Vui lòng liên hệ hỗ trợ.',
    AUTH_RECOVERY_DELIVERY_UNAVAILABLE: 'Dịch vụ gửi email đang gặp lỗi. Vui lòng kiểm tra hộp thư trước khi thử lại sau hoặc liên hệ hỗ trợ.',
    AUTH_RECOVERY_AUTH_UNAVAILABLE: 'Chưa thể xác nhận đã gửi email khôi phục. Vui lòng kiểm tra cả thư rác và đợi trước khi gửi yêu cầu khác.',
    AUTH_RECOVERY_OUTCOME_UNKNOWN: 'Yêu cầu gửi email mất nhiều thời gian hơn dự kiến. Email vẫn có thể được gửi. Hãy kiểm tra cả thư rác và đợi trước khi yêu cầu lại.',
    AUTH_RECOVERY_VERIFICATION_UNCONFIRMED: 'Chưa thể xác nhận liên kết khôi phục. Liên kết có thể đã được sử dụng; vui lòng yêu cầu liên kết mới.',
    AUTH_LOGIN_CLEANUP_UNCONFIRMED: 'Không thể hoàn tất đăng nhập an toàn lúc này. Vui lòng thử lại sau hoặc liên hệ hỗ trợ.',
    AUTH_PROFILE_LOAD_UNAVAILABLE: 'Đã xác thực nhưng chưa thể tải hồ sơ tài khoản. Vui lòng thử lại sau.',
  };
  let message;
  if (operation === 'reset' && outcome === 'confirmed') {
    message = 'Mật khẩu đã được thay đổi, nhưng chưa thể xác nhận thu hồi phiên khôi phục an toàn. Vui lòng liên hệ hỗ trợ trước khi tiếp tục.';
  } else if (operation === 'reset' && (outcome === 'unknown' || (!outcome && (
    result.status === 0 || result.status >= 500 && result.code !== 'AUTH_RECOVERY_VERIFICATION_UNCONFIRMED')))) {
    message = 'Chưa thể xác nhận kết quả đổi mật khẩu. Hãy thử đăng nhập bằng mật khẩu mới trước khi yêu cầu liên kết khác.';
  } else if (operation === 'reset' && result.code === 'AUTH_SESSION_CLEANUP_UNCONFIRMED' && ['not_started', 'rejected'].includes(outcome)) {
    message = 'Mật khẩu chưa được thay đổi, nhưng chưa thể xác nhận thu hồi phiên khôi phục. Vui lòng liên hệ hỗ trợ.';
  } else if (operation === 'reset' && result.code === 'AUTH_SESSION_INVALID') message = messages.AUTH_RECOVERY_LINK_INVALID;
  else if (messages[result.code]) message = messages[result.code];
  else if (result.status === 429) message = 'Bạn đã gửi quá nhiều yêu cầu. Vui lòng đợi một phút rồi thử lại.';
  else if (result.status === 401) message = operation === 'reset' ? messages.AUTH_RECOVERY_LINK_INVALID
    : operation === 'login' ? messages.AUTH_INVALID_CREDENTIALS : messages.AUTH_SESSION_INVALID;
  else if (result.status === 403) message = 'Không thể thực hiện yêu cầu này. Hãy tải lại trang; nếu vẫn lỗi, vui lòng liên hệ hỗ trợ.';
  else if (result.status === 400) message = 'Thông tin chưa hợp lệ. Vui lòng kiểm tra lại dữ liệu đã nhập.';
  else if (operation === 'forgot') message = messages.AUTH_RECOVERY_AUTH_UNAVAILABLE;
  else if (operation === 'reset' && ['not_started', 'rejected'].includes(outcome)) message = 'Chưa thể đổi mật khẩu lúc này. Vui lòng yêu cầu liên kết khôi phục mới sau khi lỗi hệ thống được xử lý.';
  else message = 'Không thể hoàn tất đăng nhập lúc này. Vui lòng thử lại sau.';
  return result.status >= 500 && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(result.requestId || '')
    ? `${message} Mã yêu cầu: ${result.requestId}.` : message;
}
