# S3 · Nghiệm thu desktop V4.3 trên V18

Website đóng gói từ `d899830`. Backend và migrations có cùng hash với bản đã xác minh API. Hai bản Website API và dùng thử được định danh riêng. PostgreSQL, GoTrue, Storage, ảnh, vị trí, phiên và tiền trong test đều cô lập và dùng dữ liệu tổng hợp. [Bản dựng](build.json)

| Phạm vi | Kết quả |
| --- | --- |
| Hợp đồng và quyền | 34 API, 179 ID C-03/C-04 và 67 ID C-07. [Hợp đồng](api.md) · [Quyền](security.md) |
| Luồng | 31 ID luồng và E2E, bốn tuyến desktop, 45 ca Legacy. [Luồng tích hợp](flow.md) · [Đối chiếu desktop](domain.md) · [Legacy](legacy.md) |
| E03–E05 | E03 tất cả ca đạt sau lượt chạy lại riêng, Offering 1/1. E04 kiểm đúng lịch đã ghép và khoản giữ. E05 kiểm điểm danh, nhóm buổi, bài tập, xác nhận hai kiểu lớp và đối chiếu đánh giá. [E03](e03.md) · [E04–E05](flow.md) |
| Hồi quy | 25 ca API lịch, UI, hợp đồng S0 và LGC. E01–E02 đạt 10/10, E04 thuộc S2 đạt 4/4. [S0 và lịch](calendar-integration.txt) · [E01–E02](s1-e01-e02.txt) · [E04](s2-e04.txt) |
| SDD | 212 tệp khóa. Bộ kiểm SQL điểm danh và dữ liệu cũ đạt 51/51; SQL bài tập và cửa sổ hoàn thành đạt 29/29. [Khóa đề](sdd-phase1.md) · [Khóa SDD](sdd.txt) · [SQL nhóm](attendance-sql.txt) · [SQL bài tập](homework-completion-lf.txt) |

Ca lưu trữ Offering gặp 403 khi chạy trọn bộ và đạt khi chạy riêng cùng bản dựng. Các lượt điểm danh, đánh giá đồng thời và chế độ dùng thử lưu riêng kết quả đầu và kết quả đạt sau khi chạy lại. Ca đánh giá đồng thời từng hết thời gian giao dịch trong lượt nhóm; ca chính thức chạy riêng ghi đúng một đánh giá và trả cùng biên nhận. [E03](e03.md) · [Kết quả chạy lại](flow.md)
