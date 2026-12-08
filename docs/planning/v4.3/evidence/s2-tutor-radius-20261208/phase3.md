# S2 · Nghiệm thu hồ sơ và bán kính Gia sư desktop

Run `s2-tutor-profile-1662a69-20261208` trên Chromium 1440×900, API và Website `1662a69`, PostgreSQL và GoTrue cô lập. HERE dùng fixture với địa chỉ tổng hợp. [Bản dựng](build.json)

| Mục | Kết quả |
| --- | --- |
| `API-135` | JSON và header riêng tư, đúng hồ sơ sở hữu. Khách và phiên hết hạn nhận 401. Học viên, Admin và Super Admin nhận 403. Khi nguồn trả 500 qua F5, Website hiện mã yêu cầu và có thể thử lại trên hồ sơ. |
| `API-167` | Kiểm phiên, CSRF, DTO và ngữ cảnh khác. Hai PATCH đồng thời sửa trường khác nhau giữ cả hai thay đổi. Học phí gói dạy và dữ liệu ngoài quyền không bị sửa. Website chỉ gửi trường vừa đổi, hiện lỗi tiếng Việt và giữ dữ liệu sau F5. Hợp đồng OpenAPI đã đối chiếu với metadata DTO chạy thực. |
| `TUT-01` | Ba nhóm chọn ID trường được phép từ danh mục. Nhóm Khác gửi nghề và nơi công tác thủ công. Trường đã lưu trữ không xuất hiện và bị từ chối khi gửi ID. Dữ liệu thiếu giữ nháp, báo lỗi sau thao tác lưu. |
| `TUT-02` | Số nguyên dương theo mét, giá trị sai và xóa thiết lập được kiểm qua API thật. Website đọc 7 km, sửa 12,5 km, gửi 12.500 m và giữ sau F5. Địa chỉ và hình thức lưu đúng payload, đọc lại đúng hồ sơ. Hai nơi công tác và tên đã xác minh được bảo toàn. |

Bảy ca desktop khóa SDD đạt 7/7. Kiểm quyền bổ sung đạt 3/3. Hồi quy đạt 36/36 Website, S0 và Auth/eKYC, cùng 71/71 API và OpenAPI. [Desktop](../s2-tutor-profile-20261208/profile-supplement.txt) · [Quyền](../s2-tutor-profile-20261208/roles.txt) · [Website và S0/S1](web-s0-s1.txt) · [API](api.txt) · [Schema](openapi.txt)
