# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: timetable-history.spec.js >> INCOME-002 completed legacy Lesson explains its fee and accounting month without appearing in the wrong month
- Location: tests\e2e\timetable-history.spec.js:92:1

# Error details

```
Test timeout of 60000ms exceeded.
```

```
Error: locator.click: Test timeout of 60000ms exceeded.
Call log:
  - waiting for getByRole('link', { name: 'Thu nhập', exact: true })

```

# Page snapshot

```yaml
- generic [ref=e2]:
  - generic [ref=e3]:
    - banner [ref=e4]:
      - generic [ref=e5]:
        - generic [ref=e6]:
          - link "TutorNearMe Cổng Gia Sư" [ref=e7] [cursor=pointer]:
            - /url: /tutor/dashboard
            - generic [ref=e12]:
              - generic [ref=e13]: TutorNearMe
              - generic [ref=e14]: Cổng Gia Sư
          - navigation "Điều hướng chính cổng gia sư" [ref=e15]:
            - link "Bàn làm việc" [ref=e16] [cursor=pointer]:
              - /url: /tutor/dashboard
            - link "Tìm lớp mới" [ref=e18] [cursor=pointer]:
              - /url: /tutor/find-students
            - link "Lớp dạy" [ref=e20] [cursor=pointer]:
              - /url: /tutor/classes
            - link "Thời khóa biểu" [ref=e22] [cursor=pointer]:
              - /url: /tutor/timetable
            - link "Ví thu nhập" [ref=e24] [cursor=pointer]:
              - /url: /tutor/wallet
            - link "Tin nhắn" [ref=e26] [cursor=pointer]:
              - /url: /messages
        - generic [ref=e28]:
          - button "Chuyển sang Học viên" [ref=e29] [cursor=pointer]
          - button "Thông báo" [ref=e35] [cursor=pointer]:
            - generic [ref=e39]: "1"
          - link "Ảnh đại diện của Trần Gia Bảo giabao" [ref=e40] [cursor=pointer]:
            - /url: /tutor/profile
            - img "Ảnh đại diện của Trần Gia Bảo" [ref=e42]:
              - generic [aria-hidden] [ref=e43]: GB
            - generic [ref=e44]: giabao
          - button "Đăng xuất" [ref=e45] [cursor=pointer]
    - main [ref=e49]:
      - navigation "Đường dẫn trang" [ref=e50]:
        - link "Bàn làm việc" [ref=e51] [cursor=pointer]:
          - /url: /tutor/dashboard
        - generic [ref=e57]: Thời Khóa Biểu Giảng Dạy
      - generic [ref=e59]:
        - heading "Thời Khóa Biểu Giảng Dạy" [level=1] [ref=e60]
        - paragraph [ref=e61]: Quản lý buổi dạy và lịch rảnh chung cho mọi lớp. Dữ liệu hiện được lưu trong bản demo.
      - region "Thời khóa biểu lịch dạy và lịch rảnh" [ref=e62]:
        - generic [ref=e63]:
          - generic [ref=e64]:
            - button "Tuần trước" [ref=e65] [cursor=pointer]
            - strong [ref=e68]: "Tuần: 28/9/2026 – 4/10/2026"
            - button "Tuần sau" [ref=e69] [cursor=pointer]
          - generic [ref=e72]:
            - generic [ref=e73]: 10 buổi dạy · 6 khung rảnh
            - button "Mở lịch rảnh" [ref=e76] [cursor=pointer]
        - generic [ref=e78]:
          - generic [ref=e79]: Chưa mở lịch
          - generic [ref=e81]: Lịch rảnh
          - generic [ref=e83]: Lịch dạy
          - paragraph [ref=e85]: Lịch rảnh dùng chung cho mọi lớp. Bạn chọn giờ bắt đầu và kết thúc; không tự chia hoặc ghép khung giờ.
        - alert [ref=e86]:
          - strong [ref=e87]: Trùng lịch trong dữ liệu đã lưu
          - paragraph [ref=e88]: Các lớp dưới đây có giờ trùng nhau và được hiển thị ở cột riêng. Ngày giờ được giữ nguyên; cần xác nhận lại lịch trước khi dạy.
          - list [ref=e89]:
            - listitem [ref=e90]: "Thứ 5, 01/10: Toán lớp 8 · Phụ huynh bé An (18:15–19:45) / Tiếng Anh · Nguyễn Minh Anh (18:00–18:45)"
        - region "Lịch dạy và lịch rảnh của gia sư, cuộn ngang và dọc để xem đầy đủ" [ref=e91]:
          - generic [ref=e92]:
            - generic [ref=e93]: Giờ
            - generic [ref=e94]:
              - strong [ref=e95]: Thứ 2
              - text: 28-09
              - button "Thêm lịch rảnh Thứ 2" [ref=e96] [cursor=pointer]
            - generic [ref=e98]:
              - strong [ref=e99]: Thứ 3
              - text: 29-09
              - button "Thêm lịch rảnh Thứ 3" [ref=e100] [cursor=pointer]
            - generic [ref=e102]:
              - strong [ref=e103]: Thứ 4
              - text: 30-09
              - button "Thêm lịch rảnh Thứ 4" [ref=e104] [cursor=pointer]
            - generic [ref=e106]:
              - strong [ref=e107]: Thứ 5
              - text: 01-10
              - button "Thêm lịch rảnh Thứ 5" [ref=e108] [cursor=pointer]
            - generic [ref=e110]:
              - strong [ref=e111]: Thứ 6
              - text: 02-10
              - button "Thêm lịch rảnh Thứ 6" [ref=e112] [cursor=pointer]
            - generic [ref=e114]:
              - strong [ref=e115]: Thứ 7
              - text: 03-10
              - button "Thêm lịch rảnh Thứ 7" [ref=e116] [cursor=pointer]
            - generic [ref=e118]:
              - strong [ref=e119]: CN
              - text: 04-10
              - button "Thêm lịch rảnh CN" [ref=e120] [cursor=pointer]
            - generic [ref=e122]:
              - generic [ref=e124]:
                - generic [ref=e125]: 06:00
                - button "Mở chi tiết 06:00" [ref=e126] [cursor=pointer]
              - generic [ref=e129]:
                - generic [ref=e130]: 07:00
                - button "Mở chi tiết 07:00" [ref=e131] [cursor=pointer]
              - generic [ref=e134]:
                - generic [ref=e135]: 08:00
                - button "Mở chi tiết 08:00" [ref=e136] [cursor=pointer]
              - generic [ref=e139]:
                - generic [ref=e140]: 09:00
                - button "Mở chi tiết 09:00" [ref=e141] [cursor=pointer]
              - generic [ref=e144]:
                - generic [ref=e145]: 10:00
                - button "Mở chi tiết 10:00" [ref=e146] [cursor=pointer]
              - generic [ref=e149]:
                - generic [ref=e150]: 11:00
                - button "Mở chi tiết 11:00" [ref=e151] [cursor=pointer]
              - generic [ref=e154]:
                - generic [ref=e155]: 12:00
                - button "Mở chi tiết 12:00" [ref=e156] [cursor=pointer]
              - generic [ref=e159]:
                - generic [ref=e160]: 13:00
                - button "Mở chi tiết 13:00" [ref=e161] [cursor=pointer]
              - generic [ref=e164]:
                - generic [ref=e165]: 14:00
                - button "Mở chi tiết 14:00" [ref=e166] [cursor=pointer]
              - generic [ref=e169]:
                - generic [ref=e170]: 15:00
                - button "Mở chi tiết 15:00" [ref=e171] [cursor=pointer]
              - generic [ref=e174]:
                - generic [ref=e175]: 16:00
                - button "Mở chi tiết 16:00" [ref=e176] [cursor=pointer]
              - generic [ref=e179]:
                - generic [ref=e180]: 17:00
                - button "Mở chi tiết 17:00" [ref=e181] [cursor=pointer]
              - generic [ref=e184]:
                - generic [ref=e185]: 18:00
                - button "Mở chi tiết 18:00" [ref=e186] [cursor=pointer]
              - generic [ref=e189]:
                - generic [ref=e190]: 19:00
                - button "Mở chi tiết 19:00" [ref=e191] [cursor=pointer]
              - generic [ref=e194]:
                - generic [ref=e195]: 20:00
                - button "Mở chi tiết 20:00" [ref=e196] [cursor=pointer]
              - generic [ref=e199]:
                - generic [ref=e200]: 21:00
                - button "Mở chi tiết 21:00" [ref=e201] [cursor=pointer]
              - generic [ref=e204]:
                - generic [ref=e205]: 22:00
                - button "Mở chi tiết 22:00" [ref=e206] [cursor=pointer]
              - generic [ref=e209]:
                - generic [ref=e210]: 23:00
                - button "Mở chi tiết 23:00" [ref=e211] [cursor=pointer]
              - generic [ref=e213]: 24:00
            - generic [ref=e215]:
              - button "Toán N.M.A · Hoàn tất 2026-09-29 07:00–07:45" [ref=e217] [cursor=pointer]:
                - generic [ref=e218]: 07:00
                - strong [ref=e220]: Toán
                - generic [ref=e221]: 07:45
              - generic [ref=e222]:
                - button "Lịch rảnh 2026-09-29 18:00–18:15" [ref=e223]:
                  - generic [ref=e224]: 18:00
                  - generic:
                    - strong: Lịch rảnh
                  - generic [ref=e225]: 18:15
                - button "Xóa lịch rảnh 2026-09-29 18:00" [ref=e226] [cursor=pointer]
              - button "Toán lớp 8 Phụ huynh bé An 2026-09-29 18:15–19:45" [ref=e231] [cursor=pointer]:
                - generic [ref=e232]: 18:15
                - generic [ref=e233]:
                  - strong [ref=e234]: Toán lớp 8
                  - generic [ref=e235]: Phụ huynh bé An
                - generic [ref=e236]: 19:45
              - generic [ref=e237]:
                - button "Lịch rảnh 2026-09-29 19:45–21:00" [ref=e238]:
                  - generic [ref=e239]: 19:45
                  - strong [ref=e241]: Lịch rảnh
                  - generic [ref=e242]: 21:00
                - button "Xóa lịch rảnh 2026-09-29 19:45" [ref=e243] [cursor=pointer]
            - button "Toán L.A 2026-09-30 14:30–15:15" [ref=e249] [cursor=pointer]:
              - generic [ref=e250]: 14:30
              - strong [ref=e252]: Toán
              - generic [ref=e253]: 15:15
            - generic [ref=e254]:
              - button "Tiếng Anh P.K 2026-10-01 08:30–09:15" [ref=e256] [cursor=pointer]:
                - generic [ref=e257]: 08:30
                - strong [ref=e259]: Tiếng Anh
                - generic [ref=e260]: 09:15
              - button "Tiếng Anh Nguyễn Minh Anh · Hoàn tất 2026-10-01 18:00–18:45" [ref=e262] [cursor=pointer]:
                - generic [ref=e263]: 18:00
                - strong [ref=e265]: Tiếng Anh
                - generic [ref=e266]: 18:45
              - button "Toán lớp 8 Phụ huynh bé An 2026-10-01 18:15–19:45" [ref=e268] [cursor=pointer]:
                - generic [ref=e269]: 18:15
                - generic [ref=e270]:
                  - strong [ref=e271]: Toán lớp 8
                  - generic [ref=e272]: Phụ huynh bé An
                - generic [ref=e273]: 19:45
              - generic [ref=e274]:
                - button "Lịch rảnh 2026-10-01 19:45–21:00" [ref=e275]:
                  - generic [ref=e276]: 19:45
                  - strong [ref=e278]: Lịch rảnh
                  - generic [ref=e279]: 21:00
                - button "Xóa lịch rảnh 2026-10-01 19:45" [ref=e280] [cursor=pointer]
            - generic [ref=e284]:
              - button "Vật lý H.N 2026-10-02 13:00–13:45" [ref=e286] [cursor=pointer]:
                - generic [ref=e287]: 13:00
                - strong [ref=e289]: Vật lý
                - generic [ref=e290]: 13:45
              - generic [ref=e291]:
                - button "Lịch rảnh 2026-10-02 18:15–19:00" [ref=e292]:
                  - generic [ref=e293]: 18:15
                  - strong [ref=e295]: Lịch rảnh
                  - generic [ref=e296]: 19:00
                - button "Xóa lịch rảnh 2026-10-02 18:15" [ref=e297] [cursor=pointer]
              - button "IELTS Học sinh THPT · Hoàn tất 2026-10-02 19:00–19:45" [ref=e302] [cursor=pointer]:
                - generic [ref=e303]: 19:00
                - strong [ref=e305]: IELTS
                - generic [ref=e306]: 19:45
              - generic [ref=e307]:
                - button "Lịch rảnh 2026-10-02 19:45–22:00" [ref=e308]:
                  - generic [ref=e309]: 19:45
                  - strong [ref=e311]: Lịch rảnh
                  - generic [ref=e312]: 22:00
                - button "Xóa lịch rảnh 2026-10-02 19:45" [ref=e313] [cursor=pointer]
            - generic [ref=e317]:
              - button "Tiếng Anh Ngọc Lan · Hoàn tất 2026-10-03 09:00–09:45" [ref=e319] [cursor=pointer]:
                - generic [ref=e320]: 09:00
                - strong [ref=e322]: Tiếng Anh
                - generic [ref=e323]: 09:45
              - generic [ref=e324]:
                - button "Lịch rảnh 2026-10-03 09:45–12:00" [ref=e325]:
                  - generic [ref=e326]: 09:45
                  - strong [ref=e328]: Lịch rảnh
                  - generic [ref=e329]: 12:00
                - button "Xóa lịch rảnh 2026-10-03 09:45" [ref=e330] [cursor=pointer]
              - button "Tiếng Anh M.K 2026-10-03 16:45–17:30" [ref=e335] [cursor=pointer]:
                - generic [ref=e336]: 16:45
                - strong [ref=e338]: Tiếng Anh
                - generic [ref=e339]: 17:30
        - group [ref=e341]:
          - generic "An toàn buổi dạy · Bản demo" [ref=e342] [cursor=pointer]
          - region "Khiên an toàn gia sư" [ref=e346]:
            - generic [ref=e348]:
              - heading "Khiên An Toàn Gia Sư (Tutor Safety Shield)" [level=2] [ref=e349]
              - paragraph [ref=e353]: Ghi nhận Check-in/out và cảnh báo trong bản demo. Giữ SOS 3 giây; không gửi GPS, SMS hoặc gọi tự động.
            - generic [ref=e354]:
              - article [ref=e355]:
                - generic [ref=e356]:
                  - generic [ref=e357]: Tiếng Anh · P.K
                  - generic [ref=e358]:
                    - generic [ref=e359]: Thứ 5, 01/10 (08:30 – 09:15)
                    - generic [ref=e363]: Địa điểm minh họa
                - generic [ref=e367]:
                  - button "Bắt đầu di chuyển" [ref=e368] [cursor=pointer]
                  - button "Check-in an toàn" [ref=e371] [cursor=pointer]
                  - button "Check-out ra về" [ref=e375] [cursor=pointer]
                  - button "Chia sẻ buổi dạy" [ref=e378] [cursor=pointer]
                  - button "SOS KHẨN CẤP" [ref=e385] [cursor=pointer]
              - article [ref=e391]:
                - generic [ref=e392]:
                  - generic [ref=e393]: Toán · L.A
                  - generic [ref=e394]:
                    - generic [ref=e395]: Thứ 4, 30/09 (14:30 – 15:15)
                    - generic [ref=e399]: Địa điểm minh họa
                - generic [ref=e403]:
                  - button "Bắt đầu di chuyển" [ref=e404] [cursor=pointer]
                  - button "Check-in an toàn" [ref=e407] [cursor=pointer]
                  - button "Check-out ra về" [ref=e411] [cursor=pointer]
                  - button "Chia sẻ buổi dạy" [ref=e414] [cursor=pointer]
                  - button "SOS KHẨN CẤP" [ref=e421] [cursor=pointer]
              - article [ref=e427]:
                - generic [ref=e428]:
                  - generic [ref=e429]: Tiếng Anh · M.K
                  - generic [ref=e430]:
                    - generic [ref=e431]: Thứ 7, 03/10 (16:45 – 17:30)
                    - generic [ref=e435]: Địa điểm minh họa
                - generic [ref=e439]:
                  - button "Bắt đầu di chuyển" [ref=e440] [cursor=pointer]
                  - button "Check-in an toàn" [ref=e443] [cursor=pointer]
                  - button "Check-out ra về" [ref=e447] [cursor=pointer]
                  - button "Chia sẻ buổi dạy" [ref=e450] [cursor=pointer]
                  - button "SOS KHẨN CẤP" [ref=e457] [cursor=pointer]
              - article [ref=e463]:
                - generic [ref=e464]:
                  - generic [ref=e465]: Toán lớp 8 · Phụ huynh bé An
                  - generic [ref=e466]:
                    - generic [ref=e467]: Thứ 3, 29/09 (18:15 – 19:45)
                    - generic [ref=e471]: Bình Thạnh
                - generic [ref=e475]:
                  - button "Bắt đầu di chuyển" [ref=e476] [cursor=pointer]
                  - button "Check-in an toàn" [ref=e479] [cursor=pointer]
                  - button "Check-out ra về" [ref=e483] [cursor=pointer]
                  - button "Chia sẻ buổi dạy" [ref=e486] [cursor=pointer]
                  - button "SOS KHẨN CẤP" [ref=e493] [cursor=pointer]
              - article [ref=e499]:
                - generic [ref=e500]:
                  - generic [ref=e501]: Toán lớp 8 · Phụ huynh bé An
                  - generic [ref=e502]:
                    - generic [ref=e503]: Thứ 5, 01/10 (18:15 – 19:45)
                    - generic [ref=e507]: Bình Thạnh
                - generic [ref=e511]:
                  - button "Bắt đầu di chuyển" [ref=e512] [cursor=pointer]
                  - button "Check-in an toàn" [ref=e515] [cursor=pointer]
                  - button "Check-out ra về" [ref=e519] [cursor=pointer]
                  - button "Chia sẻ buổi dạy" [ref=e522] [cursor=pointer]
                  - button "SOS KHẨN CẤP" [ref=e529] [cursor=pointer]
        - paragraph [ref=e535]: Timeline hiển thị 06:00–24:00; lịch rảnh và buổi học dùng ngày cùng giờ bắt đầu và kết thúc. Dữ liệu được mô phỏng trong prototype.
    - contentinfo [ref=e536]:
      - generic [ref=e537]:
        - link "TutorNearMe" [ref=e538] [cursor=pointer]:
          - /url: /tutor/dashboard
        - paragraph [ref=e539]: Nền tảng kết nối học viên và gia sư.
      - navigation "Liên kết hỗ trợ gia sư" [ref=e540]:
        - link "Trợ giúp & an toàn" [ref=e541] [cursor=pointer]:
          - /url: /help
        - link "Hồ sơ gia sư" [ref=e542] [cursor=pointer]:
          - /url: /tutor/profile
        - link "Yêu cầu học" [ref=e543] [cursor=pointer]:
          - /url: /tutor/requests
      - generic [ref=e544]: Bản demo giao diện · Dữ liệu lưu trên trình duyệt
  - complementary "Widget nhắn tin nhanh" [ref=e545]:
    - button "Mở cửa sổ trò chuyện" [ref=e546] [cursor=pointer]
```

