# Checklist nghiệm thu Website V4.2

Bộ V4.2 đã chốt gồm plan Markdown và Word, testcase Excel, manifest, bộ sinh và bộ kiểm tra baseline. [Khóa SHA-256](../v4.2-baseline.lock.json) xác định chính xác các file của bản chốt. Trên máy Windows, các file này và file khóa có thuộc tính ReadOnly. Checklist và danh sách phê duyệt test SDD vẫn ghi được để QA cập nhật tiến độ và đăng ký spec mới.

## Tiến độ và tra cứu

[Checklist JSON](checklist-v4.2.json) giữ cờ `done` của từng giai đoạn và từng mục con. Mỗi mục có ID, tiêu chí `acceptance`, danh sách ca bắt buộc `tests` và bằng chứng `evidence`. Trạng thái bàn giao ban đầu là `false` và `null` cho toàn bộ.

| Giai đoạn | Phạm vi theo dõi |
|---|---|
| S0 | Baseline, API contract, công cụ test, transport và readiness E12 |
| S1 | Phiên, đăng ký, phương thức xác thực, chính sách, định danh và SSE |
| S2 | Khám phá, hồ sơ, tin lớp, Offering, media, ứng tuyển và consent |
| S3 | Ghép lịch sau BIND, điểm danh, bài tập, hoàn thành và E03 đầy đủ |
| S4 | Ledger, escrow, nạp mô phỏng, rút, rank, Rewards và số dư quỹ |
| S5 | Báo vắng, chấm dứt, gia hạn, kháng cáo và E07 đầy đủ |
| S6 | Admin, SuperAdmin, FilePolicy, ma trận Website, E2E và rollback |

Chạy từ gốc repo.

```powershell
node docs/planning/v4/acceptance/track-v4.2.mjs
node docs/planning/v4/acceptance/track-v4.2.mjs --list S3
node docs/planning/v4/acceptance/track-v4.2.mjs --list S4/API-306
```

Mỗi API thuộc lát ghi trong manifest, kể cả route chỉ cần kiểm ranh giới 404/410 hoặc không phát sinh lời gọi từ Web. `TUT-22` được lưu ở mục loại trừ. Các tuyến và cổng dùng ID sẵn có trong manifest để ghi kết quả. `S0-CONTRACT`, `SDD-LOCK`, `V4-ARTIFACTS` lần lượt là kết quả chạy gate S0, kiểm khóa SDD và kiểm bộ tài liệu.

## Ghi mục đã đạt

1. Chạy mọi ca trong `tests` của mục. Lưu log/trace, run ID, bản build, fixture hoặc profile cần để đối chiếu. Giữ mục `false` nếu còn ca lỗi, bị skip hoặc chưa có kết quả.
2. Lưu kết quả test dưới dạng JSON có các trường `runId`, `build`, `status`, `tests`. Mỗi ID trong object `tests` nhận kết quả từ log chạy thực tế. Ví dụ, một run đạt có `status: "PASS"` và các ID ghi `"PASS"`. Gắn log gốc vào hồ sơ nghiệm thu để đối chiếu.
3. Lưu file bằng chứng của mục với `accepted: true` sau khi đã đối chiếu tiêu chí. Điền `build`, `criteria` là đường dẫn tới biên bản xác nhận, và `reports` là danh sách đường dẫn JSON kết quả. Đường dẫn tính từ gốc repo. Dùng lệnh dưới đây để ghi cờ sau khi trình kiểm tra xác minh bằng chứng và đủ ID PASS trên cùng bản build.

```powershell
node docs/planning/v4/acceptance/track-v4.2.mjs --complete S4/API-306 artifacts/acceptance/api-306-evidence.json
```

Đóng cả lát bằng `--complete S4 <file-bằng-chứng>`. Biên bản xác nhận điều kiện vào/ra nằm ở `criteria`. Tất cả mục con phải đạt trên build ghi trong biên bản và các lát phụ thuộc phải hoàn thành. Báo cáo test được kiểm tra ở từng mục con.
