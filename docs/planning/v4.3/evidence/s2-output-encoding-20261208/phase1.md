# S2 · Khóa đề kiểm mã hóa đầu ra

Run `s2-output-encoding-before-489da7a-20261208` chạy trên Website API của `489da7a` với Chromium desktop 1440×900. API browser trả fixture tổng hợp cùng origin để kiểm chính xác đầu vào của các màn hình. Mỗi chuỗi chứa thẻ đánh dấu trơ và ký tự đặc biệt. [Tiêu chí đã chốt](../../output-encoding-errata.md) · [Bản dựng](../s2-post-contract-20261208/build.json)

Kết quả 5/5 PASS ngay trên baseline. Tiểu sử Tutor, tiêu đề tin lớp và nhận xét bài tập hiển thị nguyên văn sau F5. Kháng cáo hiển thị nguyên văn phần đã lưu và giữ nguyên giá trị điền từ liên kết. Admin đọc lại tiêu đề và nội dung từ API chi tiết. Mọi màn có 0 phần tử DOM từ thẻ đánh dấu. [Log baseline](baseline.txt)
