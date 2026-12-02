# Mạch

Mạch là ứng dụng nhắn tin chạy bằng Django và SQLite. Hãy chạy các lệnh từ thư mục này.

## Chạy cục bộ

Cần Python 3.12 trở lên. Ví dụ PowerShell dùng Python 3.14.

```powershell
py -3.14 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe manage.py migrate
.\.venv\Scripts\python.exe manage.py runserver
```

Mở [Mạch](http://127.0.0.1:8000/) và tạo tài khoản bằng địa chỉ email. Để thử nhắn tin giữa hai người, tạo tài khoản thứ hai trong một cửa sổ trình duyệt riêng tư, rồi dùng email của tài khoản đó để bắt đầu hội thoại.

## Đặt lại mật khẩu

Theo mặc định, Django ghi thư chứa liên kết đặt lại mật khẩu vào console chạy ứng dụng. Liên kết có hiệu lực trong một giờ.

Nếu cần gửi thư qua SMTP, đặt `THREADLINE_SMTP_HOST`, `THREADLINE_SMTP_USER`, `THREADLINE_SMTP_PASSWORD` và `THREADLINE_FROM_EMAIL` trong môi trường chạy. Cổng và STARTTLS mặc định lần lượt là `587` và bật. Để thay đổi, đặt `THREADLINE_SMTP_PORT` và `THREADLINE_SMTP_TLS` (`1` hoặc `0`).

## Dữ liệu và kiểm thử

Dữ liệu cục bộ nằm trong `db.sqlite3` và tệp đính kèm trong `uploads/`. Có thể chỉ định đường dẫn bằng `THREADLINE_SQLITE_PATH` và `MESSAGE_UPLOAD_ROOT`. Tệp đính kèm được phục vụ qua kiểm tra quyền của ứng dụng. Mỗi tin nhắn hỗ trợ tối đa 5 tệp, 10 MiB mỗi tệp và 25 MiB tổng cộng.

```powershell
.\.venv\Scripts\python.exe manage.py check
.\.venv\Scripts\python.exe manage.py test
```
