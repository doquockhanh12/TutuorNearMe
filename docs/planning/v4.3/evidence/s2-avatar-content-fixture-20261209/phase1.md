# S2 · Pha 1 bổ sung · Fixture lỗi đọc nội dung avatar

Trình duyệt desktop dùng cùng [bản dựng tích hợp](../s2-lesson-actions-20261209/build.json). Header và hồ sơ cùng đọc nội dung ảnh sau xác nhận. Fixture chỉ làm lỗi một GET khiến phần hồ sơ có thể nhận ảnh thành công trước assertion kiểm lỗi. [Baseline](baseline.txt)

Giữ lỗi 500 cho URL ảnh đến khi vùng hồ sơ hiển thị mã yêu cầu, sau đó gỡ fixture và kiểm đọc lại ảnh, giải mã kích thước và xóa. Lượt chạy lại đạt 4/4. Trình giám sát giải mã vẫn dùng Job Object Windows, với tệp tạm được đưa vào thư mục riêng của lượt kiểm. [Native](native.txt)
