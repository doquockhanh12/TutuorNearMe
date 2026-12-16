import { test, expect } from '@playwright/test';
import { resetDemo, login, logout } from './demoHelpers.js';

test.beforeEach(async ({ page }) => { await resetDemo(page); });

for (const [tab, regionName] of [
  ['Tranh chấp tiền', 'Bảng tranh chấp tiền'],
  ['Ký quỹ Escrow', 'Bảng ký quỹ Escrow'],
  ['Nạp / rút tự phục vụ', 'Bảng nạp rút'],
  ['Sổ cái dòng tiền', 'Bảng sổ cái'],
  ['Xét thưởng & Quỹ', 'Bảng đối soát chu kỳ xét thưởng'],
]) {
  test(`UI-COMP-A01 Finance search filters ${tab}`, async ({ page }) => {
    await login(page, 'admin', '/admin/finance');
    await page.getByRole('tab', { name: new RegExp(tab) }).click();
    const table = page.getByRole('region', { name: regionName, exact: true });
    await expect(table).toBeVisible();
    await page.getByLabel('Tìm kiếm dữ liệu tài chính', { exact: true }).fill(`NO_MATCH_COMPLETION_AUDIT_${tab}`);
    await expect(table.locator('tbody tr').last()).toContainText(/Không có|Chưa có/);
  });
}

test('UI-COMP-A02 Finance platform revenue is derived without invented fixed money', async ({ page }) => {
  await login(page, 'admin', '/admin/finance');
  const state = await page.evaluate(() => JSON.parse(localStorage.getItem('tnm.demo.domain.v1')));
  const expected = state.escrowTransactions.reduce((total, e) => {
    if (e.settlements?.length) {
      return total + e.settlements.reduce((sum, settlement) => sum + (Number.isFinite(settlement.platformFee) ? settlement.platformFee : 0), 0);
    }
    if (e.status === 'disbursed') {
      return total + (Number.isFinite(e.platformFee) ? e.platformFee : Math.round((e.amount || 0) * (e.platformFeePercent ?? 10) / 100));
    }
    return total;
  }, 0);
  const card = page.locator('.admin-kpi-row .admin-card').filter({ hasText: 'Phí nền tảng đã ghi nhận' });
  await expect(card).toBeVisible();
  await expect.poll(async () => Number((await card.innerText()).replace(/\D/g, ''))).toBe(expected);
});

test('UI-COMP-A03 subject catalog form control is connected to its visible label', async ({ page }) => {
  await login(page, 'admin', '/admin/subjects');
  await page.getByRole('button', { name: 'Thêm môn học mới', exact: true }).click();
  await expect(page.getByLabel('Tên môn học *', { exact: true })).toBeVisible();
});

test('UI-COMP-A03 Admin cannot manage locations or system settings and Super Admin can edit system settings', async ({ page }) => {
  await login(page, 'admin', '/admin/settings');
  await expect(page.getByLabel('Phí nền tảng (%)', { exact: true })).toHaveCount(0);
  await expect(page.getByLabel('Ngưỡng cảnh cáo dẫn đến khóa tự động', { exact: true })).toHaveCount(0);
  await page.goto('/admin/locations');
  await expect(page).toHaveURL(/\/admin\/dashboard$/);
  await expect(page.getByLabel('Tên quận / huyện *', { exact: true })).toHaveCount(0);
  await expect(page.getByLabel('Phí nền tảng (%)', { exact: true })).toHaveCount(0);

  await page.getByRole('button', { name: 'Đăng xuất khỏi quản trị' }).click();
  await login(page, 'superadmin', '/super-admin/settings');
  await expect(page.getByLabel('Phí nền tảng (%)', { exact: true })).toBeVisible();
  await expect(page.getByLabel('Ngưỡng cảnh cáo dẫn đến khóa tự động', { exact: true })).toBeVisible();
});

test('UI-COMP-A04 Settings renders current operating rules without raw markup or an invented rating threshold', async ({ page }) => {
  await login(page, 'admin', '/admin/settings');
  const main = page.locator('main');
  await expect(main).toContainText('Quy tắc vận hành đã thống nhất');
  await expect(main).not.toContainText('\\ge');
  await expect(main).not.toContainText('\\star');
  await expect(main).not.toContainText('4.9');
});

test('UI-COMP-A05 neither Admin nor Super Admin can configure global operating hours', async ({ page }) => {
  await login(page, 'admin', '/admin/settings');
  const main = page.locator('main');
  await expect(main).toContainText(/không có danh mục khu vực hoặc địa bàn do Admin quản lý, không đặt thời lượng buổi học hay giờ vận hành toàn sàn/i);
  const globalScheduleControl = page.getByLabel(/giờ vận hành|giờ bắt đầu|giờ kết thúc|thời lượng buổi học/i);
  await expect(globalScheduleControl).toHaveCount(0);

  await page.getByRole('button', { name: 'Đăng xuất khỏi quản trị' }).click();
  await login(page, 'superadmin', '/super-admin/settings');
  await expect(page.getByLabel(/giờ vận hành|giờ bắt đầu|giờ kết thúc|thời lượng buổi học/i)).toHaveCount(0);
});

