# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: completion-admin-audit.spec.js >> UI-COMP-A08 inactive Admin subject is unavailable for new Learner search selections
- Location: tests\e2e\completion-admin-audit.spec.js:77:1

# Error details

```
Error: expect(locator).toBeVisible() failed

Locator: getByRole('checkbox', { name: 'Toán', exact: true })
Expected: visible
Timeout: 5000ms
Error: element(s) not found

Call log:
  - Expect "toBeVisible" getByRole('checkbox', { name: 'Toán', exact: true }) with timeout 5000ms
  - waiting for getByRole('checkbox', { name: 'Toán', exact: true })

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
  - search "Tìm kiếm gia sư":
    - text: Tên môn học
    - searchbox "Tên môn học"
    - text: Danh mục
    - combobox "Danh mục":
      - option "Tất cả danh mục" [selected]
      - option "Toán"
      - option "Vật lý"
      - option "Hóa học"
      - option "Sinh học"
      - option "Ngữ văn"
      - option "Lịch sử"
      - option "Địa lý"
      - option "Tin học"
      - option "Ngoại ngữ"
      - option "Giáo dục Kinh tế & Pháp luật"
      - option "Âm nhạc"
      - option "Nhảy"
      - option "Khác"
    - text: Bán kính
    - combobox "Bán kính" [disabled]:
      - option "Chưa hỗ trợ" [selected]
    - text: Hình thức
    - combobox "Hình thức":
      - option "Tất cả hình thức" [selected]
      - option "Tại nhà"
      - option "Online"
    - text: Học phí / buổi
    - spinbutton "Học phí / buổi"
    - button "Tìm gia sư"
  - paragraph: Bản demo giao diện · Hồ sơ, đánh giá và học phí là dữ liệu minh họa. Chưa kết nối API/KYC.
  - heading "Tìm thấy 6 gia sư phù hợp" [level=1]
  - button "Bộ lọc"
  - text: Sắp xếp
  - combobox "Sắp xếp":
    - option "Đề xuất" [selected]
    - option "Đánh giá cao"
    - option "Học phí thấp"
  - region "Kết quả tìm gia sư":
    - article:
      - img "Ảnh minh họa hồ sơ Nguyễn Mai Anh"
      - heading "Nguyễn Mai Anh" [level=3]
      - paragraph: ĐH Khoa học Tự nhiên
      - button "Lưu Nguyễn Mai Anh"
      - strong: "4.9"
      - text: (48 đánh giá) Hồ sơ minh họa
      - paragraph: Giúp học sinh xây nền tảng vững chắc qua cách giải thích gần gũi và lộ trình học rõ ràng.
      - text: Toán Vật lý Tại nhà · Online 17:00–21:00 · 09:00–12:00
      - strong: 180.000đ
      - text: / buổi
      - link "Xem hồ sơ":
        - /url: /tutors/mai-anh
    - article:
      - img "Ảnh minh họa hồ sơ Trần Gia Bảo"
      - heading "Trần Gia Bảo" [level=3]
      - paragraph: ĐH Ngoại thương
      - button "Lưu Trần Gia Bảo"
      - strong: "4.9"
      - text: (36 đánh giá) Hồ sơ minh họa
      - paragraph: Tập trung phản xạ giao tiếp và phương pháp tự học để học viên tiến bộ bền vững.
      - text: Tiếng Anh IELTS Tại nhà · Online 18:00–21:00 · 09:00–12:00
      - strong: 220.000đ
      - text: / buổi
      - link "Xem hồ sơ":
        - /url: /tutors/quoc-bao
    - article:
      - img "Ảnh minh họa hồ sơ Phạm Hà Linh"
      - heading "Phạm Hà Linh" [level=3]
      - paragraph: ĐH Sư phạm TP.HCM
      - button "Lưu Phạm Hà Linh"
      - strong: "4.8"
      - text: (29 đánh giá) Hồ sơ minh họa
      - paragraph: Biến bài học thành cuộc trò chuyện dễ hiểu, khuyến khích học viên đặt câu hỏi.
      - text: Ngữ văn Tiếng Anh Tại nhà · Online 13:00–17:00 · 09:00–12:00
      - strong: 160.000đ
      - text: / buổi
      - link "Xem hồ sơ":
        - /url: /tutors/ha-linh
    - article:
      - img "Ảnh minh họa hồ sơ Lê Đức Minh"
      - heading "Lê Đức Minh" [level=3]
      - paragraph: ĐH Bách khoa TP.HCM
      - button "Lưu Lê Đức Minh"
      - strong: "4.8"
      - text: (31 đánh giá) Hồ sơ minh họa
      - paragraph: Hướng dẫn từng bước và luyện tập theo mức độ, phù hợp học sinh cần củng cố kiến thức.
      - text: Toán Hóa học Tại nhà · Online 17:00–21:00 · 13:00–17:00
      - strong: 170.000đ
      - text: / buổi
      - link "Xem hồ sơ":
        - /url: /tutors/duc-minh
    - article:
      - img "Ảnh minh họa hồ sơ Võ Thu Trang"
      - heading "Võ Thu Trang" [level=3]
      - paragraph: ĐH Sư phạm TP.HCM
      - button "Lưu Võ Thu Trang"
      - strong: "4.7"
      - text: (22 đánh giá) Hồ sơ minh họa
      - paragraph: Lớp học cởi mở, chú trọng thực hành và ghi nhận tiến bộ qua từng buổi.
      - text: Tiếng Anh Ngữ văn Tại nhà · Online 08:00–12:00
      - strong: 190.000đ
      - text: / buổi
      - link "Xem hồ sơ":
        - /url: /tutors/thu-trang
    - article:
      - img "Ảnh minh họa hồ sơ Đặng Gia Huy"
      - heading "Đặng Gia Huy" [level=3]
      - paragraph: ĐH Khoa học Tự nhiên
      - button "Lưu Đặng Gia Huy"
      - strong: "4.7"
      - text: (18 đánh giá) Hồ sơ minh họa
      - paragraph: Liên hệ kiến thức với tình huống thực tế để các công thức trở nên dễ nhớ hơn.
      - text: Vật lý Toán Tại nhà · Online 19:00–21:00
      - strong: 150.000đ
      - text: / buổi
      - link "Xem hồ sơ":
        - /url: /tutors/gia-huy
  - heading "Tìm người đồng hành cho mục tiêu học tập" [level=2]
  - paragraph: Đăng lớp với một mức học phí cố định mỗi buổi. Gia sư sẽ ứng tuyển trong bản demo.
  - link "Đăng tin tìm gia sư":
    - /url: /learner/post-class
  - paragraph: Bản đồ, khu vực và bán kính đang chờ dữ liệu công khai từ API. Chưa có tọa độ hoặc khoảng cách thực tế.
- contentinfo:
  - link "TutorNearMe — trang chủ":
    - /url: /
    - text: TutorNearMe
  - paragraph: Kết nối đúng người. Học theo cách của bạn.
  - text: Giao diện minh họa · TutorNearMe
- complementary "Widget nhắn tin nhanh":
  - button "Mở cửa sổ trò chuyện": "1"
```

