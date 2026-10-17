# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: cancellation-completion.spec.js >> MASTER-NOSHOW actual negotiated paid offer resolves across Tutor and Learner without completing Income
- Location: tests\e2e\cancellation-completion.spec.js:74:1

# Error details

```
Error: expect(locator).toContainText(expected) failed

Locator: getByRole('dialog', { name: 'Chi tiết buổi học' })
Expected substring: "Tiếng Anh"
Timeout: 5000ms
Error: element(s) not found

Call log:
  - Expect "toContainText" getByRole('dialog', { name: 'Chi tiết buổi học' }) with timeout 5000ms
  - waiting for getByRole('dialog', { name: 'Chi tiết buổi học' })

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
  - text: LỊCH HỌC & LỚP TRỰC TUYẾN
  - heading "Thời khóa biểu tuần này" [level=1]
  - paragraph: Theo dõi lịch học, tài liệu và tiến độ của bạn. Phòng học và thanh toán hiện là demo.
  - strong: "1"
  - text: Buổi học tuần này
  - strong: "1"
  - text: Buổi học sắp tới
  - strong: "5"
  - text: Buổi đã hoàn tất
  - strong: "0"
  - text: Buổi có tài liệu
  - strong: Chủ động lịch học, theo dõi đúng buổi
  - paragraph: Chọn một buổi trong lịch để xem tiến độ, tài liệu và các thao tác demo liên quan.
  - region "Thời khóa biểu lịch học của học viên":
    - button "Tuần trước"
    - strong: "Tuần: 5/10/2026 – 11/10/2026"
    - button "Tuần sau"
    - text: Thời lượng mỗi buổi
    - combobox "Thời lượng mỗi buổi":
      - option "45 phút" [selected]
      - option "90 phút"
    - text: Chưa có lịch Lịch trống Buổi học
    - paragraph: Mở chi tiết một giờ bằng dấu + ở trục giờ; chọn buổi học trong bảng để xem tài liệu, vào phòng học Online hoặc đổi/hủy lịch.
    - region "Thời khóa biểu của bạn, cuộn ngang và dọc để xem đầy đủ":
      - text: Giờ
      - strong: Thứ 2
      - text: 05-10
      - strong: Thứ 3
      - text: 06-10
      - strong: Thứ 4
      - text: 07-10
      - strong: Thứ 5
      - text: 08-10
      - strong: Thứ 6
      - text: 09-10
      - strong: Thứ 7
      - text: 10-10
      - strong: CN
      - text: 11-10 06:00
      - button "Mở chi tiết 06:00"
      - text: 07:00
      - button "Mở chi tiết 07:00"
      - text: 08:00
      - button "Mở chi tiết 08:00"
      - text: 09:00
      - button "Mở chi tiết 09:00"
      - text: 10:00
      - button "Mở chi tiết 10:00"
      - text: 11:00
      - button "Mở chi tiết 11:00"
      - text: 12:00
      - button "Mở chi tiết 12:00"
      - text: 13:00
      - button "Mở chi tiết 13:00"
      - text: 14:00
      - button "Mở chi tiết 14:00"
      - text: 15:00
      - button "Mở chi tiết 15:00"
      - text: 16:00
      - button "Mở chi tiết 16:00"
      - text: 17:00
      - button "Mở chi tiết 17:00"
      - text: 18:00
      - button "Mở chi tiết 18:00"
      - text: 19:00
      - button "Mở chi tiết 19:00"
      - text: 20:00
      - button "Mở chi tiết 20:00"
      - text: 21:00
      - button "Mở chi tiết 21:00"
      - text: 22:00
      - button "Mở chi tiết 22:00"
      - text: 23:00
      - button "Mở chi tiết 23:00"
      - text: 24:00
      - button "Tiếng Anh Trần Gia Bảo · Đã hủy 2026-10-06 18:00–18:45":
        - text: 18:00
        - strong: Tiếng Anh
        - text: 18:45
      - button "Tiếng Anh Trần Gia Bảo · Đã lên lịch 2026-10-06 18:45–19:30":
        - text: 18:45
        - strong: Tiếng Anh
        - text: 19:30
    - paragraph: Timeline hiển thị 06:00–24:00; lịch học và buổi học dùng ngày cùng giờ bắt đầu và kết thúc. Dữ liệu được mô phỏng trong prototype.
    - heading "Buổi học sắp tới" [level=2]
    - button "Tiếng Anh Thứ 3, 06/10 · 18:45–19:30":
      - strong: Tiếng Anh
      - text: Thứ 3, 06/10 · 18:45–19:30
    - heading "Chủ động việc học mỗi ngày" [level=2]
    - paragraph: Mở từng buổi học để xem tài liệu, nộp bài và theo dõi nhận xét từ gia sư.
- complementary "Widget nhắn tin nhanh":
  - button "Mở cửa sổ trò chuyện": "1"
- dialog "Tiếng Anh":
  - button "Đóng cửa sổ"
  - banner:
    - text: CHI TIẾT BUỔI HỌC
    - heading "Tiếng Anh" [level=2]
    - text: "Thứ 3, 06/10 · 18:00 – 18:45 • Gia sư:"
    - strong: Trần Gia Bảo
    - text: "• Học phí:"
    - strong: 220.000 đ
  - button "Vào phòng học Online (Google Meet)"
  - text: "Prototype: không kết nối phòng học hay Google Meet thật."
  - heading "Tài liệu & Bài tập về nhà" [level=3]
  - paragraph: Gia sư chưa đính kèm tài liệu cho buổi học này.
  - text: Nộp bài tập
  - button "Nộp bài tập"
  - paragraph:
    - strong: "Nhận xét / Tiến độ:"
    - text: Chưa có nhận xét từ gia sư.
  - text: Gặp sự cố hoặc gia sư vắng mặt? Chỉ hoàn khoản ký quỹ demo còn giữ và liên kết với buổi học này. Lý do yêu cầu hoàn tiền
  - combobox "Lý do yêu cầu hoàn tiền":
    - option "Chọn sự cố đã xảy ra" [selected]
    - option "Gia sư vắng mặt"
    - option "Gia sư trễ từ 15 phút"
    - option "Buổi đầu không hài lòng"
  - button "Yêu cầu Hoàn tiền 100% vì Sự cố" [disabled]
```

