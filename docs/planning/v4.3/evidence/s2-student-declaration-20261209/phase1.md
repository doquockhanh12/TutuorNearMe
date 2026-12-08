# S2 · Pha 1 · Khai báo Học viên theo từng tin

Hai ca đỏ trên bản dựng `3bb6e3f` với Chromium 1440×900, PostgreSQL và GoTrue cô lập. API từ chối trường khai báo theo tin với 400. Form không hiển thị tên pháp lý đã xác minh của người đăng ký. [Bản dựng](../s2-cross-avatar-20261208/build.json) · [Baseline](baseline.txt)

Điều 4.1 và 4.19 quy định tên pháp lý của người đăng ký lấy từ eKYC, Học viên thực tế có thể khác, và dữ liệu khai báo được chỉnh trước khi chấp thuận. Ca kiểm trường đang hoạt động đúng cấp, chặn khai báo sai và giới hạn nội dung tiểu học, giữ nguyên hồ sơ mặc định, lưu hai khai báo riêng, kiểm replay, và loại dữ liệu cá nhân khỏi kết quả công khai. [Đặc tả API](https://docs.google.com/document/d/1h9N2kzxgzcoaf5Svmetw2VimmRqVKmqkC1hMeK1zu74/edit)