test('UI-COMP-A06 Admin hidden class is no longer discoverable on Tutor board', async ({ page }) => {
  await login(page, 'giabao', '/tutor/find-students');
  await expect(page.getByRole('heading', { name: 'Tìm lớp mới', exact: true })).toBeVisible({ timeout: 30000 });
  const tutorPost = page.locator('.tutor-find__class').filter({ hasText: 'Mã #post-101' });
  await expect(tutorPost).toBeVisible({ timeout: 20000 });
  await logout(page);
  await login(page, 'admin', '/admin/classes');
  const adminPost = page.locator('tbody tr').filter({ hasText: 'post-101' });
  await adminPost.getByRole('button', { name: 'Ẩn tin', exact: true }).click();
  const confirm = page.getByRole('dialog', { name: 'Ẩn lớp/gói dạy vì lý do an toàn' });
  await confirm.getByLabel('Lý do / bằng chứng xử lý *').fill('Ẩn tin theo báo cáo an toàn đã được Admin đối chiếu.');
  await confirm.getByRole('button', { name: 'Xác nhận xử lý', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('Đã ẩn tin khỏi danh sách tìm lớp');
  await page.getByRole('button', { name: 'Đăng xuất khỏi quản trị' }).click();
  await login(page, 'giabao', '/tutor/find-students');
  await expect(page.getByRole('heading', { name: 'Tìm lớp mới', exact: true })).toBeVisible();
  await expect(page.locator('.tutor-find__class').filter({ hasText: 'Mã #post-101' })).toHaveCount(0);
});

test('UI-COMP-A07 Catalog status change creates a corresponding visible Audit entry', async ({ page }) => {
  await login(page, 'admin', '/admin/subjects');
  const row = page.locator('tbody tr').filter({ has: page.getByText('Toán', { exact: true }) });
  await row.getByTitle('Tạm dừng áp dụng').click();
  await expect(row).toContainText('Tạm dừng');
  await page.goto('/admin/logs');
  await expect(page.locator('tbody')).toContainText('Toán');
});

test('UI-COMP-A08 inactive Admin subject is unavailable for new Learner search selections', async ({ page }) => {
  const subjectName = 'Môn kiểm thử A08';
  await login(page, 'admin', '/admin/subjects');
  await page.getByRole('button', { name: 'Thêm môn học mới', exact: true }).click();
  await page.getByLabel('Tên môn học *', { exact: true }).fill(subjectName);
  await page.getByRole('button', { name: 'Tạo môn học', exact: true }).click();
  const row = page.locator('tbody tr').filter({ has: page.getByText(subjectName, { exact: true }) });
  await expect(row).toContainText('Đang áp dụng');
  await page.getByRole('button', { name: 'Đăng xuất khỏi quản trị' }).click();

  await login(page, 'minhanh', '/learner/search');
  await page.getByRole('button', { name: 'Bộ lọc', exact: true }).click();
  await expect(page.getByRole('checkbox', { name: subjectName, exact: true })).toBeVisible();
  await page.getByRole('dialog', { name: 'Bộ lọc gia sư' }).getByRole('button', { name: 'Đóng bộ lọc', exact: true }).click();
  await logout(page);

  await login(page, 'admin', '/admin/subjects');
  await row.getByTitle('Tạm dừng áp dụng').click();
  await expect(row).toContainText('Tạm dừng');
  await page.getByRole('button', { name: 'Đăng xuất khỏi quản trị' }).click();
  await login(page, 'minhanh', '/learner/search');
  await page.getByRole('button', { name: 'Bộ lọc', exact: true }).click();
  await expect(page.locator('.search-checkbox-group').first()).toBeVisible();
  await expect(page.getByRole('checkbox', { name: subjectName, exact: true })).toHaveCount(0);
});

test('Admin subject catalog and Super Admin system settings persist across reload', async ({ page }) => {
  await login(page, 'admin', '/admin/subjects');
  await page.locator('tbody tr').filter({ has: page.getByText('Toán', { exact: true }) }).getByTitle('Chỉnh sửa môn học').click();
  await page.getByRole('dialog').getByLabel('Nhóm chuyên môn', { exact: true }).selectOption('Khác');
  await page.getByRole('button', { name: 'Lưu cập nhật' }).click();
  await page.reload();
  await expect(page.locator('tbody tr').filter({ has: page.getByText('Toán', { exact: true }) })).toContainText('Khác');

  await page.goto('/admin/locations');
  await expect(page).toHaveURL(/\/admin\/dashboard$/);
  await page.getByRole('button', { name: 'Đăng xuất khỏi quản trị' }).click();
  await login(page, 'superadmin', '/super-admin/settings');
  await page.getByLabel('Phí nền tảng (%)', { exact: true }).fill('12.5');
  await page.getByLabel('Ngưỡng cảnh cáo dẫn đến khóa tự động', { exact: true }).fill('2');
  await page.getByRole('button', { name: 'Lưu cấu hình hệ thống' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Đã lưu cấu hình và ghi nhận nhật ký thao tác' })).toBeVisible();
  await page.reload();
  await expect(page.getByLabel('Phí nền tảng (%)', { exact: true })).toHaveValue('12.5');
  await expect(page.getByLabel('Ngưỡng cảnh cáo dẫn đến khóa tự động', { exact: true })).toHaveValue('2');
  await page.goto('/super-admin/logs');
  await expect(page.locator('tbody')).toContainText('UPDATE_SYSTEM_SETTINGS');
  await page.getByRole('button', { name: 'Đăng xuất', exact: true }).click();
  await login(page, 'admin', '/admin/logs');
  await expect(page.locator('tbody')).not.toContainText('UPDATE_SYSTEM_SETTINGS');
});

test('UI-COMP-A11 Admin can inspect payout history but cannot approve a user withdrawal', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await login(page, 'admin', '/admin/finance');
  await page.getByRole('tab', { name: 'Nạp / rút tự phục vụ', exact: true }).click();
  const table = page.getByRole('region', { name: 'Bảng nạp rút', exact: true });
  await expect(table).toBeVisible();
  await expect(page.locator('main')).toContainText('Admin không duyệt, từ chối hoặc tạo giao dịch nạp/rút thay người dùng.');
  await expect(table).toContainText('Rút');
  await expect(table.getByRole('button', { name: /Duyệt|Phê duyệt|Từ chối/ })).toHaveCount(0);
  const payoutRows = await table.locator('tbody tr').allTextContents();
  await page.reload();
  await page.getByRole('tab', { name: 'Nạp / rút tự phục vụ', exact: true }).click();
  await expect(page.getByRole('region', { name: 'Bảng nạp rút', exact: true }).locator('tbody tr')).toHaveText(payoutRows);
});

test('UI-COMP-A09 saved warning threshold controls the following account suspension decision', async ({ page }) => {
  await login(page, 'superadmin', '/super-admin/settings');
  await page.getByLabel('Ngưỡng cảnh cáo dẫn đến khóa tự động', { exact: true }).fill('1');
  await page.getByRole('button', { name: 'Lưu cấu hình hệ thống' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Đã lưu cấu hình và ghi nhận nhật ký thao tác' })).toBeVisible();
  await page.getByRole('button', { name: 'Đăng xuất', exact: true }).click();
  await login(page, 'admin', '/admin/issues');
  await page.locator('tbody tr').filter({ hasText: 'ISSUE-104' }).getByRole('button', { name: /Xử lý sự cố/ }).click();
  await page.locator('#warning-reason-input').fill('Cần xử lý phản ánh theo ngưỡng cảnh cáo đã được quản trị viên cấu hình.');
  await page.getByRole('button', { name: /Gửi cảnh cáo & Giải quyết sự cố/ }).click();
  await page.goto('/admin/users');
  await page.getByRole('searchbox', { name: 'Tìm kiếm người dùng' }).fill('giabao');
  await expect(page.locator('tbody tr')).toContainText('Đang bị khóa');
});

test('UI-COMP-A10 Admin icon-enabled actions display the requested Lucide icon', async ({ page }) => {
  await login(page, 'admin', '/admin/subjects');
  await expect(page.getByRole('button', { name: 'Thêm môn học mới' }).locator('svg')).toHaveCount(1);
  await page.getByRole('button', { name: 'Đăng xuất khỏi quản trị' }).click();
  await login(page, 'superadmin', '/super-admin/settings');
  await expect(page.getByRole('button', { name: 'Lưu cấu hình hệ thống' }).locator('svg')).toHaveCount(1);
});

for (const width of [1440, 1024, 390]) {
  test(`Admin completion connected screens have no page overflow or runtime errors at ${width}px`, async ({ page }) => {
    const errors = []; page.on('pageerror', error => errors.push(String(error)));
    await page.setViewportSize({ width, height: 900 });
    await login(page, 'admin', '/admin/dashboard');
    for (const route of ['dashboard', 'users', 'tutors', 'reviews', 'issues', 'appeals', 'classes', 'finance', 'subjects', 'locations', 'settings', 'logs']) {
      await page.goto(`/admin/${route}`);
      await page.evaluate(() => document.fonts.ready);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible({ timeout: 30000 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth), route).toBeLessThanOrEqual(width);
      await page.screenshot({ path: `playwright-report/audit-admin/${route}-${width}.png`, fullPage: true });
      for (const table of await page.locator('.admin-table-scroll,.admin-table-container').all()) {
        await table.evaluate(e => { e.scrollLeft = e.scrollWidth; e.scrollTop = e.scrollHeight; });
      }
      await page.screenshot({ path: `playwright-report/audit-admin/${route}-${width}-end.png`, fullPage: true });
    }
    expect(errors).toEqual([]);
  });
}
