# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: account-scoping.spec.js >> BUG-011 newly registered tutor owns profile schedule and no canonical tutor lessons
- Location: tests\e2e\account-scoping.spec.js:21:1

# Error details

```
Error: expect(locator).toBeEnabled() failed

Locator: getByRole('button', { name: /05\/10 · 08:00–09:30/ })
Expected: enabled
Timeout: 5000ms
Error: element(s) not found

Call log:
  - Expect "toBeEnabled" getByRole('button', { name: /05\/10 · 08:00–09:30/ }) with timeout 5000ms
  - waiting for getByRole('button', { name: /05\/10 · 08:00–09:30/ })

```

```yaml
- link "Chuyển đến nội dung chính":
  - /url: "#main-content"
- banner:
  - link "TutorNearMe — trang chủ":
    - /url: /
    - text: TutorNearMe
  - navigation "Điều hướng người học":
    - link "Tìm gia sư":
      - /url: /learner/search
    - link "Lớp học":
      - /url: /learner/my-classes
    - link "Thời khóa biểu":
      - /url: /learner/schedule
    - link "Ví của tôi":
      - /url: /learner/wallet
    - link "Tin nhắn":
      - /url: /messages
  - button "Thông báo": "1"
  - link "Đăng tin tìm lớp":
    - /url: /learner/post-class
  - link "Hồ sơ Nguyễn Minh Anh":
    - /url: /learner/dashboard
    - img "Ảnh đại diện của Nguyễn Minh Anh"
  - button "Mở menu"
- main:
  - navigation "Đường dẫn":
    - link "Tìm gia sư":
      - /url: /learner/search
    - text: / Hồ sơ gia sư
  - region "Giới hạn xác minh danh tính":
    - strong: Xác minh danh tính trước khi kết nối
    - paragraph: Hồ sơ chi tiết, lịch rảnh và gửi yêu cầu trên hệ thống thật cần trạng thái xác minh từ máy chủ. Trang này chỉ là môi trường DEMO; thông tin trong trình duyệt không chứng minh danh tính.
    - text: DEMO
  - img "Ảnh đại diện của Nguyễn Mai Anh"
  - text: HỒ SƠ GIA SƯ · DEMO
  - heading "Nguyễn Mai Anh" [level=1]
  - text: Dữ liệu minh họa · chưa xác thực bởi máy chủ
  - paragraph: ĐH Khoa học Tự nhiên ·
  - text: Chưa có đánh giá
  - strong: 180.000đ / buổi
  - text: 90 phút / buổi
  - button "Lưu hồ sơ"
  - heading "Giới thiệu" [level=2]
  - paragraph
  - status:
    - strong: Chưa có video giới thiệu
    - text: Hồ sơ DEMO này chưa có nội dung video.
  - heading "Phương pháp đồng hành" [level=3]
  - paragraph
  - heading "Môn dạy & cấp độ" [level=2]
  - paragraph: Chọn ít nhất một môn và một cấp độ. Các lựa chọn tự thêm vào form gửi yêu cầu.
  - group "Môn học":
    - text: Môn học
    - button "Toán"
    - button "Vật lý"
  - group "Cấp độ *":
    - text: Cấp độ *
    - button "THCS"
  - heading "Lịch rảnh trong tuần" [level=2]
  - text: 90 phút / buổi
  - paragraph: Chọn buổi học có sẵn để thêm vào “Gửi yêu cầu học”. Có thể chọn nhiều buổi; nhấn lại để bỏ chọn.
  - button "Tuần trước"
  - strong: 5/10/2026 – 11/10/2026
  - button "Tuần sau"
  - button "Trở về hiện tại"
  - status: Gia sư chưa có buổi học khả dụng trong tuần này.
  - region "Lịch rảnh của Nguyễn Mai Anh":
    - table "Các buổi học có sẵn của Nguyễn Mai Anh":
      - caption: Các buổi học có sẵn của Nguyễn Mai Anh
      - rowgroup:
        - row "Thứ 2 05-10 Thứ 3 06-10 Thứ 4 07-10 Thứ 5 08-10 Thứ 6 09-10 Thứ 7 10-10 CN 11-10":
          - columnheader "Thứ 2 05-10"
          - columnheader "Thứ 3 06-10"
          - columnheader "Thứ 4 07-10"
          - columnheader "Thứ 5 08-10"
          - columnheader "Thứ 6 09-10"
          - columnheader "Thứ 7 10-10"
          - columnheader "CN 11-10"
      - rowgroup:
        - row "Không có buổi trống Không có buổi trống Không có buổi trống Không có buổi trống Không có buổi trống Không có buổi trống Không có buổi trống":
          - cell "Không có buổi trống"
          - cell "Không có buổi trống"
          - cell "Không có buổi trống"
          - cell "Không có buổi trống"
          - cell "Không có buổi trống"
          - cell "Không có buổi trống"
          - cell "Không có buổi trống"
  - status: Chưa chọn buổi học.
  - heading "Hình thức dạy" [level=2]
  - group "Hình thức học"
  - text: Cách vị trí của bạn 15km Bình Thạnh
  - paragraph: Có thể chọn nhiều phương án phù hợp. Địa điểm cụ thể sẽ được trao đổi khi gia sư phản hồi.
  - heading "Đánh giá gần đây" [level=2]
  - paragraph: Nhận xét minh họa cho giao diện.
  - paragraph: Chưa có đánh giá nào cho gia sư này.
  - complementary:
    - text: Học phí minh họa
    - strong: 180.000đ / buổi
    - text: 90 phút / buổi
    - heading "Gửi yêu cầu học" [level=2]
    - paragraph: Môn học, lịch và hình thức bạn chọn tự cập nhật ở đây.
    - group "Môn học *":
      - text: Môn học *
      - link "Chọn môn học trong hồ sơ":
        - /url: "#profile-subjects"
    - group "Cấp độ *":
      - text: Cấp độ *
      - link "Chọn cấp độ trong hồ sơ":
        - /url: "#profile-subjects"
    - group "Khung giờ mong muốn *":
      - text: Khung giờ mong muốn *
      - link "Chọn khung giờ mong muốn trong hồ sơ":
        - /url: "#profile-calendar"
    - group "Hình thức học *":
      - text: Hình thức học *
      - link "Chọn hình thức học trong hồ sơ":
        - /url: "#profile-location"
    - text: Mong muốn học tập *
    - textbox "Mong muốn học tập *":
      - /placeholder: Mục tiêu học, phần cần hỗ trợ và lưu ý cho gia sư...
    - text: Chọn ít nhất một môn, cấp độ, khung giờ, hình thức và nhập mục tiêu.
    - button "Gửi yêu cầu học"
    - text: Yêu cầu DEMO được lưu trong trình duyệt, chưa gửi tới API. Gửi yêu cầu thật cần xác minh danh tính bởi máy chủ; lịch đề xuất chưa phải lịch đã xác nhận.
- contentinfo:
  - link "TutorNearMe — trang chủ":
    - /url: /
    - text: TutorNearMe
  - paragraph: Kết nối đúng người. Học theo cách của bạn.
  - text: Hồ sơ và đánh giá minh họa · TutorNearMe
- complementary "Widget nhắn tin nhanh":
  - button "Mở cửa sổ trò chuyện": "1"
```