# Test source

```ts
  1   | import { test, expect } from '@playwright/test';
  2   | import { login, resetDemo } from './demoHelpers.js';
  3   | import { createDemoState, decideRequest } from '../../src/features/domain/demoDomain.js';
  4   | 
  5   | function legacyWeek() {
  6   |   const referenceTime = new Date('2026-10-04T10:00:00+07:00');
  7   |   const state = createDemoState(referenceTime);
  8   |   state.lessons = state.lessons.filter((lesson) => !lesson.id.startsWith('history-'));
  9   |   const accepted = decideRequest(state, 'req-1', 'accepted', 'quoc-bao').state;
  10  |   accepted.lessons[0].status = 'completed';
  11  |   delete accepted.lessons[0].sessionFee;
  12  |   accepted.availability = accepted.availability.filter((range) => range.date !== '2026-10-02');
  13  |   accepted.availability.push({ id: 'runtime-friday-range', tutorId: 'quoc-bao', date: '2026-10-02', start: 1095, end: 1320 });
  14  |   return { state: accepted, referenceTime };
  15  | }
  16  | 
  17  | test('SCHED-005 approved cleanup keeps Thursday English and Friday IELTS across reload', async ({ page }, testInfo) => {
  18  |   const setup = legacyWeek();
  19  |   delete setup.state.appliedDemoCleanups;
  20  |   await resetDemo(page, setup);
  21  |   await login(page, 'giabao', '/tutor/timetable');
  22  |   await expect(page.getByRole('heading', { name: 'Thời Khóa Biểu Giảng Dạy', exact: true })).toBeVisible();
  23  |   await expect(page.getByRole('button', { name: /Toán lớp 8 Phụ huynh bé An 2026-10-01/ })).toHaveCount(0);
  24  |   await expect(page.getByRole('button', { name: /Toán lớp 8 Phụ huynh bé An 2026-09-29/ })).toBeVisible();
  25  |   await page.getByRole('button', { name: /Tiếng Anh Nguyễn Minh Anh.*2026-10-01/ }).click();
  26  |   await expect(page.getByRole('dialog')).toContainText('Nguyễn Minh Anh');
  27  |   await page.keyboard.press('Escape');
  28  |   await expect(page.getByRole('button', { name: /Lịch rảnh 2026-10-02 18:/ })).toHaveCount(0);
  29  |   await expect(page.getByRole('button', { name: /Lịch rảnh 2026-10-02 19:45/ })).toHaveCount(0);
  30  |   await page.getByRole('button', { name: /IELTS Học sinh THPT.*2026-10-02/ }).click();
  31  |   await expect(page.getByRole('dialog')).toContainText('Học sinh THPT');
  32  |   await page.keyboard.press('Escape');
  33  |   await expect(page.getByRole('alert')).toHaveCount(0);
  34  |   await page.screenshot({ path: testInfo.outputPath('approved-demo-cleanup.png'), fullPage: true });
  35  |   await page.reload();
  36  |   await expect(page.getByRole('heading', { name: 'Thời Khóa Biểu Giảng Dạy', exact: true })).toBeVisible();
  37  |   await expect(page.getByRole('button', { name: /Toán lớp 8 Phụ huynh bé An 2026-10-01/ })).toHaveCount(0);
  38  | });
  39  | 
  40  | test('SCHED-003 restoring the previous demo week cuts IELTS out of saved Friday availability', async ({ page }) => {
  41  |   await resetDemo(page, legacyWeek());
  42  |   await login(page, 'giabao', '/tutor/timetable');
  43  |   await expect(page.getByRole('heading', { name: 'Thời Khóa Biểu Giảng Dạy', exact: true })).toBeVisible();
  44  |   await expect(page.getByRole('button', { name: 'Lịch rảnh 2026-10-02 18:15–22:00', exact: true })).toHaveCount(0);
  45  |   await expect(page.getByRole('button', { name: 'Lịch rảnh 2026-10-02 18:15–19:00', exact: true })).toBeVisible();
  46  |   await expect(page.getByRole('button', { name: 'Lịch rảnh 2026-10-02 19:45–22:00', exact: true })).toBeVisible();
  47  |   await expect(page.getByRole('button', { name: /IELTS Học sinh THPT.*2026-10-02/ })).toBeVisible();
  48  |   await page.reload();
  49  |   await expect(page.getByRole('button', { name: 'Lịch rảnh 2026-10-02 18:15–22:00', exact: true })).toHaveCount(0);
  50  | });
  51  | 
  52  | for (const width of [1440, 1024, 390]) {
  53  |   test(`SCHED-004 persisted overlapping lessons remain separately readable and clickable at ${width}px`, async ({ page }, testInfo) => {
  54  |     await resetDemo(page, legacyWeek());
  55  |     await page.setViewportSize({ width, height: 900 });
  56  |     const errors = [];
  57  |     page.on('pageerror', (error) => errors.push(error.message));
  58  |     page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
  59  |     await login(page, 'giabao', '/tutor/timetable');
  60  |     const english = page.getByRole('button', { name: /Tiếng Anh Nguyễn Minh Anh.*2026-10-01/ });
  61  |     const math = page.getByRole('button', { name: /Toán lớp 8 Phụ huynh bé An 2026-10-01/ });
  62  |     await english.scrollIntoViewIfNeeded();
  63  |     await page.screenshot({ path: testInfo.outputPath('overlapping-lessons.png') });
  64  |     const first = await english.boundingBox();
  65  |     const second = await math.boundingBox();
  66  |     const intersects = first.x < second.x + second.width && first.x + first.width > second.x && first.y < second.y + second.height && first.y + first.height > second.y;
  67  |     expect(intersects, 'both Lesson hit targets must remain visible, never stacked over one another').toBe(false);
  68  |     expect(Math.min(first.width, second.width), 'overlap lanes must not squeeze readable content').toBeGreaterThanOrEqual(110);
  69  |     await expect(page.getByRole('alert')).toContainText('Trùng lịch');
  70  |     await expect(page.getByRole('alert')).toContainText('Nguyễn Minh Anh');
  71  |     await expect(page.getByRole('alert')).toContainText('Phụ huynh bé An');
  72  |     const alertTitle = await page.getByRole('alert').locator('strong').boundingBox();
  73  |     const alertBody = await page.getByRole('alert').locator('p').boundingBox();
  74  |     expect(alertBody.y, 'conflict explanation must wrap below its heading, not squeeze beside it').toBeGreaterThanOrEqual(alertTitle.y + alertTitle.height);
  75  |     const alertBounds = await page.getByRole('alert').boundingBox();
  76  |     const conflictRow = await page.getByRole('alert').getByRole('listitem').first().boundingBox();
  77  |     expect(conflictRow.x - alertBounds.x, 'list markers must stay inside the alert border').toBeGreaterThanOrEqual(24);
  78  |     for (const [button, learner] of [[english, 'Nguyễn Minh Anh'], [math, 'Phụ huynh bé An']]) {
  79  |       await button.click();
  80  |       await expect(page.getByRole('dialog')).toContainText(learner);
  81  |       await page.keyboard.press('Escape');
  82  |     }
  83  |     await page.getByRole('button', { name: 'Mở chi tiết 18:00', exact: true }).click();
  84  |     const expandedFirst = await english.boundingBox();
  85  |     const expandedSecond = await math.boundingBox();
  86  |     expect(expandedFirst.x + expandedFirst.width).toBeLessThanOrEqual(expandedSecond.x);
  87  |     await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
  88  |     expect(errors).toEqual([]);
  89  |   });
  90  | }
  91  | 
  92  | test('INCOME-002 completed legacy Lesson explains its fee and accounting month without appearing in the wrong month', async ({ page }) => {
  93  |   await resetDemo(page, legacyWeek());
  94  |   await login(page, 'giabao', '/tutor/timetable');
  95  |   await page.getByRole('button', { name: /Toán N.M.A.*Hoàn tất 2026-09-29/ }).click();
  96  |   const modal = page.getByRole('dialog');
  97  |   await expect(modal).toContainText('29/09/2026');
  98  |   await expect(modal).toContainText('220.000đ / buổi');
  99  |   await expect(modal).toContainText('thu nhập tháng 09/2026');
  100 |   await page.keyboard.press('Escape');
> 101 |   await page.getByRole('link', { name: 'Thu nhập', exact: true }).click();
      |                                                                   ^ Error: locator.click: Test timeout of 60000ms exceeded.
  102 |   await expect(page.getByLabel('Tổng quan thu nhập tháng hiện tại')).toContainText('660.000đ');
  103 |   await expect(page.getByRole('table')).not.toContainText('N.M.A');
  104 |   await expect(page.getByLabel('Giá trị thu nhập theo tháng').getByRole('listitem').nth(4)).toContainText('1.100.000đ');
  105 | });
  106 | 
```