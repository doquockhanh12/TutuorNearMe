# Task và checkpoint

Baseline, revision và giới hạn ghi dùng chung nằm trong BASELINE.md. Mỗi checkpoint C2 chờ QA đối chiếu đúng diff trước lần ghi nghiệp vụ tiếp theo.

| Task | Đầu vào và điểm giao | Owner / reviewer | Phạm vi và tiêu chí |
|---|---|---|---|
| STG-IDENT | API 4.15, 4.19 và kiểm thử ở mục 12 | Terra / Sol QA-SPEC + Astra | Dùng Auth provider của Staging cho 2 danh tính mới. Kiểm chứng login, quan hệ với account theo role, rồi quyền qua HTTP. Credentials chỉ trong kho cục bộ được bảo vệ. Tách thiếu OTP/eKYC khỏi kết quả provider. |
| OCC-01, OCC-03 | API 4.19.1, 4.19.5, 4.1 và vòng đời A, 3.1, 5.2 | Sol / Sol QA-SPEC | `apps/api/src/catalog` và migration riêng. School UUID, phân loại, khả năng chọn, lưu nguồn chính thức, revision, audit, bảo toàn tham chiếu và quyền Admin. C0/C1 trước storage/GET. |
| PAY-QUOTE | API 4.13.2–3, 4.14 và quyết định về số lẻ | Astra / Sol QA-SPEC | DTO/controller payout, logic quote và test. Tách đồng nguyên và phần lẻ chính xác. Thiếu lựa chọn phải hỏi. Không ghi quỹ nếu không có đồng ý. C1 riêng trước khi thay đổi cách lưu tiền, đăng sổ hoặc adapter. |
| G2–G10 | TRACEABILITY, các điểm giao và ma trận 5.2 | Astra điều phối / QA-SPEC + QA-VERIFY | Đối chiếu theo vòng đời, giữ trạng thái chưa xác minh cho tới khi có test phù hợp trên bản tích hợp. |

Quyền áp dụng migration lên Staging thuộc một đầu mối Astra. Theo chỉ thị ngày 27/11, kết nối DB kiểm thử trực tiếp tới đúng Supabase Staging, chạy HTTP qua API local, dùng fixture riêng theo lượt. Không khởi động Docker hoặc reset database Staging để giả lập replay sạch.
