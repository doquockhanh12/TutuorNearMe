# S2 · Pha 3 · Theo dõi yêu cầu trực tiếp

Cặp Nest và Website dựng từ nguồn triển khai `be86939`. Chromium desktop 1440×900 cùng PostgreSQL và GoTrue cô lập. Native đạt 13/13, gồm ca đã khóa của `LRN-23`, tiền giữ và hoàn trên sổ cái thử. API và OpenAPI đạt 40/40. Desktop chạy hợp đồng nguồn và hồi quy đạt 14/14. [Bản dựng](build.json) · [Native](native.txt) · [API](api.txt) · [Desktop](desktop.txt)

- Hai Offering của cùng Gia sư được phân biệt theo tên, ID, liên kết hồ sơ và lịch. Chi tiết yêu cầu đọc đúng thông tin và còn nguyên sau F5.
- Trạng thái chờ, từ chối, trùng lịch, hết hạn và đã ghép có nhãn riêng. Nhóm kết thúc lấy đúng trạng thái cuối và các yêu cầu đã hoàn tất. API lọc trước khi phân trang trong quyền người tham gia. Bộ lọc hoàn tất trước đây vẫn được kiểm hồi quy.
- Ca native chạy yêu cầu không xếp được lịch có hoàn khoản giữ. Ca đã ghép giữ đúng bốn buổi. Các ca gửi yêu cầu, giữ phí, hủy và phục hồi khi lỗi nguồn đều chạy trên cùng cặp bản dựng.