# Test source

```ts
  1  | import { test, expect } from '@playwright/test';
  2  | import { demoReferenceData } from '../../src/data/demoReferenceData.js';
  3  | import { resetDemo } from './demoHelpers.js';
  4  | import { login, logout } from './demoHelpers.js';
  5  | 
  6  | test('BUG-011 private saved tutors and requests are scoped by account ID', async ({ page }) => {
  7  |   // Synthetic ownership ID only; identity fields come from the approved fixture.
  8  |   // Setup is deterministic; no storage edits between user actions.
  9  |   await resetDemo(page, { user: { ...demoReferenceData.accounts[0], id: 'isolation-test-learner' },
  10 |     savedByAccount: { 'demo-learner': ['quoc-bao'] }, legacySaved: ['quoc-bao'] });
  11 |   await page.goto('/tutors/quoc-bao');
  12 |   await expect(page.getByRole('button', { name: 'Lưu hồ sơ', exact: true })).toHaveAttribute('aria-pressed', 'false');
  13 |   await page.goto('/learner/dashboard');
  14 |   await expect(page.locator('#saved-tutors')).toContainText('Lưu lại gia sư bạn yêu thích');
  15 |   await page.goto('/requests');
  16 |   await expect(page.locator('.flow-row')).toHaveCount(0);
  17 |   await page.goto('/requests/demo-02');
  18 |   await expect(page.getByRole('heading', { name: 'Không tìm thấy yêu cầu' })).toBeVisible();
  19 | });
  20 | 
  21 | test('BUG-011 newly registered tutor owns profile schedule and no canonical tutor lessons', async ({ page }) => {
  22 |   const source = demoReferenceData.tutorProfiles[0];
  23 |   await resetDemo(page, { user: { ...demoReferenceData.accounts[1], id: 'registered-tutor-test', fullName: source.name,
  24 |     area: source.location, subjects: source.subjects, fee: source.price, university: source.university, duration: '90' } });
  25 |   await page.goto('/tutor/dashboard');
  26 |   await expect(page.locator('#tutor-profile-summary')).toContainText('Chưa có đánh giá');
  27 |   await page.goto('/tutor/profile');
  28 |   await page.getByLabel('THCS', { exact: true }).check();
  29 |   await page.getByRole('button', { name: 'Lưu hồ sơ demo' }).click();
  30 |   await page.goto('/tutor/timetable');
  31 |   await expect(page.locator('.weekly-timeline-block.lesson')).toHaveCount(0);
  32 |   await page.getByRole('button', { name: 'Thêm lịch rảnh Thứ 2', exact: true }).click();
  33 |   await page.getByLabel('Giờ bắt đầu theo định dạng 24 giờ').fill('08:00');
  34 |   await page.getByRole('button', { name: 'Thêm vào lịch nháp' }).click();
  35 |   await page.getByRole('button', { name: 'Lưu lịch', exact: true }).click();
  36 |   await expect(page.getByRole('status').filter({ hasText: 'Đã lưu lịch rảnh' })).toBeVisible();
  37 |   await logout(page);
  38 |   await login(page, 'minhanh', '/tutors/registered-tutor-test');
  39 |   await expect(page.getByRole('heading', { name: source.name, exact: true })).toBeVisible();
  40 |   await expect(page.locator('.profile-identity')).toContainText('Chưa có đánh giá');
> 41 |   await expect(page.getByRole('button', { name: /05\/10 · 08:00–09:30/ })).toBeEnabled();
     |                                                                            ^ Error: expect(locator).toBeEnabled() failed
  42 | });
  43 | 
```