# S2 · Khóa ca bookmark Offering và API tương thích

Baseline `8212ac1` dùng Website API desktop 1440×900 và Nest, GoTrue, PostgreSQL cô lập. Fixture có hai Learner độc lập, hai Tutor, hai Offering hoạt động cùng Tutor và một Offering nháp. Biên `from` và `to` của ca hợp lệ cách clock PostgreSQL của fixture một ngày mỗi phía. [Bản dựng](../s2-selection-20261208/build.json) · [Tiêu chí đã chốt](../../bookmark-errata.md)

| Run ID | Kết quả baseline |
|---|---|
| `s2-bookmark-web-baseline-8212ac1-20261208` | Ca `TE-E03-02` PASS. Tìm kiếm lưu đúng Offering, hồ sơ mở riêng hai Offering, dashboard phản ánh sau tải lại và bỏ lưu. Trace có một PUT, một DELETE tới Offering, cùng 0 request tới lưu gia sư cũ. [Trích log ca](web-baseline.txt) |
| `s2-bookmark-http-baseline-8212ac1-20261208` | 1/1 ca tích hợp với 8 bước PASS. GET lọc, phân trang, kiểm dữ liệu công khai và vai trò. Bốn thao tác ghi kiểm phiên, CSRF, DTO, lệch ngữ cảnh, song song, replay và hai tài khoản. Ledger giữ nguyên. [Log](http-baseline.txt) |

Các ca đủ điều kiện đều đã xanh trên nguồn hiện hành. Fixture lấy lại CSRF theo nhóm kiểm tra để giữ đúng ngữ cảnh sau đăng nhập và tôn trọng giới hạn phiên. Ca biên kiểm cả khoảng hợp lệ và khoảng quá 366 ngày.
