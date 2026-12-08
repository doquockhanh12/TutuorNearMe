# S2 · Pha 1 · Hồ sơ Gia sư desktop

Chromium 1440×900, GoTrue và PostgreSQL loopback trên bản dựng `e1bcd90`. Ca hợp đồng API thật đạt. Bốn ca Website đỏ có chủ đích vì mất mã yêu cầu khi đọc hồ sơ, trả lỗi kỹ thuật khi lưu, nạp sai nghề đã lưu và không bắt trường danh mục ở ba nghề cố định. Kỳ vọng dùng đúng trường đã chỉnh, giữ UID/eKYC, phân biệt lỗi và cập nhật nghề theo dữ liệu chuẩn. [Bản dựng](../s2-integrated-desktop-20261208/build.json) · [Đặc tả §4.19.1](https://docs.google.com/document/d/1h9N2kzxgzcoaf5Svmetw2VimmRqVKmqkC1hMeK1zu74/edit) · [Baseline 1 PASS, 4 FAIL](baseline.txt)

Lượt bổ sung giữ lỗi 500 trong suốt lần F5 vì màn hình hồ sơ và bộ khởi tạo phiên đều đọc cùng endpoint. Dỡ fixture trong `finally` để ca khác đọc dữ liệu thật, rồi thử lại từ màn hình. Kiểm nghề Khác dùng locator textbox để tách khỏi tên của nhóm radio. Lượt chạy đạt một ca nghề và đỏ đúng ca lỗi hồ sơ. [Log bổ sung](outage-baseline.txt)

Bổ sung ca API từ chối Admin, Super Admin và phiên hết hạn. Bổ sung trường đã lưu trữ trong danh mục cùng hai nơi công tác hiện tại của Gia sư. Trường đã lưu trữ không có trong kết quả và PATCH từ chối ID. Khi lưu địa chỉ, hình thức và bán kính, hồ sơ giữ cả hai nơi công tác. [Log HTTP 3/3](roles.txt) · [Log desktop 7/7](profile-supplement.txt)
