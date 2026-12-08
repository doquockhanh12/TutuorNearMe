# V4.3 · quyền đọc danh mục công khai trên Website

Quyết định của chủ sản phẩm trong chat nghiệm thu S2 ngày 08/12/2026 cho phép khách lọc danh mục thật. Website yêu cầu đăng nhập hoặc đăng ký trước khi mở khu vực có chi tiết gia sư, Offering hoặc tin lớp. Các đường dẫn qua luồng Auth giữ truy vấn hoặc URL đích để tiếp tục sau bước chọn vai trò. [Đặc tả API, mục 4.1 và 4.19.1](https://docs.google.com/document/d/1h9N2kzxgzcoaf5Svmetw2VimmRqVKmqkC1hMeK1zu74/edit) · [Baseline V4.3](integration-manifest.json)

| Phạm vi | Tiêu chí nghiệm thu |
|---|---|
| `GET /api/catalog/disciplines`, `/education-levels`, `/schools`, `/skill-levels` | Khách chưa có phiên đọc được danh mục đang hoạt động. Payload chỉ chứa các trường danh mục theo hợp đồng. Lọc và phân trang trường theo các tham số đã công bố. |
| API chi tiết gia sư, Offering và tin lớp | Thiếu phiên hợp lệ trả `401`. Các kiểm tra vai trò, tài nguyên và điều kiện nghiệp vụ hiện hành tiếp tục áp dụng sau xác thực. |
| API quản trị danh mục | Thiếu phiên hợp lệ trả `401`. Phiên thiếu quyền quản trị trả `403`. |
| `/learner`, `/tutor` trên desktop | Hiện trường, môn và cấp độ từ API. Phân biệt dữ liệu trống và nguồn không khả dụng. Khi mở khu vực tìm kiếm theo vai trò, chuyển bộ lọc môn và cấp học qua Auth. |

Đính chính áp dụng cho `API-071..074`, các ca `-AUTH-RBAC` của bốn route, và `TF-PUBLIC-01/02/04`. Dùng kết quả hợp đồng API, kiểm chi tiết trả `401` và kiểm trình duyệt để chứng minh ranh giới quyền. Manifest, workbook, mẫu checklist và khóa SHA-256 của V4.3 được lưu theo phiên bản đã công bố.
