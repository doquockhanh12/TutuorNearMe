# S2 · C-06 và C-14 · Luồng và phục hồi nguồn

35/35 ID áp dụng S2 trên [bản dựng tích hợp](../s2-lesson-actions-20261209/build.json), gồm 32 ca luồng và ba ca E2E. Log theo ID trỏ tới lượt chạy và assertion tương ứng. Cấu hình Playwright native dùng Chromium desktop, Nest, GoTrue và PostgreSQL cô lập. [Chỉ mục 35 ID](flow-index.txt) · [E03–E04](e03-e04.txt) · [Native](flow-native.txt)

- Public đối chiếu danh mục và dữ liệu lưu trữ trên DB, giới hạn quyền ở trang chi tiết. FIND kiểm yêu cầu đồng thời và dữ liệu riêng. Hồ sơ Learner kiểm trường, địa chỉ, 503 và dữ liệu sau reload. [Public](public.txt) · [FIND](discovery-privacy.txt)
- Đăng tin kiểm trạng thái sau gửi, phiên bản, kiểm duyệt và lỗi nguồn. Offering kiểm bản nháp, lịch riêng, học phí, biên caller cũ và lưu trữ. [Đăng tin](post.txt) · [Offering](offer.txt) · [Hợp đồng native](post-offer-native.txt) · [Guard](offer-guards.txt)
- C-14 ở S2 dùng tám ca kết thúc luồng có trong checklist. Transport giữ lỗi HTTP hoặc mạng và trạng thái API. Chromium kiểm 5xx, reload, dữ liệu giữ đúng tài khoản, dữ liệu đã lưu và lỗi nguồn. Kịch bản TE-E10-03 giữ ở S6 theo kế hoạch. [Transport](transport.txt) · [Desktop và phục hồi](resilience.txt)
