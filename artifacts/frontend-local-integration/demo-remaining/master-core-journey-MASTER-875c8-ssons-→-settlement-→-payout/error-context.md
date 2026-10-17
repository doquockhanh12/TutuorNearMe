# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: master-core-journey.spec.js >> MASTER-CORE UI post → moderation → application → private offer → deposit → lessons → settlement → payout
- Location: tests\e2e\master-core-journey.spec.js:10:1

# Error details

```
TimeoutError: locator.fill: Timeout 15000ms exceeded.
Call log:
  - waiting for getByLabel('Học phí đề xuất của bạn (VNĐ / buổi học) *')

```

# Page snapshot

```yaml
- generic [ref=f3e2]:
  - generic [ref=f3e3]:
    - banner [ref=f3e4]:
      - generic [ref=f3e5]:
        - generic [ref=f3e6]:
          - link "TutorNearMe Cổng Gia Sư" [ref=f3e7] [cursor=pointer]:
            - /url: /tutor/dashboard
            - generic [ref=f3e12]:
              - generic [ref=f3e13]: TutorNearMe
              - generic [ref=f3e14]: Cổng Gia Sư
          - navigation "Điều hướng chính cổng gia sư" [ref=f3e15]:
            - link "Bàn làm việc" [ref=f3e16] [cursor=pointer]:
              - /url: /tutor/dashboard
            - link "Tìm lớp mới" [ref=f3e18] [cursor=pointer]:
              - /url: /tutor/find-students
            - link "Lớp dạy" [ref=f3e20] [cursor=pointer]:
              - /url: /tutor/classes
            - link "Thời khóa biểu" [ref=f3e22] [cursor=pointer]:
              - /url: /tutor/timetable
            - link "Ví thu nhập" [ref=f3e24] [cursor=pointer]:
              - /url: /tutor/wallet
            - link "Tin nhắn" [ref=f3e26] [cursor=pointer]:
              - /url: /messages
        - generic [ref=f3e28]:
          - button "Chuyển sang Học viên" [disabled] [ref=f3e29]
          - button "Thông báo" [ref=f3e35] [cursor=pointer]:
            - generic [ref=f3e39]: "1"
          - link "Ảnh đại diện của Trần Gia Bảo giabao" [ref=f3e40] [cursor=pointer]:
            - /url: /tutor/profile
            - img "Ảnh đại diện của Trần Gia Bảo" [ref=f3e42]:
              - generic [aria-hidden] [ref=f3e43]: GB
            - generic [ref=f3e44]: giabao
          - button "Đăng xuất" [ref=f3e45] [cursor=pointer]
    - main [ref=f3e49]:
      - navigation "Đường dẫn trang" [ref=f3e50]:
        - link "Bàn làm việc" [ref=f3e51] [cursor=pointer]:
          - /url: /tutor/dashboard
        - generic [ref=f3e57]: Tìm lớp mới
      - generic [ref=f3e59]:
        - heading "Tìm lớp mới" [level=1] [ref=f3e60]
        - paragraph [ref=f3e61]: Kết nối với học viên và phụ huynh có nhu cầu học tập phù hợp.
      - generic [ref=f3e62]:
        - generic [ref=f3e63]:
          - generic [ref=f3e64]:
            - text: CƠ HỘI GIẢNG DẠY
            - heading "Khám phá lớp học phù hợp với bạn" [level=2] [ref=f3e65]
            - paragraph [ref=f3e66]: 4 tin lớp trong dữ liệu demo. Học phí và lịch học do người tạo lớp quyết định.
          - link "Lịch rảnh của tôi" [ref=f3e67] [cursor=pointer]:
            - /url: /tutor/timetable
        - tablist "Bảng tin lớp và ứng tuyển" [ref=f3e70]:
          - tab "Bảng tin Lớp học Mới (4)" [selected] [ref=f3e71] [cursor=pointer]
          - tab "Đơn ứng tuyển của tôi (1)" [ref=f3e72] [cursor=pointer]
        - region "Bộ lọc tìm lớp" [ref=f3e73]:
          - searchbox "Tìm lớp học" [ref=f3e78]
          - generic [ref=f3e79]:
            - generic [ref=f3e80]:
              - text: Môn học
              - combobox "Môn học" [ref=f3e81] [cursor=pointer]:
                - option "Tất cả môn học" [selected]
                - option "Tiếng Anh"
                - option "Toán"
                - option "Vật lý"
            - generic [ref=f3e82]:
              - text: Cấp học
              - combobox "Cấp học" [ref=f3e83] [cursor=pointer]:
                - option "Tất cả cấp học" [selected]
                - option "Lớp 9"
                - option "Lớp 8"
                - option "Lớp 11"
            - generic [ref=f3e84]:
              - text: Hình thức
              - combobox "Hình thức" [ref=f3e85] [cursor=pointer]:
                - option "Tất cả hình thức" [selected]
                - option "Trực tiếp"
                - option "Trực tuyến"
            - generic [ref=f3e86]:
              - text: Học phí tối đa / buổi
              - combobox "Học phí tối đa / buổi" [ref=f3e87] [cursor=pointer]:
                - option "100.000đ"
                - option "150.000đ"
                - option "200.000đ"
                - option "300.000đ"
                - option "500.000đ" [selected]
          - group [ref=f3e88]:
            - generic "Bộ lọc nâng cao · Chọn nhiều môn và khu vực" [ref=f3e89] [cursor=pointer]
          - generic [ref=f3e90]:
            - generic [ref=f3e91]: "Lọc bán kính chưa khả dụng: chưa có dữ liệu tọa độ được xác minh."
            - button "Xóa bộ lọc" [ref=f3e95] [cursor=pointer]
        - generic [ref=f3e96]:
          - heading "Lớp học đang tuyển gia sư 4 lớp" [level=2] [ref=f3e97]:
            - text: Lớp học đang tuyển gia sư
            - generic [ref=f3e98]: 4 lớp
          - generic [ref=f3e99]:
            - text: Sắp xếp
            - combobox "Sắp xếp" [ref=f3e100] [cursor=pointer]:
              - option "Mới nhất" [selected]
              - option "Học phí cao nhất"
        - region "Danh sách lớp học mở" [ref=f3e101]:
          - article [ref=f3e102]:
            - generic [ref=f3e103]:
              - generic [ref=f3e104]: Vật lý
              - generic [ref=f3e107]: "Mã #post-103"
            - heading "Vật lý – Lớp 11" [level=3] [ref=f3e108]
            - paragraph [ref=f3e109]: "Học viên: Lê Hoàng Nam"
            - generic [ref=f3e110]:
              - generic [ref=f3e111]: 45 Võ Văn Tần, P.6, Quận 3
              - generic [ref=f3e115]: Thứ 7 & Chủ nhật (09:00 - 10:30)
              - generic [ref=f3e118]: 0 đã ứng tuyển
              - generic [ref=f3e124]: Trực tiếp
            - generic [ref=f3e125]:
              - generic [ref=f3e126]: Học phí cố định
              - strong [ref=f3e127]: Chưa có học phí cố định
            - paragraph [ref=f3e128]: Nắm vững kiến thức điện xoay chiều và dao động điều hòa
            - generic [ref=f3e129]:
              - button "Báo cáo tin đáng ngờ" [ref=f3e130] [cursor=pointer]
              - button "Ứng tuyển nhận lớp" [disabled] [ref=f3e133]
            - generic [ref=f3e137]: "Đăng lúc: 05-10 · Tin cũ cần bổ sung học phí cố định trước khi ứng tuyển."
          - article [ref=f3e138]:
            - generic [ref=f3e139]:
              - generic [ref=f3e140]: Tiếng Anh
              - generic [ref=f3e143]: "Mã #post-1791154811316-nt3j"
            - heading "Tiếng Anh – Lớp 9" [level=3] [ref=f3e144]
            - paragraph [ref=f3e145]: "Học viên: Nguyễn Minh Anh"
            - generic [ref=f3e146]:
              - generic [ref=f3e147]: Trực tuyến
              - generic [ref=f3e151]: Thứ 3, 06/10 · 18:00–18:45 · Thứ 3, 06/10 · 18:45–19:30
              - generic [ref=f3e154]: 0 đã ứng tuyển
              - generic [ref=f3e160]: Trực tuyến
            - generic [ref=f3e161]:
              - generic [ref=f3e162]: Học phí cố định
              - strong [ref=f3e163]:
                - text: 220.000đ
                - generic [ref=f3e164]: / buổi
            - paragraph [ref=f3e165]: "Kiểm thử hành trình Master: Luyện đề thi tuyển sinh vào lớp 10 chuyên Anh"
            - generic [ref=f3e166]:
              - button "Báo cáo tin đáng ngờ" [ref=f3e167] [cursor=pointer]
              - button "Ứng tuyển nhận lớp" [ref=f3e170] [cursor=pointer]
            - generic [ref=f3e174]: "Đăng lúc: 05-10"
          - article [ref=f3e175]:
            - generic [ref=f3e176]:
              - generic [ref=f3e177]: Tiếng Anh
              - generic [ref=f3e180]: "Mã #post-102"
            - heading "Tiếng Anh – Lớp 9" [level=3] [ref=f3e181]
            - paragraph [ref=f3e182]: "Học viên: Trần Thu Hà"
            - generic [ref=f3e183]:
              - generic [ref=f3e184]: Học qua Google Meet
              - generic [ref=f3e188]: Thứ 2, Thứ 4, Thứ 6 (19:30 - 21:00)
              - generic [ref=f3e191]: 1 đã ứng tuyển
              - generic [ref=f3e197]: Trực tuyến
            - generic [ref=f3e198]:
              - generic [ref=f3e199]: Học phí cố định
              - strong [ref=f3e200]: Chưa có học phí cố định
            - paragraph [ref=f3e201]: Luyện đề thi tuyển sinh vào lớp 10 chuyên Anh
            - generic [ref=f3e202]:
              - button "Báo cáo tin đáng ngờ" [ref=f3e203] [cursor=pointer]
              - button "Ứng tuyển nhận lớp" [disabled] [ref=f3e206]
            - generic [ref=f3e210]: "Đăng lúc: 04-10 · Tin cũ cần bổ sung học phí cố định trước khi ứng tuyển."
          - article [ref=f3e211]:
            - generic [ref=f3e212]:
              - generic [ref=f3e213]: Toán
              - generic [ref=f3e216]: "Mã #post-101"
            - heading "Toán – Lớp 8" [level=3] [ref=f3e217]
            - paragraph [ref=f3e218]: "Học viên: Nguyễn Minh Anh"
            - generic [ref=f3e219]:
              - generic [ref=f3e220]: 123 Điện Biên Phủ, P.15, Bình Thạnh
              - generic [ref=f3e224]: Thứ 3 và Thứ 5 (18:30 - 20:00)
              - generic [ref=f3e227]: 2 đã ứng tuyển
              - generic [ref=f3e233]: Trực tiếp
            - generic [ref=f3e234]:
              - generic [ref=f3e235]: Học phí cố định
              - strong [ref=f3e236]:
                - text: 220.000đ
                - generic [ref=f3e237]: / buổi
            - paragraph [ref=f3e238]: Lấy lại căn bản hình học không gian và ôn thi giữa kỳ
            - generic [ref=f3e239]:
              - button "Báo cáo tin đáng ngờ" [ref=f3e240] [cursor=pointer]
              - button "Đã nộp đơn ứng tuyển" [disabled] [ref=f3e243]
            - generic [ref=f3e247]: "Đăng lúc: 03-10"
        - generic [ref=f3e248]:
          - text: AN TOÀN GIẢNG DẠY
          - heading "An tâm giảng dạy cùng TutorNearMe" [level=2] [ref=f3e249]
          - generic [ref=f3e250]:
            - article [ref=f3e251]:
              - heading "Không chuyển phí giữ chỗ" [level=3] [ref=f3e254]
              - paragraph [ref=f3e255]: Không chuyển tiền nhận lớp ngoài ứng dụng. Báo cáo ngay tin đăng đáng ngờ.
            - article [ref=f3e256]:
              - heading "Lịch và học phí rõ ràng" [level=3] [ref=f3e259]
              - paragraph [ref=f3e260]: Đọc kỹ thời gian và học phí cố định trước khi ứng tuyển. Không thương lượng giá hoặc lịch.
            - article [ref=f3e261]:
              - heading "Dữ liệu minh bạch" [level=3] [ref=f3e265]
              - paragraph [ref=f3e266]: Đây là giao diện demo. Không có thanh toán, định vị hoặc bảo đảm ký quỹ thực tế.
      - dialog [ref=f3e268]:
        - generic [ref=f3e269]:
          - generic [ref=f3e270]:
            - text: ỨNG TUYỂN NHẬN LỚP
            - heading "Tiếng Anh – Lớp 9" [level=2] [ref=f3e271]
          - button "Đóng bảng ứng tuyển" [active] [ref=f3e272] [cursor=pointer]
        - paragraph [ref=f3e276]: "Phụ huynh: Nguyễn Minh Anh"
        - generic [ref=f3e277]:
          - generic [ref=f3e278]: Học phí cố định của lớp
          - strong [ref=f3e279]: 220.000đ / buổi
        - paragraph [ref=f3e280]: "Lịch học: Thứ 3, 06/10 · 18:00–18:45 · Thứ 3, 06/10 · 18:45–19:30. Ứng tuyển không giữ chỗ lịch rảnh; lịch chỉ được xác nhận khi phụ huynh chấp nhận."
        - generic [ref=f3e281]:
          - generic [ref=f3e282]: Lời nhắn gửi phụ huynh & Giới thiệu phương pháp dạy *
          - textbox "Lời nhắn gửi phụ huynh & Giới thiệu phương pháp dạy *" [ref=f3e283]: Chào phụ huynh, tôi là Trần Gia Bảo. Tôi mong được đồng hành cùng học viên môn Tiếng Anh.
          - generic [ref=f3e284]:
            - button "Hủy" [ref=f3e285] [cursor=pointer]
            - button "Gửi hồ sơ ứng tuyển" [ref=f3e286] [cursor=pointer]
    - contentinfo [ref=f3e290]:
      - generic [ref=f3e291]:
        - link "TutorNearMe" [ref=f3e292] [cursor=pointer]:
          - /url: /tutor/dashboard
        - paragraph [ref=f3e293]: Nền tảng kết nối học viên và gia sư.
      - navigation "Liên kết hỗ trợ gia sư" [ref=f3e294]:
        - link "Trợ giúp & an toàn" [ref=f3e295] [cursor=pointer]:
          - /url: /help
        - link "Hồ sơ gia sư" [ref=f3e296] [cursor=pointer]:
          - /url: /tutor/profile
        - link "Yêu cầu học" [ref=f3e297] [cursor=pointer]:
          - /url: /tutor/requests
        - link "Thu nhập" [ref=f3e298] [cursor=pointer]:
          - /url: /tutor/income
      - generic [ref=f3e299]: Bản demo giao diện · Dữ liệu lưu trên trình duyệt
  - complementary "Widget nhắn tin nhanh" [ref=f3e300]:
    - button "Mở cửa sổ trò chuyện" [ref=f3e301] [cursor=pointer]
```