# Test source

```ts
  1   | import { test, expect } from '@playwright/test';
  2   | import { resetDemo, login, logout } from './demoHelpers.js';
  3   | 
  4   | test.beforeEach(async ({ page }) => { await resetDemo(page); });
  5   | 
  6   | for (const tab of ['Lệnh rút tiền ngân hàng', 'Két Ký quỹ Escrow', 'Sổ cái Dòng tiền']) {
  7   |   test(`UI-COMP-A01 Finance search filters ${tab}`, async ({ page }) => {
  8   |     await login(page, 'admin', '/admin/finance');
  9   |     await page.getByRole('button', { name: tab, exact: false }).click();
  10  |     await page.getByPlaceholder('Tìm kiếm tài khoản, mã lệnh...').fill('NO_MATCH_COMPLETION_AUDIT');
  11  |     await expect(page.locator('tbody tr').filter({ hasText: /Trần Gia Bảo|escrow-001|demo-learner|demo-tutor/ })).toHaveCount(0);
  12  |     await expect(page.locator('tbody')).toContainText(/Không|Chưa/);
  13  |   });
  14  | }
  15  | 
  16  | test('UI-COMP-A02 Finance platform revenue is derived without invented fixed money', async ({ page }) => {
  17  |   await login(page, 'admin', '/admin/finance');
  18  |   const state = await page.evaluate(() => JSON.parse(localStorage.getItem('tnm.demo.domain.v1')));
  19  |   const expected = state.escrowTransactions.filter(e => e.status === 'disbursed').reduce((total, e) => total + Math.round(e.amount * (e.platformFeePercent ?? 10) / 100), 0);
  20  |   const card = page.locator('.admin-stat-card').filter({ hasText: 'Doanh thu phí sàn tích lũy' });
  21  |   await expect(card).toBeVisible();
  22  |   await expect.poll(async () => Number((await card.innerText()).replace(/\D/g, ''))).toBe(expected);
  23  | });
  24  | 
  25  | for (const [route, open, label] of [
  26  |   ['/admin/subjects', 'Thêm môn học mới', 'Tên môn học *'],
  27  |   ['/admin/locations', 'Thêm khu vực mới', 'Tên quận / huyện *'],
  28  |   ['/admin/settings', null, 'Phí nền tảng tiêu chuẩn (%)'],
  29  | ]) {
  30  |   test(`UI-COMP-A03 ${route} form control is connected to its visible label`, async ({ page }) => {
  31  |     await login(page, 'admin', route);
  32  |     if (open) await page.getByRole('button', { name: open }).click();
  33  |     await expect(page.getByLabel(label, { exact: true })).toBeVisible();
  34  |   });
  35  | }
  36  | 
  37  | test('UI-COMP-A04 Settings renders a readable rating rule rather than raw markup', async ({ page }) => {
  38  |   await login(page, 'admin', '/admin/settings');
  39  |   await expect(page.locator('main')).not.toContainText('\\ge');
  40  |   await expect(page.locator('main')).not.toContainText('\\star');
  41  |   await expect(page.locator('main')).toContainText('4.9');
  42  | });
  43  | 
  44  | test('UI-COMP-A05 Settings rejects invalid operational time instead of persisting it', async ({ page }) => {
  45  |   await login(page, 'admin', '/admin/settings');
  46  |   const before = await page.evaluate(() => JSON.parse(localStorage.getItem('tnm.demo.domain.v1')).systemSettings.maxStartHour);
  47  |   await page.locator('main input[type=text]').fill('not-a-time');
  48  |   await page.getByRole('button', { name: 'Lưu cấu hình hệ thống' }).click();
  49  |   const after = await page.evaluate(() => JSON.parse(localStorage.getItem('tnm.demo.domain.v1')).systemSettings.maxStartHour);
  50  |   expect(after).toBe(before);
  51  |   await expect(page.locator('main')).not.toContainText('Đã lưu cấu hình tham số');
  52  | });
  53  | 
  54  | test('UI-COMP-A06 Admin rejected class is no longer discoverable on Tutor board', async ({ page }) => {
  55  |   await login(page, 'giabao', '/tutor/find-students');
  56  |   await expect(page.locator('.tutor-find__class').filter({ hasText: 'Nguyễn Minh Anh' })).toBeVisible();
  57  |   await logout(page);
  58  |   await login(page, 'admin', '/admin/classes');
  59  |   const post = page.locator('tbody tr').filter({ hasText: 'Nguyễn Minh Anh' });
  60  |   await post.getByTitle('Từ chối tin đăng').click();
  61  |   await expect(post).toContainText('Đã từ chối');
  62  |   await logout(page);
  63  |   await login(page, 'giabao', '/tutor/find-students');
  64  |   await expect(page.getByRole('heading', { name: 'Tìm học viên & Nhận lớp mới', exact: true })).toBeVisible();
  65  |   await expect(page.locator('.tutor-find__class').filter({ hasText: 'Nguyễn Minh Anh' })).toHaveCount(0);
  66  | });
  67  | 
  68  | test('UI-COMP-A07 Catalog status change creates a corresponding visible Audit entry', async ({ page }) => {
  69  |   await login(page, 'admin', '/admin/subjects');
  70  |   const row = page.locator('tbody tr').filter({ has: page.getByText('Toán', { exact: true }) });
  71  |   await row.getByTitle('Tạm dừng áp dụng').click();
  72  |   await expect(row).toContainText('Tạm dừng');
  73  |   await page.goto('/admin/logs');
  74  |   await expect(page.locator('tbody')).toContainText('Toán');
  75  | });
  76  | 
  77  | test('UI-COMP-A08 inactive Admin subject is unavailable for new Learner search selections', async ({ page }) => {
  78  |   await login(page, 'minhanh', '/learner/search');
> 79  |   await expect(page.getByRole('checkbox', { name: 'Toán', exact: true })).toBeVisible();
      |                                                                           ^ Error: expect(locator).toBeVisible() failed
  80  |   await logout(page);
  81  |   await login(page, 'admin', '/admin/subjects');
  82  |   const row = page.locator('tbody tr').filter({ has: page.getByText('Toán', { exact: true }) });
  83  |   await row.getByTitle('Tạm dừng áp dụng').click();
  84  |   await expect(row).toContainText('Tạm dừng');
  85  |   await logout(page);
  86  |   await login(page, 'minhanh', '/learner/search');
  87  |   await expect(page.locator('.search-checkbox-group').first()).toBeVisible();
  88  |   await expect(page.getByRole('checkbox', { name: 'Toán', exact: true })).toHaveCount(0);
  89  | });
  90  | 
  91  | test('Admin current catalog editing and valid settings persist across reload', async ({ page }) => {
  92  |   await login(page, 'admin', '/admin/subjects');
  93  |   await page.locator('tbody tr').filter({ has: page.getByText('Toán', { exact: true }) }).getByTitle('Chỉnh sửa môn học').click();
  94  |   await page.getByRole('dialog').getByRole('combobox').selectOption('Khác');
  95  |   await page.getByRole('button', { name: 'Lưu cập nhật' }).click();
  96  |   await page.reload();
  97  |   await expect(page.locator('tbody tr').filter({ has: page.getByText('Toán', { exact: true }) })).toContainText('Khác');
  98  |   await page.goto('/admin/locations');
  99  |   await page.locator('tbody tr').filter({ has: page.getByText('Quận 1', { exact: true }) }).getByTitle('Chỉnh sửa khu vực').click();
  100 |   await page.getByRole('dialog').getByRole('combobox').selectOption('Đà Nẵng');
  101 |   await page.getByRole('button', { name: 'Lưu cập nhật' }).click();
  102 |   await page.reload();
  103 |   await expect(page.locator('tbody tr').filter({ has: page.getByText('Quận 1', { exact: true }) })).toContainText('Đà Nẵng');
  104 |   await page.goto('/admin/settings');
  105 |   await page.locator('main input[type=number]').first().fill('10');
  106 |   await page.getByRole('button', { name: 'Lưu cấu hình hệ thống' }).click();
  107 |   await page.reload();
  108 |   await expect(page.locator('main input[type=number]').first()).toHaveValue('10');
  109 |   await page.goto('/admin/logs');
  110 |   await expect(page.locator('tbody')).toContainText('UPDATE_SYSTEM_SETTINGS');
  111 | });
  112 | 
  113 | test('UI-COMP-A11 Admin payout approval button is clickable and updates the same payout', async ({ page }) => {
  114 |   await page.setViewportSize({ width: 1440, height: 900 });
  115 |   await login(page, 'admin', '/admin/finance');
  116 |   const approve = page.getByRole('button', { name: 'Duyệt chuyển', exact: true });
  117 |   await expect(approve).toBeVisible();
  118 |   const bounds = await approve.evaluate(button => ({ button: button.getBoundingClientRect().toJSON(), cell: button.closest('td').getBoundingClientRect().toJSON() }));
  119 |   expect(bounds.button.left, 'The full payout action must remain inside its own visible table cell').toBeGreaterThanOrEqual(bounds.cell.left);
  120 |   expect(bounds.button.right).toBeLessThanOrEqual(bounds.cell.right);
  121 |   const hit = await approve.evaluate(button => { const r = button.getBoundingClientRect(); const target = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return button === target || button.contains(target); });
  122 |   expect(hit, 'Payout approval center must not be covered by an adjacent table cell').toBe(true);
  123 |   await page.getByRole('button', { name: 'Duyệt chuyển', exact: true }).click();
  124 |   await expect(page.locator('tbody')).toContainText('Đã duyệt chuyển');
  125 |   await page.reload();
  126 |   await expect(page.locator('tbody')).toContainText('Đã duyệt chuyển');
  127 |   await expect(page.getByRole('button', { name: 'Duyệt chuyển', exact: true })).toHaveCount(0);
  128 |   await page.goto('/admin/logs');
  129 |   await expect(page.locator('tbody')).toContainText('APPROVE_PAYOUT');
  130 | });
  131 | 
  132 | test('UI-COMP-A09 saved warning threshold controls the following account suspension decision', async ({ page }) => {
  133 |   await login(page, 'admin', '/admin/settings');
  134 |   await page.locator('main input[type=number]').last().fill('1');
  135 |   await page.getByRole('button', { name: 'Lưu cấu hình hệ thống' }).click();
  136 |   await page.goto('/admin/issues');
  137 |   await page.locator('tbody tr').filter({ hasText: 'ISSUE-104' }).getByRole('button', { name: /Xử lý sự cố/ }).click();
  138 |   await page.locator('#warning-reason-input').fill('Cần xử lý phản ánh theo ngưỡng cảnh cáo đã được quản trị viên cấu hình.');
  139 |   await page.getByRole('button', { name: /Gửi cảnh cáo & Giải quyết sự cố/ }).click();
  140 |   await page.goto('/admin/users');
  141 |   await page.getByRole('searchbox', { name: 'Tìm kiếm người dùng' }).fill('giabao');
  142 |   await expect(page.locator('tbody tr')).toContainText('Đang bị khóa');
  143 | });
  144 | 
  145 | test('UI-COMP-A10 Admin icon-enabled actions display the requested Lucide icon', async ({ page }) => {
  146 |   await login(page, 'admin', '/admin/subjects');
  147 |   await expect(page.getByRole('button', { name: 'Thêm môn học mới' }).locator('svg')).toHaveCount(1);
  148 |   await page.goto('/admin/settings');
  149 |   await expect(page.getByRole('button', { name: 'Lưu cấu hình hệ thống' }).locator('svg')).toHaveCount(1);
  150 | });
  151 | 
  152 | for (const width of [1440, 1024, 390]) {
  153 |   test(`Admin completion connected screens have no page overflow or runtime errors at ${width}px`, async ({ page }) => {
  154 |     const errors = []; page.on('pageerror', error => errors.push(String(error)));
  155 |     await page.setViewportSize({ width, height: 900 });
  156 |     await login(page, 'admin', '/admin/dashboard');
  157 |     for (const route of ['dashboard', 'users', 'tutors', 'reviews', 'issues', 'appeals', 'classes', 'finance', 'subjects', 'locations', 'settings', 'logs']) {
  158 |       await page.goto(`/admin/${route}`);
  159 |       await page.evaluate(() => document.fonts.ready);
  160 |       await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  161 |       expect(await page.evaluate(() => document.documentElement.scrollWidth), route).toBeLessThanOrEqual(width);
  162 |       await page.screenshot({ path: `playwright-report/audit-admin/${route}-${width}.png`, fullPage: true });
  163 |       for (const table of await page.locator('.admin-table-scroll,.admin-table-container').all()) {
  164 |         await table.evaluate(e => { e.scrollLeft = e.scrollWidth; e.scrollTop = e.scrollHeight; });
  165 |       }
  166 |       await page.screenshot({ path: `playwright-report/audit-admin/${route}-${width}-end.png`, fullPage: true });
  167 |     }
  168 |     expect(errors).toEqual([]);
  169 |   });
  170 | }
  171 | 
```