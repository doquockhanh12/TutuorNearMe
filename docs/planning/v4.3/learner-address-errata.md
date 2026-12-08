# V4.3 · Địa chỉ học mặc định của Learner

Ngày 08/12/2026, chủ sản phẩm chốt trả lỗi khi HERE không xác định được địa chỉ mặc định mới của Learner. Tiêu chí áp dụng cho `API-158`, `TF-LEARNER-02` và các luồng Website dùng địa chỉ này để tìm theo bán kính hoặc tạo lớp trực tiếp.

| Trường hợp | Kết quả nghiệm thu |
|---|---|
| Địa chỉ đủ tin cậy | PATCH trả 200 với `geocodingStatus=resolved`. Tọa độ được lưu vào DB theo quyền sở hữu. Website cập nhật địa chỉ, dùng địa chỉ mới khi đăng lớp hoặc gửi yêu cầu học trực tiếp. |
| Địa chỉ chưa xác định | PATCH trả 400 và `LEARNER_ADDRESS_UNRESOLVED`. Không tạo bản ghi địa chỉ, không đổi địa chỉ mặc định hoặc ghi các trường đi kèm trong cùng thao tác. Website giữ nội dung đang nhập và hiện hướng dẫn sửa địa chỉ ngay cạnh trường. |
| PATCH các trường khác | Áp dụng hợp đồng dữ liệu, phiên và quyền sở hữu tương ứng. |

Quyết định áp dụng cho cập nhật địa chỉ Learner. Bằng chứng nghiệm thu dùng HERE fixture và DB cô lập. [Manifest](integration-manifest.json) · [OpenAPI hiện hành](../../api/openapi.json)