# Test source

```ts
  1   | import { test, expect } from '@playwright/test';
  2   | import { createDemoState, DOMAIN_STORAGE_KEY } from '../../src/features/domain/demoDomain.js';
  3   | import { getBookableRanges, isFutureSession, proposalLabel, timeLabel, shortDate } from '../../src/data/tutorSchedule.js';
  4   | import { bookableSessions } from '../../src/features/learner/profileSelection.js';
  5   | import { resetDemo, login, logout, fixedTime, confirmLearnerPost } from './demoHelpers.js';
  6   | 
  7   | // Storage is initialized once by resetDemo. Every subsequent mutation is a UI action.
  8   | const readState = page => page.evaluate(key => JSON.parse(localStorage.getItem(key)), DOMAIN_STORAGE_KEY);
  9   | 
  10  | test('MASTER-CORE UI post → moderation → application → private offer → deposit → lessons → settlement → payout', async ({ page }) => {
  11  |   test.setTimeout(120_000);
  12  |   page.setDefaultTimeout(15_000);
  13  |   await page.setViewportSize({ width: 1440, height: 1000 });
  14  |   const errors = [];
  15  |   page.on('pageerror', error => errors.push(error.message));
  16  |   const seed = createDemoState(fixedTime);
  17  |   const learner = seed.users.find(user => user.username === 'minhanh');
  18  |   const tutor = seed.users.find(user => user.username === 'giabao');
  19  |   const admin = seed.users.find(user => user.role === 'admin');
  20  |   const profile = seed.profiles.find(item => item.accountId === tutor.id);
  21  |   const exemplar = seed.classPosts.find(post => post.subject === profile.subjects[0]);
  22  |   const sessions = bookableSessions(getBookableRanges(seed.availability, seed.lessons, profile.id), profile.sessionMinutes)
  23  |     .filter(session => isFutureSession(session, fixedTime)).slice(0, 2);
  24  |   expect(sessions).toHaveLength(2);
  25  |   expect(sessions.every(session => session.end - session.start === 45)).toBe(true);
  26  |   const goal = `Kiểm thử hành trình Master: ${exemplar.learningGoal}`;
  27  |   await resetDemo(page, { state: seed });
  28  |   await login(page, learner.username, '/learner/post-class');
  29  | 
  30  |   await test.step('Learner creates a pending English class using canonical fee and concrete future dates', async () => {
  31  |     await page.getByLabel('Môn học cần tìm gia sư *').fill(profile.subjects[0]);
  32  |     await page.getByLabel('Khối lớp học viên *').selectOption(exemplar.grade);
  33  |     await page.getByRole('button', { name: /Trực tuyến \(Online\)/ }).click();
  34  |     for (const session of sessions) {
  35  |       await page.getByLabel('Ngày học mong muốn').fill(session.date);
  36  |       await page.getByLabel('Giờ bắt đầu', { exact: true }).fill(timeLabel(session.start));
  37  |       await page.getByLabel('Thời lượng buổi học').selectOption('45');
  38  |       await page.getByRole('button', { name: 'Thêm buổi học', exact: true }).click();
  39  |     }
  40  |     await page.locator('#class-budget').fill(String(profile.price));
  41  |     await page.locator('#class-goal').fill(goal);
  42  |     await confirmLearnerPost(page);
  43  |     await expect(page.locator('main')).toContainText('Chờ kiểm duyệt');
  44  |   });
  45  | 
  46  |   const created = (await readState(page)).classPosts.find(post => post.learningGoal === goal);
  47  |   expect(created).toMatchObject({ learnerId: learner.id, subject: profile.subjects[0], moderationStatus: 'pending' });
  48  |   expect(created.proposals).toEqual(sessions);
  49  | 
  50  |   await test.step('Admin approves the new post and Tutor submits an application', async () => {
  51  |     await logout(page);
  52  |     await login(page, tutor.username, '/tutor/find-students');
  53  |     await expect(page.locator('.tutor-find__class').filter({ hasText: goal })).toHaveCount(0);
  54  |     await logout(page);
  55  |     await login(page, admin.username, '/admin/classes');
  56  |     await page.getByRole('button', { name: 'Chờ kiểm duyệt', exact: true }).click();
  57  |     const row = page.locator('tbody tr').filter({ hasText: profile.subjects[0] }).filter({ hasText: exemplar.grade });
  58  |     await expect(row).toHaveCount(1);
  59  |     await row.getByRole('button', { name: 'Duyệt hiển thị', exact: true }).click();
  60  |     await expect.poll(async () => (await readState(page)).classPosts.find(post => post.id === created.id).moderationStatus).toBe('approved');
  61  |     await logout(page);
  62  |     await login(page, tutor.username, '/tutor/find-students');
  63  |     const card = page.locator('.tutor-find__class').filter({ hasText: goal });
  64  |     await expect(card).toBeVisible();
  65  |     await card.getByRole('button', { name: 'Ứng tuyển nhận lớp', exact: true }).click();
> 66  |     await page.getByLabel('Học phí đề xuất của bạn (VNĐ / buổi học) *').fill(String(profile.price));
      |                                                                         ^ TimeoutError: locator.fill: Timeout 15000ms exceeded.
  67  |     await page.getByLabel('Lời nhắn gửi phụ huynh & Giới thiệu phương pháp dạy *').fill(`Kiểm thử ứng tuyển: ${profile.intro}`);
  68  |     await page.getByRole('button', { name: 'Gửi hồ sơ ứng tuyển', exact: true }).click();
  69  |     await expect(page.getByRole('dialog')).toHaveCount(0);
  70  |   });
  71  | 
  72  |   const application = (await readState(page)).proposals.find(item => item.classPostId === created.id && item.tutorId === tutor.id);
  73  |   expect(application).toBeTruthy();
  74  | 
  75  |   await test.step('Learner selects that Tutor without booking early and sends a private message', async () => {
  76  |     await logout(page);
  77  |     await login(page, learner.username, '/learner/my-classes');
  78  |     const card = page.locator('.learner-owned-card').filter({ hasText: goal });
  79  |     await card.getByRole('button', { name: /hồ sơ ứng tuyển/ }).click();
  80  |     const candidate = page.locator('.learner-application').filter({ hasText: profile.name });
  81  |     await candidate.getByRole('button', { name: 'Chọn gia sư này', exact: true }).click();
  82  |     await expect(card).toContainText('Đã chọn · Chờ chốt lớp demo');
  83  |     const selected = await readState(page);
  84  |     expect(selected.classPosts.find(post => post.id === created.id)).toMatchObject({ status: 'awaiting_deposit', selectedProposalId: application.id });
  85  |     expect(selected.lessons.map(lesson => lesson.id)).toEqual(seed.lessons.map(lesson => lesson.id));
  86  |     expect(selected.wallets[learner.id].availableBalance).toBe(seed.wallets[learner.id].availableBalance);
  87  |     await page.getByRole('link', { name: 'Mở hội thoại demo', exact: true }).click();
  88  |     await expect(page).toHaveURL(/\/messages\?thread=/);
  89  |     await page.getByLabel('Nội dung tin nhắn', { exact: true }).fill('Tin nhắn kiểm thử riêng: xác nhận hai buổi học đã chọn.');
  90  |     await page.getByRole('button', { name: 'Gửi', exact: true }).click();
  91  |     await expect(page.locator('.chat-messages-stream')).toContainText('Tin nhắn kiểm thử riêng');
  92  |   });
  93  | 
  94  |   const thread = (await readState(page)).chatThreads.find(item => item.classPostId === created.id);
  95  |   expect(thread.participants.slice().sort()).toEqual([learner.id, tutor.id].sort());
  96  |   const threadRoute = `/messages?thread=${encodeURIComponent(thread.id)}`;
  97  | 
  98  |   await test.step('Tutor reads the same private message and sends a concrete two-session offer', async () => {
  99  |     await page.goto('/learner/my-classes'); await logout(page);
  100 |     await login(page, tutor.username, '/tutor/dashboard');
  101 |     await page.goto(threadRoute);
  102 |     await expect(page.locator('.chat-messages-stream')).toContainText('Tin nhắn kiểm thử riêng');
  103 |     await page.getByRole('button', { name: 'Gửi Đề xuất Học phí', exact: true }).first().click();
  104 |     await page.getByLabel('Môn học', { exact: true }).fill(profile.subjects[0]);
  105 |     await page.getByLabel('Khối lớp / Trình độ').fill(exemplar.grade);
  106 |     await page.getByLabel('Số buổi học', { exact: true }).fill('2');
  107 |     await page.getByLabel('Học phí / buổi (VNĐ)').fill(String(profile.price));
  108 |     await page.getByLabel('Lịch học dự kiến').fill(sessions.map(proposalLabel).join(' · '));
  109 |     for (const session of sessions) await page.getByRole('dialog').getByRole('checkbox', { name: proposalLabel(session), exact: true }).check();
  110 |     await page.getByRole('button', { name: 'Xác nhận gửi đề xuất', exact: true }).click();
  111 |     await expect(page.getByRole('dialog')).toHaveCount(0);
  112 |   });
  113 | 
  114 |   const sent = (await readState(page)).messages.find(message => message.threadId === thread.id && message.type === 'custom_offer');
  115 |   expect(sent.offerData.proposals).toEqual(sessions);
  116 |   const beforeDeposit = await readState(page);
  117 |   await test.step('Learner deposits from existing balance and both roles share exact Request/Lesson/Escrow IDs', async () => {
  118 |     await page.goto('/tutor/dashboard'); await logout(page);
  119 |     await login(page, learner.username, '/learner/my-classes'); await page.goto(threadRoute);
  120 |     const offer = page.getByTestId('custom-offer-card');
  121 |     await expect(offer).toHaveCount(1);
  122 |     await offer.getByRole('button', { name: 'Đồng ý & Đặt cọc ngay', exact: true }).click();
  123 |     await page.getByRole('button', { name: 'Xác nhận đặt cọc', exact: true }).click();
  124 |     await expect(offer.locator('[data-status="accepted"]')).toBeVisible();
  125 |   });
  126 |   const paid = await readState(page);
  127 |   const request = paid.requests.find(item => item.threadId === thread.id);
  128 |   const booked = paid.lessons.filter(lesson => lesson.requestId === request.id);
  129 |   const escrow = paid.escrowTransactions.find(item => item.id === request.escrowId);
  130 |   expect(booked).toHaveLength(2);
  131 |   expect(escrow.lessonIds).toEqual(booked.map(lesson => lesson.id));
  132 |   expect(request).toMatchObject({ learnerId: learner.id, tutorId: profile.id, classPostId: created.id, status: 'accepted', sessionFee: profile.price });
  133 |   expect(paid.classPosts.find(post => post.id === created.id)).toMatchObject({ status: 'matched', requestId: request.id, escrowId: escrow.id });
  134 |   expect(paid.proposals.find(item => item.id === application.id).status).toBe('matched');
  135 |   expect(escrow).toMatchObject({ learnerId: learner.id, tutorId: tutor.id, amount: profile.price * 2, status: 'held' });
  136 |   expect(paid.wallets[learner.id].availableBalance).toBe(beforeDeposit.wallets[learner.id].availableBalance - escrow.amount);
  137 |   for (const lesson of booked) expect(lesson).toMatchObject({ learnerId: learner.id, tutorId: profile.id, sessionFee: profile.price, escrowId: escrow.id, status: 'confirmed' });
  138 | 
  139 |   await test.step('Tutor completes those same Lesson IDs and receives only their linked allocation', async () => {
  140 |     await page.goto('/learner/schedule');
  141 |     for (const lesson of booked) await expect(page.locator('.stitch-upcoming').filter({ hasText: lesson.subject }).filter({ hasText: `${timeLabel(lesson.start)}–${timeLabel(lesson.end)}` })).toBeVisible();
  142 |     await logout(page); await login(page, tutor.username, '/tutor/timetable');
  143 |     for (const lesson of booked) {
  144 |       const blockName = `${lesson.subject} ${learner.fullName} ${lesson.date} ${timeLabel(lesson.start)}–${timeLabel(lesson.end)}`;
  145 |       await page.getByRole('button', { name: blockName, exact: true }).click();
  146 |       await expect(page.getByRole('dialog')).toContainText(profile.price.toLocaleString('vi-VN'));
  147 |       await page.getByRole('button', { name: 'Đánh dấu hoàn tất', exact: true }).click();
  148 |       await expect(page.getByRole('dialog')).toContainText('Đã đánh dấu hoàn tất');
  149 |       await page.keyboard.press('Escape');
  150 |       await expect(page.getByRole('dialog')).toHaveCount(0);
  151 |       await expect.poll(async () => (await readState(page)).lessons.find(item => item.id === lesson.id).status).toBe('completed');
  152 |     }
  153 |   });
  154 |   const completed = await readState(page);
  155 |   const settled = completed.escrowTransactions.find(item => item.id === escrow.id);
  156 |   expect(settled.status).toBe('disbursed');
  157 |   expect(settled.settlements.map(item => item.lessonId)).toEqual(booked.map(lesson => lesson.id));
  158 |   expect(settled.settlements.reduce((sum, item) => sum + item.amount, 0)).toBe(escrow.amount);
  159 |   const net = escrow.amount * (1 - escrow.platformFeePercent / 100);
  160 |   expect(completed.wallets[tutor.id].availableBalance).toBe(paid.wallets[tutor.id].availableBalance + net);
  161 |   expect(completed.escrowTransactions.filter(item => item.id !== escrow.id)).toEqual(paid.escrowTransactions.filter(item => item.id !== escrow.id));
  162 | 
  163 |   await test.step('Tutor requests a demo payout and Admin approves the same payout ID', async () => {
  164 |     await page.goto('/tutor/wallet');
  165 |     await page.getByRole('button', { name: 'Rút tiền về STK Ngân hàng', exact: true }).click();
  166 |     // Canonical demo bank details; no real banking action is performed.
```