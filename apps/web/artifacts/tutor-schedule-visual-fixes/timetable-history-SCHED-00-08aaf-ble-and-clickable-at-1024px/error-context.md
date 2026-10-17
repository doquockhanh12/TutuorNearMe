# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: timetable-history.spec.js >> SCHED-004 persisted overlapping lessons remain separately readable and clickable at 1024px
- Location: tests\e2e\timetable-history.spec.js:53:3

# Error details

```
Error: overlap lanes must not squeeze readable content

expect(received).toBeGreaterThanOrEqual(expected)

Expected: >= 110
Received:    71.28125
```

# Page snapshot

```yaml
- generic [ref=e2]:
  - generic [ref=e3]:
    - banner [ref=e4]:
      - generic [ref=e5]:
        - link "TutorNearMe Cổng Gia Sư" [ref=e7] [cursor=pointer]:
          - /url: /tutor/dashboard
          - generic [ref=e12]:
            - generic [ref=e13]: TutorNearMe
            - generic [ref=e14]: Cổng Gia Sư
        - generic [ref=e15]:
          - button "Chuyển sang Học viên" [ref=e16] [cursor=pointer]
          - button "Thông báo" [ref=e22] [cursor=pointer]:
            - generic [ref=e26]: "1"
          - link [ref=e27] [cursor=pointer]:
            - /url: /tutor/profile
            - img "Ảnh đại diện của Trần Gia Bảo" [ref=e29]:
              - generic [aria-hidden] [ref=e30]: GB
          - button "Đăng xuất" [ref=e31] [cursor=pointer]
          - button "Mở menu" [ref=e35] [cursor=pointer]
    - main [ref=e37]:
      - navigation "Đường dẫn trang" [ref=e38]:
        - link "Bàn làm việc" [ref=e39] [cursor=pointer]:
          - /url: /tutor/dashboard
        - generic [ref=e45]: Thời Khóa Biểu Giảng Dạy
      - generic [ref=e47]:
        - heading "Thời Khóa Biểu Giảng Dạy" [level=1] [ref=e48]
        - paragraph [ref=e49]: Quản lý buổi dạy và lịch rảnh chung cho mọi lớp. Dữ liệu hiện được lưu trong bản demo.
      - region "Thời khóa biểu lịch dạy và lịch rảnh" [ref=e50]:
        - generic [ref=e51]:
          - generic [ref=e52]:
            - button "Tuần trước" [ref=e53] [cursor=pointer]
            - strong [ref=e56]: "Tuần: 28/9/2026 – 4/10/2026"
            - button "Tuần sau" [ref=e57] [cursor=pointer]
          - generic [ref=e60]:
            - generic [ref=e61]: 10 buổi dạy · 6 khung rảnh
            - button "Đồng bộ Google Calendar · Chưa kết nối" [disabled] [ref=e64]
            - button "Mở lịch rảnh" [ref=e70] [cursor=pointer]
        - generic [ref=e72]:
          - generic [ref=e73]: Chưa mở lịch
          - generic [ref=e75]: Lịch rảnh
          - generic [ref=e77]: Lịch dạy
          - paragraph [ref=e79]: Lịch rảnh dùng chung cho mọi lớp. Bạn chọn giờ bắt đầu và kết thúc; không tự chia hoặc ghép khung giờ.
        - alert [ref=e80]:
          - strong [ref=e81]: Trùng lịch trong dữ liệu đã lưu
          - paragraph [ref=e82]: Các lớp dưới đây có giờ trùng nhau và được hiển thị ở cột riêng. Ngày giờ được giữ nguyên; cần xác nhận lại lịch trước khi dạy.
          - list [ref=e83]:
            - listitem [ref=e84]: "Thứ 5, 01/10: Toán lớp 8 · Phụ huynh bé An (18:15–19:45) / Tiếng Anh · Nguyễn Minh Anh (18:00–18:45)"
        - region "Lịch dạy và lịch rảnh của gia sư, cuộn ngang và dọc để xem đầy đủ" [ref=e85]:
          - generic [ref=e86]:
            - generic: Giờ
            - generic [ref=e87]:
              - strong [ref=e88]: Thứ 2
              - text: 28-09
              - button "Thêm lịch rảnh Thứ 2" [ref=e89] [cursor=pointer]
            - generic [ref=e91]:
              - strong [ref=e92]: Thứ 3
              - text: 29-09
              - button "Thêm lịch rảnh Thứ 3" [ref=e93] [cursor=pointer]
            - generic [ref=e95]:
              - strong [ref=e96]: Thứ 4
              - text: 30-09
              - button "Thêm lịch rảnh Thứ 4" [ref=e97] [cursor=pointer]
            - generic [ref=e99]:
              - strong [ref=e100]: Thứ 5
              - text: 01-10
              - button "Thêm lịch rảnh Thứ 5" [ref=e101] [cursor=pointer]
            - generic [ref=e103]:
              - strong [ref=e104]: Thứ 6
              - text: 02-10
              - button "Thêm lịch rảnh Thứ 6" [ref=e105] [cursor=pointer]
            - generic [ref=e107]:
              - strong [ref=e108]: Thứ 7
              - text: 03-10
              - button "Thêm lịch rảnh Thứ 7" [ref=e109] [cursor=pointer]
            - generic [ref=e111]:
              - strong [ref=e112]: CN
              - text: 04-10
              - button "Thêm lịch rảnh CN" [ref=e113] [cursor=pointer]
            - generic [ref=e115]:
              - generic [ref=e117]:
                - generic [ref=e118]: 06:00
                - button "Mở chi tiết 06:00" [ref=e119] [cursor=pointer]
              - generic [ref=e122]:
                - generic [ref=e123]: 07:00
                - button "Mở chi tiết 07:00" [ref=e124] [cursor=pointer]
              - generic [ref=e127]:
                - generic [ref=e128]: 08:00
                - button "Mở chi tiết 08:00" [ref=e129] [cursor=pointer]
              - generic [ref=e132]:
                - generic [ref=e133]: 09:00
                - button "Mở chi tiết 09:00" [ref=e134] [cursor=pointer]
              - generic [ref=e137]:
                - generic [ref=e138]: 10:00
                - button "Mở chi tiết 10:00" [ref=e139] [cursor=pointer]
              - generic [ref=e142]:
                - generic [ref=e143]: 11:00
                - button "Mở chi tiết 11:00" [ref=e144] [cursor=pointer]
              - generic [ref=e147]:
                - generic [ref=e148]: 12:00
                - button "Mở chi tiết 12:00" [ref=e149] [cursor=pointer]
              - generic [ref=e152]:
                - generic [ref=e153]: 13:00
                - button "Mở chi tiết 13:00" [ref=e154] [cursor=pointer]
              - generic [ref=e157]:
                - generic [ref=e158]: 14:00
                - button "Mở chi tiết 14:00" [ref=e159] [cursor=pointer]
              - generic [ref=e162]:
                - generic [ref=e163]: 15:00
                - button "Mở chi tiết 15:00" [ref=e164] [cursor=pointer]
              - generic [ref=e167]:
                - generic [ref=e168]: 16:00
                - button "Mở chi tiết 16:00" [ref=e169] [cursor=pointer]
              - generic [ref=e172]:
                - generic [ref=e173]: 17:00
                - button "Mở chi tiết 17:00" [ref=e174] [cursor=pointer]
              - generic [ref=e177]:
                - generic [ref=e178]: 18:00
                - button "Mở chi tiết 18:00" [ref=e179] [cursor=pointer]
              - generic [ref=e182]:
                - generic [ref=e183]: 19:00
                - button "Mở chi tiết 19:00" [ref=e184] [cursor=pointer]
              - generic [ref=e187]:
                - generic [ref=e188]: 20:00
                - button "Mở chi tiết 20:00" [ref=e189] [cursor=pointer]
              - generic [ref=e192]:
                - generic [ref=e193]: 21:00
                - button "Mở chi tiết 21:00" [ref=e194] [cursor=pointer]
              - generic [ref=e197]:
                - generic [ref=e198]: 22:00
                - button "Mở chi tiết 22:00" [ref=e199] [cursor=pointer]
              - generic [ref=e202]:
                - generic [ref=e203]: 23:00
                - button "Mở chi tiết 23:00" [ref=e204] [cursor=pointer]
              - generic [ref=e206]: 24:00
            - generic [ref=e208]:
              - button "Toán N.M.A · Hoàn tất 2026-09-29 07:00–07:45" [ref=e210] [cursor=pointer]:
                - generic [ref=e211]: 07:00
                - strong [ref=e213]: Toán
                - generic [ref=e214]: 07:45
              - generic [ref=e215]:
                - button "Lịch rảnh 2026-09-29 18:00–18:15" [ref=e216]:
                  - generic [ref=e217]: 18:00
                  - generic:
                    - strong: Lịch rảnh
                  - generic [ref=e218]: 18:15
                - button "Xóa lịch rảnh 2026-09-29 18:00" [ref=e219] [cursor=pointer]
              - button "Toán lớp 8 Phụ huynh bé An 2026-09-29 18:15–19:45" [ref=e224] [cursor=pointer]:
                - generic [ref=e225]: 18:15
                - generic [ref=e226]:
                  - strong [ref=e227]: Toán lớp 8
                  - generic [ref=e228]: Phụ huynh bé An
                - generic [ref=e229]: 19:45
              - generic [ref=e230]:
                - button "Lịch rảnh 2026-09-29 19:45–21:00" [ref=e231]:
                  - generic [ref=e232]: 19:45
                  - strong [ref=e234]: Lịch rảnh
                  - generic [ref=e235]: 21:00
                - button "Xóa lịch rảnh 2026-09-29 19:45" [ref=e236] [cursor=pointer]
            - button "Toán L.A 2026-09-30 14:30–15:15" [ref=e242] [cursor=pointer]:
              - generic [ref=e243]: 14:30
              - strong [ref=e245]: Toán
              - generic [ref=e246]: 15:15
            - generic [ref=e247]:
              - button "Tiếng Anh P.K 2026-10-01 08:30–09:15" [ref=e249] [cursor=pointer]:
                - generic [ref=e250]: 08:30
                - strong [ref=e252]: Tiếng Anh
                - generic [ref=e253]: 09:15
              - button "Tiếng Anh Nguyễn Minh Anh · Hoàn tất 2026-10-01 18:00–18:45" [ref=e255] [cursor=pointer]:
                - generic [ref=e256]: 18:00
                - strong [ref=e258]: Tiếng Anh
                - generic [ref=e259]: 18:45
              - button "Toán lớp 8 Phụ huynh bé An 2026-10-01 18:15–19:45" [ref=e261] [cursor=pointer]:
                - generic [ref=e262]: 18:15
                - generic [ref=e263]:
                  - strong [ref=e264]: Toán lớp 8
                  - generic [ref=e265]: Phụ huynh bé An
                - generic [ref=e266]: 19:45
              - generic [ref=e267]:
                - button "Lịch rảnh 2026-10-01 19:45–21:00" [ref=e268]:
                  - generic [ref=e269]: 19:45
                  - strong [ref=e271]: Lịch rảnh
                  - generic [ref=e272]: 21:00
                - button "Xóa lịch rảnh 2026-10-01 19:45" [ref=e273] [cursor=pointer]
            - generic [ref=e277]:
              - button "Vật lý H.N 2026-10-02 13:00–13:45" [ref=e279] [cursor=pointer]:
                - generic [ref=e280]: 13:00
                - strong [ref=e282]: Vật lý
                - generic [ref=e283]: 13:45
              - generic [ref=e284]:
                - button "Lịch rảnh 2026-10-02 18:15–19:00" [ref=e285]:
                  - generic [ref=e286]: 18:15
                  - strong [ref=e288]: Lịch rảnh
                  - generic [ref=e289]: 19:00
                - button "Xóa lịch rảnh 2026-10-02 18:15" [ref=e290] [cursor=pointer]
              - button "IELTS Học sinh THPT · Hoàn tất 2026-10-02 19:00–19:45" [ref=e295] [cursor=pointer]:
                - generic [ref=e296]: 19:00
                - strong [ref=e298]: IELTS
                - generic [ref=e299]: 19:45
              - generic [ref=e300]:
                - button "Lịch rảnh 2026-10-02 19:45–22:00" [ref=e301]:
                  - generic [ref=e302]: 19:45
                  - strong [ref=e304]: Lịch rảnh
                  - generic [ref=e305]: 22:00
                - button "Xóa lịch rảnh 2026-10-02 19:45" [ref=e306] [cursor=pointer]
            - generic [ref=e310]:
              - button "Tiếng Anh Ngọc Lan · Hoàn tất 2026-10-03 09:00–09:45" [ref=e312] [cursor=pointer]:
                - generic [ref=e313]: 09:00
                - strong [ref=e315]: Tiếng Anh
                - generic [ref=e316]: 09:45
              - generic [ref=e317]:
                - button "Lịch rảnh 2026-10-03 09:45–12:00" [ref=e318]:
                  - generic [ref=e319]: 09:45
                  - strong [ref=e321]: Lịch rảnh
                  - generic [ref=e322]: 12:00
                - button "Xóa lịch rảnh 2026-10-03 09:45" [ref=e323] [cursor=pointer]
              - button "Tiếng Anh M.K 2026-10-03 16:45–17:30" [ref=e328] [cursor=pointer]:
                - generic [ref=e329]: 16:45
                - strong [ref=e331]: Tiếng Anh
                - generic [ref=e332]: 17:30
        - group [ref=e334]:
          - generic "An toàn buổi dạy · Bản demo" [ref=e335] [cursor=pointer]
          - region "Khiên an toàn gia sư" [ref=e339]:
            - generic [ref=e341]:
              - heading "Khiên An Toàn Gia Sư (Tutor Safety Shield)" [level=2] [ref=e342]
              - paragraph [ref=e346]: Ghi nhận Check-in/out và cảnh báo trong bản demo. Giữ SOS 3 giây; không gửi GPS, SMS hoặc gọi tự động.
            - generic [ref=e347]:
              - article [ref=e348]:
                - generic [ref=e349]:
                  - generic [ref=e350]: Tiếng Anh · P.K
                  - generic [ref=e351]:
                    - generic [ref=e352]: Thứ 5, 01/10 (08:30 – 09:15)
                    - generic [ref=e356]: Địa điểm minh họa
                - generic [ref=e360]:
                  - button "Bắt đầu di chuyển" [ref=e361] [cursor=pointer]
                  - button "Check-in an toàn" [ref=e364] [cursor=pointer]
                  - button "Check-out ra về" [ref=e368] [cursor=pointer]
                  - button "Chia sẻ buổi dạy" [ref=e371] [cursor=pointer]
                  - button "SOS KHẨN CẤP" [ref=e378] [cursor=pointer]
              - article [ref=e384]:
                - generic [ref=e385]:
                  - generic [ref=e386]: Toán · L.A
                  - generic [ref=e387]:
                    - generic [ref=e388]: Thứ 4, 30/09 (14:30 – 15:15)
                    - generic [ref=e392]: Địa điểm minh họa
                - generic [ref=e396]:
                  - button "Bắt đầu di chuyển" [ref=e397] [cursor=pointer]
                  - button "Check-in an toàn" [ref=e400] [cursor=pointer]
                  - button "Check-out ra về" [ref=e404] [cursor=pointer]
                  - button "Chia sẻ buổi dạy" [ref=e407] [cursor=pointer]
                  - button "SOS KHẨN CẤP" [ref=e414] [cursor=pointer]
              - article [ref=e420]:
                - generic [ref=e421]:
                  - generic [ref=e422]: Tiếng Anh · M.K
                  - generic [ref=e423]:
                    - generic [ref=e424]: Thứ 7, 03/10 (16:45 – 17:30)
                    - generic [ref=e428]: Địa điểm minh họa
                - generic [ref=e432]:
                  - button "Bắt đầu di chuyển" [ref=e433] [cursor=pointer]
                  - button "Check-in an toàn" [ref=e436] [cursor=pointer]
                  - button "Check-out ra về" [ref=e440] [cursor=pointer]
                  - button "Chia sẻ buổi dạy" [ref=e443] [cursor=pointer]
                  - button "SOS KHẨN CẤP" [ref=e450] [cursor=pointer]
              - article [ref=e456]:
                - generic [ref=e457]:
                  - generic [ref=e458]: Toán lớp 8 · Phụ huynh bé An
                  - generic [ref=e459]:
                    - generic [ref=e460]: Thứ 3, 29/09 (18:15 – 19:45)
                    - generic [ref=e464]: Bình Thạnh
                - generic [ref=e468]:
                  - button "Bắt đầu di chuyển" [ref=e469] [cursor=pointer]
                  - button "Check-in an toàn" [ref=e472] [cursor=pointer]
                  - button "Check-out ra về" [ref=e476] [cursor=pointer]
                  - button "Chia sẻ buổi dạy" [ref=e479] [cursor=pointer]
                  - button "SOS KHẨN CẤP" [ref=e486] [cursor=pointer]
              - article [ref=e492]:
                - generic [ref=e493]:
                  - generic [ref=e494]: Toán lớp 8 · Phụ huynh bé An
                  - generic [ref=e495]:
                    - generic [ref=e496]: Thứ 5, 01/10 (18:15 – 19:45)
                    - generic [ref=e500]: Bình Thạnh
                - generic [ref=e504]:
                  - button "Bắt đầu di chuyển" [ref=e505] [cursor=pointer]
                  - button "Check-in an toàn" [ref=e508] [cursor=pointer]
                  - button "Check-out ra về" [ref=e512] [cursor=pointer]
                  - button "Chia sẻ buổi dạy" [ref=e515] [cursor=pointer]
                  - button "SOS KHẨN CẤP" [ref=e522] [cursor=pointer]
        - paragraph [ref=e528]: Timeline hiển thị 06:00–24:00; lịch rảnh và buổi học dùng ngày cùng giờ bắt đầu và kết thúc. Dữ liệu được mô phỏng trong prototype.
    - contentinfo [ref=e529]:
      - generic [ref=e530]:
        - link "TutorNearMe" [ref=e531] [cursor=pointer]:
          - /url: /tutor/dashboard
        - paragraph [ref=e532]: Nền tảng kết nối học viên và gia sư.
      - navigation "Liên kết hỗ trợ gia sư" [ref=e533]:
        - link "Trợ giúp & an toàn" [ref=e534] [cursor=pointer]:
          - /url: /help
        - link "Hồ sơ gia sư" [ref=e535] [cursor=pointer]:
          - /url: /tutor/profile
        - link "Yêu cầu học" [ref=e536] [cursor=pointer]:
          - /url: /tutor/requests
        - link "Thu nhập" [ref=e537] [cursor=pointer]:
          - /url: /tutor/income
      - generic [ref=e538]: Bản demo giao diện · Dữ liệu lưu trên trình duyệt
  - complementary "Widget nhắn tin nhanh" [ref=e539]:
    - button "Mở cửa sổ trò chuyện" [ref=e540] [cursor=pointer]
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
> 68  |     expect(Math.min(first.width, second.width), 'overlap lanes must not squeeze readable content').toBeGreaterThanOrEqual(110);
      |                                                                                                    ^ Error: overlap lanes must not squeeze readable content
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
  101 |   await page.getByRole('link', { name: 'Thu nhập', exact: true }).click();
  102 |   await expect(page.getByLabel('Tổng quan thu nhập tháng hiện tại')).toContainText('660.000đ');
  103 |   await expect(page.getByRole('table')).not.toContainText('N.M.A');
  104 |   await expect(page.getByLabel('Giá trị thu nhập theo tháng').getByRole('listitem').nth(4)).toContainText('1.100.000đ');
  105 | });
  106 | 
```