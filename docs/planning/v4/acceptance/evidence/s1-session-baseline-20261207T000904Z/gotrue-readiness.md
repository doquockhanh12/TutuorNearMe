# Kiểm tra GoTrue cô lập cho S1

Chạy từ gốc repo trên Windows. Lệnh thoát mã `0`.

```powershell
node tmp/s1-gotrue-profile/bootstrap.mjs
```

```json
{
  "version": "v2.197.0",
  "migrationCount": 210,
  "runtimeRole": "tnm_backend",
  "otpStatus": "verified",
  "authSessions": 1
}
```

PostgreSQL 17.12 khởi tạo cụm mới trên `127.0.0.1`. GoTrue chạy migration Auth trước 210 migration của repo, áp dụng hai ngoại lệ dữ liệu Staging lịch sử đã dùng ở S0. Profile xác minh `tnm_backend` có `NOSUPERUSER` và `NOBYPASSRLS`. GoTrue phát và xác minh OTP cho số tổng hợp được cho phép, tạo phiên thật có bản ghi tương ứng trong registry. Bộ phát SMS của profile chỉ xử lý OTP fixture. Thông tin đăng nhập và khóa ký tạm thời được giữ trong bộ nhớ, cụm test được dừng sau khi chạy.

## Định danh bản chạy

| Thành phần | Giá trị |
|---|---|
| GoTrue upstream commit | `4eee58f296d9698a1c2c0ae14d7a0b379c7622d3` |
| SHA-256 của `tmp/s1-auth-portable/windows-listener.patch` | `cc625411c3a0becc6b0d76e54a1aa1eb84efe0fd425de4dd363708658ba1426a` |
| SHA-256 của `tmp/s1-auth-portable/auth-v2.197.0.exe` | `8c6a56c4b714e6b50b2d66c320c8c0093398debcf1716dfdc1bb1ba5a7dbb57a` |
| SHA-256 của `tmp/s1-gotrue-profile/bootstrap.mjs` | `e9508bd94f1cab004aed1f525197a54a9c57e0435f3183b3b6ed5781f26649a6` |

Patch Windows thay phần thiết lập socket Unix bằng cấu hình listener mặc định. Các tệp trong `tmp/` thuộc môi trường test cục bộ và cần được đặt sẵn khi tái chạy trên checkout khác.

Kết quả trên chứng minh GoTrue, PostgreSQL, OTP fixture và registry sẵn sàng cho chạy tích hợp. E01 vẫn cần bằng chứng qua Nest và Website cho các nhánh signup/activate, OAuth fixture, chấp thuận và trạng thái eKYC. E02 vẫn cần bằng chứng trình duyệt cho chuyển context, refresh/CSRF, SSE và thu hồi phiên.
