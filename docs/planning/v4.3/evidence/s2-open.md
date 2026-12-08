# Quyết định và mục cần xử lý trong S2

| Mục | Trạng thái | Nguồn và tác động | Công việc độc lập |
|---|---|---|---|
| Quyền đọc danh mục | ĐÃ CHỐT 08/12/2026 | Chủ sản phẩm xác nhận danh mục thật cho khách, còn API chi tiết yêu cầu phiên. Áp dụng cho `TF-PUBLIC-01/02/04` và tiêu chí quyền của `API-071..074`. [Đính chính V4.3](../public-catalog-errata.md) | Kiểm hợp đồng danh mục, các đường dẫn Auth, Quỹ Trẻ Em và các trang công khai. |
| Hướng dẫn `domain-flow-audit` | ĐÃ CHỐT 08/12/2026 | File skill ở đường dẫn ghi trong `AGENTS.md` không có trên máy hiện tại. Chủ sản phẩm cho phép áp dụng trực tiếp `DF-01`–`DF-06` trong `AGENTS.md` khi nghiệm thu desktop. Duyệt toàn bộ lớp và buổi hiện với fixture, đối chiếu trạng thái, lịch, hoàn tất, đánh giá, các thao tác và số đếm xuyên màn hình. | `TE-E04-02` kiểm tin Open, quyền sửa và hủy. Các ca DF liên quan dùng cả Website API và fixture DEMO riêng theo yêu cầu từng ca. |
| Lưu gia sư và lưu Offering | ĐÃ CHỐT 08/12/2026 | Chủ sản phẩm giữ ba API `/api/users/me/saved-tutors` cho tương thích và yêu cầu trace Website có 0 lượt gọi đến các API này. Áp dụng cho ca Web của `API-011`, `API-145` và `API-301`. [Đính chính V4.3](../bookmark-errata.md) | Kiểm hợp đồng tương thích của backend, replay của bookmark Offering và đồng bộ tìm kiếm, chi tiết, dashboard. |