# Test source

```ts
  4   | import { validOfferProposals } from '../offerTestHelpers.js';
  5   | import { resetDemo, login, logout, fixedTime } from './demoHelpers.js';
  6   | 
  7   | const runtime = page => page.evaluate(key => JSON.parse(localStorage.getItem(key)), DOMAIN_STORAGE_KEY);
  8   | const startTime = lesson => new Date(new Date(`${lesson.date}T00:00:00+07:00`).getTime() + lesson.start * 60000);
  9   | function paidFixture() {
  10  |   const seed = createDemoState(fixedTime);
  11  |   const paid = acceptDomainOffer(seed, 'msg-003', 'accepted', seed.users.find(u => u.id === 'demo-learner'), { proposals: validOfferProposals(seed, 2, fixedTime) }, fixedTime);
  12  |   expect(paid.ok, paid.error).toBe(true);
  13  |   return { state: paid.state, lesson: paid.state.lessons.find(l => l.id === paid.lessonIds[0]) };
  14  | }
  15  | async function openLesson(page, lesson) {
  16  |   await page.locator('.weekly-timeline').getByRole('button', { name: new RegExp(`${lesson.subject}.*${lesson.learner}`) }).first().click();
  17  |   return page.getByRole('dialog', { name: 'Chi tiết lớp học' });
  18  | }
  19  | async function checkDialog(page, dialog, width, tag) {
  20  |   const box = await dialog.boundingBox();
  21  |   expect(box.x).toBeGreaterThanOrEqual(0); expect(box.x + box.width).toBeLessThanOrEqual(width);
  22  |   const confirm = dialog.getByRole('button', { name: /Xác nhận .* demo/ });
  23  |   await confirm.scrollIntoViewIfNeeded();
  24  |   const target = await confirm.boundingBox();
  25  |   expect(target.x).toBeGreaterThanOrEqual(box.x); expect(target.x + target.width).toBeLessThanOrEqual(box.x + box.width);
  26  |   expect(await confirm.evaluate(el => { const r = el.getBoundingClientRect(); return el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)); })).toBe(true);
  27  |   await page.screenshot({ path: `playwright-report/cancellation-completion/${tag}-${width}.png` });
  28  | }
  29  | 
  30  | for (const [hours, threshold] of [[26, 3], [5, 1]]) test(`CANCEL-COMP-${hours===26?'01':'02'} actual Tutor cancellation ${hours}h settles only the owned lesson and warning policy`, async ({ page }) => {
  31  |   const { state, lesson } = paidFixture(); state.systemSettings.autoSuspendThreshold = threshold;
  32  |   const tutor = state.users.find(u => u.id === 'demo-tutor');
  33  |   await resetDemo(page, { state, referenceTime: new Date(startTime(lesson).getTime() - hours*3600000) });
  34  |   await login(page, 'giabao', '/tutor/timetable');
  35  |   const dialog = await openLesson(page, lesson);
  36  |   await dialog.getByRole('button', { name: 'Hủy buổi dạy', exact: true }).click();
  37  |   await expect(dialog).toContainText(hours===26?'không cảnh cáo':'thêm 1 cảnh cáo');
  38  |   await expect(dialog.getByRole('button', { name: 'Xác nhận hủy buổi dạy demo' })).toBeDisabled();
  39  |   await dialog.getByLabel('Tôi xác nhận xử lý buổi học trong bản demo').check();
  40  |   await dialog.getByRole('button', { name: 'Xác nhận hủy buổi dạy demo' }).click();
  41  |   await expect(dialog).toContainText('Đã hủy buổi dạy theo giờ bắt đầu thực tế');
  42  |   await expect(dialog.getByRole('button', { name: 'Đánh dấu hoàn tất' })).toHaveCount(0);
  43  |   const after = await runtime(page), account = after.users.find(u=>u.id===tutor.id);
  44  |   expect(account.warningCount).toBe(tutor.warningCount+(hours<24?1:0));
  45  |   expect(account.status).toBe(hours<24?'suspended':tutor.status);
  46  |   expect(after.wallets['demo-learner'].availableBalance).toBe(state.wallets['demo-learner'].availableBalance+lesson.sessionFee);
  47  |   expect(after.escrowTransactions[0].settlements).toHaveLength(1);
  48  |   await page.reload(); expect((await runtime(page)).lessons.find(l=>l.id===lesson.id).status).toBe('cancelled');
  49  | });
  50  | 
  51  | for (const width of [1440,1024,390]) test(`MASTER-NOSHOW confirmed lesson action, modal bounds and persisted compensation at ${width}px`, async ({ page }) => {
  52  |   const errors=[];page.on('pageerror',e=>errors.push(e.message));
  53  |   const {state,lesson}=paidFixture();
  54  |   await page.setViewportSize({width,height:900});
  55  |   await resetDemo(page,{state,referenceTime:new Date(startTime(lesson).getTime()+60000)});await login(page,'giabao','/tutor/timetable');
  56  |   const dialog=await openLesson(page,lesson);
  57  |   await expect(dialog.getByRole('button',{name:'Hủy buổi dạy',exact:true})).toHaveCount(0);
  58  |   await dialog.getByRole('button',{name:'Ghi nhận người học vắng mặt'}).click();
  59  |   await expect(dialog.getByRole('button',{name:'Xác nhận vắng mặt demo'})).toBeDisabled();
  60  |   await dialog.getByLabel('Tôi xác nhận xử lý buổi học trong bản demo').check();
  61  |   await checkDialog(page,dialog,width,'no-show-confirmation');
  62  |   await dialog.getByRole('button',{name:'Xác nhận vắng mặt demo'}).click();
  63  |   await expect(dialog).toContainText('chuyển 100% ký quỹ');
  64  |   await expect(dialog.getByRole('button',{name:'Ghi nhận người học vắng mặt'})).toHaveCount(0);
  65  |   await expect(dialog.getByRole('button',{name:'Đánh dấu hoàn tất'})).toHaveCount(0);
  66  |   const after=await runtime(page);
  67  |   expect(after.wallets['demo-tutor'].availableBalance).toBe(state.wallets['demo-tutor'].availableBalance+lesson.sessionFee);
  68  |   expect(after.escrowTransactions[0].settlements).toHaveLength(1);
  69  |   await page.keyboard.press('Escape');await expect(dialog).toHaveCount(0);
  70  |   await page.reload();expect((await runtime(page)).wallets['demo-tutor'].availableBalance).toBe(after.wallets['demo-tutor'].availableBalance);
  71  |   expect(errors).toEqual([]);
  72  | });
  73  | 
  74  | test('MASTER-NOSHOW actual negotiated paid offer resolves across Tutor and Learner without completing Income',async({page})=>{
  75  |   await resetDemo(page);await login(page,'giabao','/messages');
  76  |   await page.getByRole('button',{name:'Gửi Đề xuất Học phí',exact:true}).first().click();
  77  |   await page.getByLabel('Khối lớp / Trình độ').fill('THPT no-show');
  78  |   await page.getByLabel('Lịch học dự kiến').fill('Các buổi cụ thể đã chọn');
  79  |   await page.locator('.custom-offer-modal .offer-session-picker input').nth(0).check();
  80  |   await page.locator('.custom-offer-modal .offer-session-picker input').nth(1).check();
  81  |   await page.getByRole('button',{name:'Xác nhận gửi đề xuất'}).click();
  82  |   await page.goto('/tutor/dashboard');await logout(page);await login(page,'minhanh','/messages');
  83  |   const offer=page.getByTestId('custom-offer-card').filter({hasText:'THPT no-show'});
  84  |   await offer.getByRole('button',{name:'Đồng ý & Đặt cọc ngay'}).click();
  85  |   await page.getByRole('button',{name:'Xác nhận đặt cọc',exact:true}).click();
  86  |   await expect(offer.locator('[data-status="accepted"]')).toBeVisible();
  87  |   const paid=await runtime(page);const message=paid.messages.find(m=>m.offerData?.level==='THPT no-show'||m.offerData?.grade==='THPT no-show');
  88  |   const request=paid.requests.find(r=>r.id===message?.offerData?.requestId)||paid.requests.at(-1);
  89  |   const lesson=paid.lessons.find(l=>l.requestId===request.id);
  90  |   expect(lesson).toBeTruthy();
  91  |   await page.clock.setFixedTime(new Date(startTime(lesson).getTime()+60000));
  92  |   await page.goto('/learner/schedule');await logout(page);await login(page,'giabao','/tutor/timetable');
  93  |   const dialog=await openLesson(page,lesson);await dialog.getByRole('button',{name:'Ghi nhận người học vắng mặt'}).click();
  94  |   await dialog.getByLabel('Tôi xác nhận xử lý buổi học trong bản demo').check();await dialog.getByRole('button',{name:'Xác nhận vắng mặt demo'}).click();
  95  |   await expect(dialog).toContainText('chuyển 100% ký quỹ');
  96  |   await page.keyboard.press('Escape');await page.goto('/tutor/income');
  97  |   const resolved=await runtime(page);expect(resolved.lessons.find(l=>l.id===lesson.id).status).toBe('cancelled');
  98  |   await page.goto('/tutor/wallet');await expect(page.locator('main')).toContainText(/vắng mặt/i);
  99  |   await logout(page);await login(page,'minhanh','/learner/schedule');
  100 |   const cancelledLesson = page.locator('.weekly-timeline').getByRole('button', { name: new RegExp(`${lesson.subject}.*Đã hủy`) }).first();
  101 |   await expect(cancelledLesson).toBeVisible();
  102 |   await cancelledLesson.click();
  103 |   const learnerDialog = page.getByRole('dialog', { name: 'Chi tiết buổi học' });
> 104 |   await expect(learnerDialog).toContainText(lesson.subject);
      |                               ^ Error: expect(locator).toContainText(expected) failed
  105 |   await expect(learnerDialog).toContainText('Đã hủy');
  106 |   await page.reload();const final=await runtime(page);
  107 |   expect(final.wallets['demo-tutor'].availableBalance).toBe(paid.wallets['demo-tutor'].availableBalance+lesson.sessionFee);
  108 |   expect(final.escrowTransactions.find(e=>e.id===lesson.escrowId).settlements.filter(s=>s.lessonId===lesson.id)).toHaveLength(1);
  109 | });
  110 | 
```