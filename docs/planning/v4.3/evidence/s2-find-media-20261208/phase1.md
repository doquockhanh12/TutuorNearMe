# S2 · Tìm gia sư, hồ sơ và trang chủ · Pha 1

Source baseline `1cf5208`, browser build `8e9ca53` từ đợt nghiệm thu Public. Chromium 1440×900. Hồ sơ, các byte ảnh và video được tạo cho test. API HTTP chạy Nest guards và DTO với adapter cô lập. [Bản dựng baseline](../s2-public-20261208/build.json)

| Run ID | Kết quả | Sai khác quan sát |
|---|---|---|
| `s2-find-media-p1-http-20261208` | 37 PASS | Route media qua Auth, phạm vi, CSRF, projection và 206 làm việc với adapter tổng hợp. Ca này xác nhận ranh giới HTTP. |
| `s2-find-media-p1-desktop-20261208` | 4 FAIL | Trang tìm kiếm hiện `API local` và `TEST MONEY`. Hồ sơ chi tiết không đọc chứng chỉ/video đã công bố và không hiển thị lỗi nguồn media. Trang chủ API vẫn hiện số liệu minh họa và biểu mẫu tư vấn chỉ ghi trạng thái trong trình duyệt. |

Ca tìm kiếm điều khiển thứ tự phản hồi bằng hai tín hiệu fixture. Ca media mở chi tiết đã xác minh, kiểm hiển thị riêng kiểm duyệt nội dung và tính xác thực, truy cập ảnh với ngữ cảnh tài khoản và phát đúng phản hồi `206`. Khi hồ sơ trả `403`, trình duyệt phải dừng trước dữ liệu media. Khi nguồn video trả `503`, trang báo lỗi nguồn có mã tra cứu.

Trang chủ API chuyển khu vực tư vấn đến Trung tâm Trợ giúp hiện hành. Phạm vi thay đổi chỉ có nội dung Website và tiếp nối nguồn trợ giúp hiện có. [Trích kết quả baseline](baseline.txt)

Chạy lại ca phát video với fixture WebM VP8 dài ba khung 32×32, SHA-256 `f1c7191c25dabab6ca5a2a1a9f318def0fb46c785ceef4c6671be9dc0b6c0f22`. `MediaRecorder` trước đó đôi lúc chỉ tạo 110 byte phần đầu tệp trên Chromium headless. Fixture cố định được kiểm giải mã, giữ nguyên kiểm tra request ngữ cảnh và phản hồi `206`. Run `s2-video-fixture-baseline-20261208` vẫn đỏ đúng chỗ chưa có khu vực chứng chỉ. [Kết quả chạy lại](video-fixture-baseline.txt)
