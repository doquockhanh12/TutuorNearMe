# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: timetable-history.spec.js >> SCHED-004 persisted overlapping lessons remain separately readable and clickable at 1440px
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
            - button "Đồng bộ Google Calendar · Chưa kết nối" [disabled] [ref=e76]
            - button "Mở lịch rảnh" [ref=e82] [cursor=pointer]
        - generic [ref=e84]:
          - generic [ref=e85]: Chưa mở lịch
          - generic [ref=e87]: Lịch rảnh
          - generic [ref=e89]: Lịch dạy
          - paragraph [ref=e91]: Lịch rảnh dùng chung cho mọi lớp. Bạn chọn giờ bắt đầu và kết thúc; không tự chia hoặc ghép khung giờ.
        - alert [ref=e92]:
          - strong [ref=e93]: Trùng lịch trong dữ liệu đã lưu
          - paragraph [ref=e94]: Các lớp dưới đây có giờ trùng nhau và được hiển thị ở cột riêng. Ngày giờ được giữ nguyên; cần xác nhận lại lịch trước khi dạy.
          - list [ref=e95]:
            - listitem [ref=e96]: "Thứ 5, 01/10: Toán lớp 8 · Phụ huynh bé An (18:15–19:45) / Tiếng Anh · Nguyễn Minh Anh (18:00–18:45)"
        - region "Lịch dạy và lịch rảnh của gia sư, cuộn ngang và dọc để xem đầy đủ" [ref=e97]:
          - generic [ref=e98]:
            - generic: Giờ
            - generic [ref=e99]:
              - strong [ref=e100]: Thứ 2
              - text: 28-09
              - button "Thêm lịch rảnh Thứ 2" [ref=e101] [cursor=pointer]
            - generic [ref=e103]:
              - strong [ref=e104]: Thứ 3
              - text: 29-09
              - button "Thêm lịch rảnh Thứ 3" [ref=e105] [cursor=pointer]
            - generic [ref=e107]:
              - strong [ref=e108]: Thứ 4
              - text: 30-09
              - button "Thêm lịch rảnh Thứ 4" [ref=e109] [cursor=pointer]
            - generic [ref=e111]:
              - strong [ref=e112]: Thứ 5
              - text: 01-10
              - button "Thêm lịch rảnh Thứ 5" [ref=e113] [cursor=pointer]
            - generic [ref=e115]:
              - strong [ref=e116]: Thứ 6
              - text: 02-10
              - button "Thêm lịch rảnh Thứ 6" [ref=e117] [cursor=pointer]
            - generic [ref=e119]:
              - strong [ref=e120]: Thứ 7
              - text: 03-10
              - button "Thêm lịch rảnh Thứ 7" [ref=e121] [cursor=pointer]
            - generic [ref=e123]:
              - strong [ref=e124]: CN
              - text: 04-10
              - button "Thêm lịch rảnh CN" [ref=e125] [cursor=pointer]
            - generic [ref=e127]:
              - generic [ref=e129]:
                - generic [ref=e130]: 06:00
                - button "Mở chi tiết 06:00" [ref=e131] [cursor=pointer]
              - generic [ref=e134]:
                - generic [ref=e135]: 07:00
                - button "Mở chi tiết 07:00" [ref=e136] [cursor=pointer]
              - generic [ref=e139]:
                - generic [ref=e140]: 08:00
                - button "Mở chi tiết 08:00" [ref=e141] [cursor=pointer]
              - generic [ref=e144]:
                - generic [ref=e145]: 09:00
                - button "Mở chi tiết 09:00" [ref=e146] [cursor=pointer]
              - generic [ref=e149]:
                - generic [ref=e150]: 10:00
                - button "Mở chi tiết 10:00" [ref=e151] [cursor=pointer]
              - generic [ref=e154]:
                - generic [ref=e155]: 11:00
                - button "Mở chi tiết 11:00" [ref=e156] [cursor=pointer]
              - generic [ref=e159]:
                - generic [ref=e160]: 12:00
                - button "Mở chi tiết 12:00" [ref=e161] [cursor=pointer]
              - generic [ref=e164]:
                - generic [ref=e165]: 13:00
                - button "Mở chi tiết 13:00" [ref=e166] [cursor=pointer]
              - generic [ref=e169]:
                - generic [ref=e170]: 14:00
                - button "Mở chi tiết 14:00" [ref=e171] [cursor=pointer]
              - generic [ref=e174]:
                - generic [ref=e175]: 15:00
                - button "Mở chi tiết 15:00" [ref=e176] [cursor=pointer]
              - generic [ref=e179]:
                - generic [ref=e180]: 16:00
                - button "Mở chi tiết 16:00" [ref=e181] [cursor=pointer]
              - generic [ref=e184]:
                - generic [ref=e185]: 17:00
                - button "Mở chi tiết 17:00" [ref=e186] [cursor=pointer]
              - generic [ref=e189]:
                - generic [ref=e190]: 18:00
                - button "Mở chi tiết 18:00" [ref=e191] [cursor=pointer]
              - generic [ref=e194]:
                - generic [ref=e195]: 19:00
                - button "Mở chi tiết 19:00" [ref=e196] [cursor=pointer]
              - generic [ref=e199]:
                - generic [ref=e200]: 20:00
                - button "Mở chi tiết 20:00" [ref=e201] [cursor=pointer]
              - generic [ref=e204]:
                - generic [ref=e205]: 21:00
                - button "Mở chi tiết 21:00" [ref=e206] [cursor=pointer]
              - generic [ref=e209]:
                - generic [ref=e210]: 22:00
                - button "Mở chi tiết 22:00" [ref=e211] [cursor=pointer]
              - generic [ref=e214]:
                - generic [ref=e215]: 23:00
                - button "Mở chi tiết 23:00" [ref=e216] [cursor=pointer]
              - generic [ref=e218]: 24:00
            - generic [ref=e220]:
              - button "Toán N.M.A · Hoàn tất 2026-09-29 07:00–07:45" [ref=e222] [cursor=pointer]:
                - generic [ref=e223]: 07:00
                - strong [ref=e225]: Toán
                - generic [ref=e226]: 07:45
              - generic [ref=e227]:
                - button "Lịch rảnh 2026-09-29 18:00–18:15" [ref=e228]:
                  - generic [ref=e229]: 18:00
                  - generic:
                    - strong: Lịch rảnh
                  - generic [ref=e230]: 18:15
                - button "Xóa lịch rảnh 2026-09-29 18:00" [ref=e231] [cursor=pointer]
              - button "Toán lớp 8 Phụ huynh bé An 2026-09-29 18:15–19:45" [ref=e236] [cursor=pointer]:
                - generic [ref=e237]: 18:15
                - generic [ref=e238]:
                  - strong [ref=e239]: Toán lớp 8
                  - generic [ref=e240]: Phụ huynh bé An
                - generic [ref=e241]: 19:45
              - generic [ref=e242]:
                - button "Lịch rảnh 2026-09-29 19:45–21:00" [ref=e243]:
                  - generic [ref=e244]: 19:45
                  - strong [ref=e246]: Lịch rảnh
                  - generic [ref=e247]: 21:00
                - button "Xóa lịch rảnh 2026-09-29 19:45" [ref=e248] [cursor=pointer]
            - button "Toán L.A 2026-09-30 14:30–15:15" [ref=e254] [cursor=pointer]:
              - generic [ref=e255]: 14:30
              - strong [ref=e257]: Toán
              - generic [ref=e258]: 15:15
            - generic [ref=e259]:
              - button "Tiếng Anh P.K 2026-10-01 08:30–09:15" [ref=e261] [cursor=pointer]:
                - generic [ref=e262]: 08:30
                - strong [ref=e264]: Tiếng Anh
                - generic [ref=e265]: 09:15
              - button "Tiếng Anh Nguyễn Minh Anh · Hoàn tất 2026-10-01 18:00–18:45" [ref=e267] [cursor=pointer]:
                - generic [ref=e268]: 18:00
                - strong [ref=e270]: Tiếng Anh
                - generic [ref=e271]: 18:45
              - button "Toán lớp 8 Phụ huynh bé An 2026-10-01 18:15–19:45" [ref=e273] [cursor=pointer]:
                - generic [ref=e274]: 18:15
                - generic [ref=e275]:
                  - strong [ref=e276]: Toán lớp 8
                  - generic [ref=e277]: Phụ huynh bé An
                - generic [ref=e278]: 19:45
              - generic [ref=e279]:
                - button "Lịch rảnh 2026-10-01 19:45–21:00" [ref=e280]:
                  - generic [ref=e281]: 19:45
                  - strong [ref=e283]: Lịch rảnh
                  - generic [ref=e284]: 21:00
                - button "Xóa lịch rảnh 2026-10-01 19:45" [ref=e285] [cursor=pointer]
            - generic [ref=e289]:
              - button "Vật lý H.N 2026-10-02 13:00–13:45" [ref=e291] [cursor=pointer]:
                - generic [ref=e292]: 13:00
                - strong [ref=e294]: Vật lý
                - generic [ref=e295]: 13:45
              - generic [ref=e296]:
                - button "Lịch rảnh 2026-10-02 18:15–19:00" [ref=e297]:
                  - generic [ref=e298]: 18:15
                  - strong [ref=e300]: Lịch rảnh
                  - generic [ref=e301]: 19:00
                - button "Xóa lịch rảnh 2026-10-02 18:15" [ref=e302] [cursor=pointer]
              - button "IELTS Học sinh THPT · Hoàn tất 2026-10-02 19:00–19:45" [ref=e307] [cursor=pointer]:
                - generic [ref=e308]: 19:00
                - strong [ref=e310]: IELTS
                - generic [ref=e311]: 19:45
              - generic [ref=e312]:
                - button "Lịch rảnh 2026-10-02 19:45–22:00" [ref=e313]:
                  - generic [ref=e314]: 19:45
                  - strong [ref=e316]: Lịch rảnh
                  - generic [ref=e317]: 22:00
                - button "Xóa lịch rảnh 2026-10-02 19:45" [ref=e318] [cursor=pointer]
            - generic [ref=e322]:
              - button "Tiếng Anh Ngọc Lan · Hoàn tất 2026-10-03 09:00–09:45" [ref=e324] [cursor=pointer]:
                - generic [ref=e325]: 09:00
                - strong [ref=e327]: Tiếng Anh
                - generic [ref=e328]: 09:45
              - generic [ref=e329]:
                - button "Lịch rảnh 2026-10-03 09:45–12:00" [ref=e330]:
                  - generic [ref=e331]: 09:45
                  - strong [ref=e333]: Lịch rảnh
                  - generic [ref=e334]: 12:00
                - button "Xóa lịch rảnh 2026-10-03 09:45" [ref=e335] [cursor=pointer]
              - button "Tiếng Anh M.K 2026-10-03 16:45–17:30" [ref=e340] [cursor=pointer]:
                - generic [ref=e341]: 16:45
                - strong [ref=e343]: Tiếng Anh
                - generic [ref=e344]: 17:30
        - group [ref=e346]:
          - generic "An toàn buổi dạy · Bản demo" [ref=e347] [cursor=pointer]
          - region "Khiên an toàn gia sư" [ref=e351]:
            - generic [ref=e353]:
              - heading "Khiên An Toàn Gia Sư (Tutor Safety Shield)" [level=2] [ref=e354]
              - paragraph [ref=e358]: Ghi nhận Check-in/out và cảnh báo trong bản demo. Giữ SOS 3 giây; không gửi GPS, SMS hoặc gọi tự động.
            - generic [ref=e359]:
              - article [ref=e360]:
                - generic [ref=e361]:
                  - generic [ref=e362]: Tiếng Anh · P.K
                  - generic [ref=e363]:
                    - generic [ref=e364]: Thứ 5, 01/10 (08:30 – 09:15)
                    - generic [ref=e368]: Địa điểm minh họa
                - generic [ref=e372]:
                  - button "Bắt đầu di chuyển" [ref=e373] [cursor=pointer]
                  - button "Check-in an toàn" [ref=e376] [cursor=pointer]
                  - button "Check-out ra về" [ref=e380] [cursor=pointer]
                  - button "Chia sẻ buổi dạy" [ref=e383] [cursor=pointer]
                  - button "SOS KHẨN CẤP" [ref=e390] [cursor=pointer]
              - article [ref=e396]:
                - generic [ref=e397]:
                  - generic [ref=e398]: Toán · L.A
                  - generic [ref=e399]:
                    - generic [ref=e400]: Thứ 4, 30/09 (14:30 – 15:15)
                    - generic [ref=e404]: Địa điểm minh họa
                - generic [ref=e408]:
                  - button "Bắt đầu di chuyển" [ref=e409] [cursor=pointer]
                  - button "Check-in an toàn" [ref=e412] [cursor=pointer]
                  - button "Check-out ra về" [ref=e416] [cursor=pointer]
                  - button "Chia sẻ buổi dạy" [ref=e419] [cursor=pointer]
                  - button "SOS KHẨN CẤP" [ref=e426] [cursor=pointer]
              - article [ref=e432]:
                - generic [ref=e433]:
                  - generic [ref=e434]: Tiếng Anh · M.K
                  - generic [ref=e435]:
                    - generic [ref=e436]: Thứ 7, 03/10 (16:45 – 17:30)
                    - generic [ref=e440]: Địa điểm minh họa
                - generic [ref=e444]:
                  - button "Bắt đầu di chuyển" [ref=e445] [cursor=pointer]
                  - button "Check-in an toàn" [ref=e448] [cursor=pointer]
                  - button "Check-out ra về" [ref=e452] [cursor=pointer]
                  - button "Chia sẻ buổi dạy" [ref=e455] [cursor=pointer]
                  - button "SOS KHẨN CẤP" [ref=e462] [cursor=pointer]
              - article [ref=e468]:
                - generic [ref=e469]:
                  - generic [ref=e470]: Toán lớp 8 · Phụ huynh bé An
                  - generic [ref=e471]:
                    - generic [ref=e472]: Thứ 3, 29/09 (18:15 – 19:45)
                    - generic [ref=e476]: Bình Thạnh
                - generic [ref=e480]:
                  - button "Bắt đầu di chuyển" [ref=e481] [cursor=pointer]
                  - button "Check-in an toàn" [ref=e484] [cursor=pointer]
                  - button "Check-out ra về" [ref=e488] [cursor=pointer]
                  - button "Chia sẻ buổi dạy" [ref=e491] [cursor=pointer]
                  - button "SOS KHẨN CẤP" [ref=e498] [cursor=pointer]
              - article [ref=e504]:
                - generic [ref=e505]:
                  - generic [ref=e506]: Toán lớp 8 · Phụ huynh bé An
                  - generic [ref=e507]:
                    - generic [ref=e508]: Thứ 5, 01/10 (18:15 – 19:45)
                    - generic [ref=e512]: Bình Thạnh
                - generic [ref=e516]:
                  - button "Bắt đầu di chuyển" [ref=e517] [cursor=pointer]
                  - button "Check-in an toàn" [ref=e520] [cursor=pointer]
                  - button "Check-out ra về" [ref=e524] [cursor=pointer]
                  - button "Chia sẻ buổi dạy" [ref=e527] [cursor=pointer]
                  - button "SOS KHẨN CẤP" [ref=e534] [cursor=pointer]
        - paragraph [ref=e540]: Timeline hiển thị 06:00–24:00; lịch rảnh và buổi học dùng ngày cùng giờ bắt đầu và kết thúc. Dữ liệu được mô phỏng trong prototype.
    - contentinfo [ref=e541]:
      - generic [ref=e542]:
        - link "TutorNearMe" [ref=e543] [cursor=pointer]:
          - /url: /tutor/dashboard
        - paragraph [ref=e544]: Nền tảng kết nối học viên và gia sư.
      - navigation "Liên kết hỗ trợ gia sư" [ref=e545]:
        - link "Trợ giúp & an toàn" [ref=e546] [cursor=pointer]:
          - /url: /help
        - link "Hồ sơ gia sư" [ref=e547] [cursor=pointer]:
          - /url: /tutor/profile
        - link "Yêu cầu học" [ref=e548] [cursor=pointer]:
          - /url: /tutor/requests
        - link "Thu nhập" [ref=e549] [cursor=pointer]:
          - /url: /tutor/income
      - generic [ref=e550]: Bản demo giao diện · Dữ liệu lưu trên trình duyệt
  - complementary "Widget nhắn tin nhanh" [ref=e551]:
    - button "Mở cửa sổ trò chuyện" [ref=e552] [cursor=pointer]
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