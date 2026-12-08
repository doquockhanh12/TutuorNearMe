# S2 · E03 và bookmark · Khóa ca kiểm

`TE-E03-02` chạy Chromium 1440×900, Nest, GoTrue và PostgreSQL cô lập. Fixture có hai Gia sư đã xác minh với trả lời ma trận HERE cố định là 3,5 km/12 phút và 6,2 km/22 phút về cùng địa chỉ học viên. Gói chính giá `180000` VND, gói cùng môn vượt mức giá `310000` VND, một gói bản nháp. Storage giả lập trả ảnh đã băm và video WebM đóng dấu ETag. Hợp đồng đại diện cho API-119..124 và API-126..127 được kiểm bằng đúng request của ứng dụng.

Baseline Website `8e9ca53` đã cho kết quả lọc và ghi bookmark trước khi ca đỏ tại tiêu đề chứng chỉ chưa có. `s2-e03-baseline-20261208` là run cố ý đỏ trước khi media được hiển thị. [Log](e03-baseline.txt)

`TF-FIND-04` trên bản dựng `084a38e` đỏ vì dashboard không truy vấn danh sách Offering đã lưu. Fixture kỳ vọng CTA đúng `tutorId` và `offeringId`, số VND nguyên chính xác, bỏ lưu qua phiên hiện tại, kiểm tải lại và phân biệt rỗng với lỗi nguồn có mã yêu cầu. [Log](dashboard-baseline.txt)

```powershell
# Từ apps/web với S0_WEB_DIST, S1_WEB_DIST và S1_API_DIST đặt theo bản dựng đang kiểm
node node_modules/@playwright/test/cli.js test --config tests/v4/s2-live/playwright.config.mjs --grep TE-E03-02
node --test tests/v4/s2-saved-dashboard.api.test.js
```
