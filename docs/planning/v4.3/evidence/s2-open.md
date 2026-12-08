# Quyết định và mục cần xử lý trong S2

| Mục | Trạng thái | Nguồn và tác động | Công việc độc lập |
|---|---|---|---|
| Quyền đọc danh mục | ĐÃ CHỐT 08/12/2026 | Chủ sản phẩm xác nhận danh mục thật cho khách, còn API chi tiết yêu cầu phiên. Áp dụng cho `TF-PUBLIC-01/02/04` và tiêu chí quyền của `API-071..074`. [Đính chính V4.3](../public-catalog-errata.md) | Kiểm hợp đồng danh mục, các đường dẫn Auth, Quỹ Trẻ Em và các trang công khai. |
| Hướng dẫn `domain-flow-audit` | OPEN | `AGENTS.md` yêu cầu đọc `C:\Users\dquoc\.gemini\config\skills\domain-flow-audit\SKILL.md` khi rà soát luồng Lớp của tôi, Chi tiết lớp và Thời khóa biểu. Đường dẫn không có trên máy hiện tại. Cần đường dẫn thay thế hoặc quyết định của chủ sản phẩm về áp dụng trực tiếp DF-01..06 để khép kiểm tra Desktop `TE-E04-02` và các mục UI chung luồng. | Hợp đồng HTTP, nghiệp vụ ngoài luồng nhiều màn hình và các kiểm tra desktop độc lập. |
| Lưu gia sư và lưu Offering | ĐÃ CHỐT 08/12/2026 | Chủ sản phẩm giữ ba API `/api/users/me/saved-tutors` cho tương thích và yêu cầu trace Website có 0 lượt gọi đến các API này. Áp dụng cho ca Web của `API-011`, `API-145` và `API-301`. [Đính chính V4.3](../bookmark-errata.md) | Kiểm hợp đồng tương thích của backend, replay của bookmark Offering và đồng bộ tìm kiếm, chi tiết, dashboard. |
