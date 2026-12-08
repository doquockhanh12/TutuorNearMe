# S2 · Nghiệm thu E03 và hồ sơ gia sư trên desktop

Bản dựng trình duyệt lấy từ commit `4cef5dc8d1a561f21a05fa7f681d4ab10937bdb2`. API lấy từ `084a38e8b8dba8694a5e9a29c1cd38eea844f9ca`. So sánh hai commit cho thấy source API, OpenAPI và các migration giống nhau. Mỗi run dùng Chromium 1440×900. Ca xuyên tầng dùng Nest, GoTrue và PostgreSQL trên loopback, HERE và Supabase Storage dùng fixture tổng hợp. [Bản dựng và SHA-256](build.json)

| Run ID | Kết quả |
|---|---|
| `s2-e03-live-4cef5dc-20261208` | 1/1 `TE-E03-02`. Lọc môn, cấp học, học phí và bán kính HERE 5 km. Kết quả chỉ có Offering hợp lệ cách 3,5 km, thời gian 12 phút. Bản nháp và video chưa công bố trả `404`. Chứng chỉ mở qua API cùng nguồn, video trả `206` và trình duyệt giải mã thành công. DTO từ chối trường học phí ngoài hợp đồng, Postgres lưu yêu cầu hợp lệ với giá `180000` VND và trạng thái `pending`. [Log](e03.txt) |
| `s2-e03-http-4cef5dc-20261208` | 95/95. Ca HTTP chức năng, vai trò, phân trang, query, ngữ cảnh tài khoản và phạm vi định danh cho discovery, Offering, bookmark và media. [Log theo ca](http-cases.txt) |
| `s2-discovery-desktop-4cef5dc-20261208` | 21/21. Race phản hồi tìm kiếm, bookmark qua tìm kiếm và hồ sơ, media, kiểm rỗng và lỗi nguồn, và hồi quy Public/S0. Dashboard dùng `GET /api/users/me/saved-offerings`, giữ đúng Offering và đọc lại sau khi bỏ lưu. [Log](desktop.txt) |
| `s2-bookmarks-http-4cef5dc-20261208` | 22/22. Hợp đồng danh sách và ghi bookmark theo tài khoản, quyền sở hữu, điều kiện biên và định danh tài nguyên. [Log theo ca](bookmarks-http.txt) |
| `s2-discovery-regression-4cef5dc-20261208` | 199/199 kiểm tra API chịu ảnh hưởng và 18/18 ca cổng S0, OpenAPI và `LGC-06` trên cùng source API. [API](regression.txt) · [Cổng](gates.txt) |

`API-119`, `120`, `124` dùng ca xác thực, phân trang và đối chiếu phạm vi trong `discovery-phase2.http.spec.ts` và `offering-detail.http.spec.ts`. `API-121` trả `410 SHARED_AVAILABILITY_RETIRED` cho truy vấn hợp lệ. Web E03 không gọi availability cũ. `API-122`, `123`, `126`, `127` dùng ca có ID trong `s2-media.v4.spec.ts` và xác nhận từ browser qua API thật. `API-144` dùng `saved-offerings.http.spec.ts` và request bookmark phát sinh tại hai màn hình trong E03. Bằng chứng của nhóm này chưa đóng luồng FIND hoặc MEDIA vì còn API và ca liên màn hình phải kiểm. [Đặc tả API](https://docs.google.com/document/d/1h9N2kzxgzcoaf5Svmetw2VimmRqVKmqkC1hMeK1zu74/edit)
