import { test, expect } from '@playwright/test';
import {
  createDemoState,
  DOMAIN_STORAGE_KEY,
} from '../../src/features/domain/demoDomain.js';
import { resetDemo, login, fixedTime } from './demoHelpers.js';

test('TUTOR-STITCH search filters, fixed tuition application, escape and withdrawal persist', async ({
  page,
}) => {
  const state = createDemoState(fixedTime);
  state.proposals = state.proposals.filter(
    (proposal) => proposal.classPostId !== 'post-101',
  );
  await resetDemo(page, { state });
  await login(page, 'giabao', '/tutor/find-students');
  await page
    .getByRole('searchbox', { name: 'Tìm lớp học', exact: true })
    .fill('không tồn tại');
  await expect(page.getByText('Chưa có lớp phù hợp với bộ lọc')).toBeVisible();
  await page
    .getByRole('button', { name: 'Đặt lại bộ lọc', exact: true })
    .click();
  await page.getByLabel('Môn học', { exact: true }).selectOption('Toán');
  await expect(page.locator('.tutor-find__class')).toHaveCount(1);
  const card = page
    .locator('.tutor-find__class')
    .filter({ hasText: 'Mã #post-101' });
  await card
    .getByRole('button', { name: 'Ứng tuyển nhận lớp', exact: true })
    .click();
  const dialog = page.getByRole('dialog', {
    name: 'Toán – Lớp 8',
    exact: true,
  });
  await expect(dialog).toContainText('220.000đ');
  await expect(dialog.getByRole('spinbutton')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(
    card.getByRole('button', { name: 'Ứng tuyển nhận lớp', exact: true }),
  ).toBeFocused();
  await card
    .getByRole('button', { name: 'Ứng tuyển nhận lớp', exact: true })
    .click();
  await dialog
    .getByLabel('Lời nhắn gửi phụ huynh & Giới thiệu phương pháp dạy *')
    .fill('Tôi dạy theo nội dung và lịch cố định của lớp.');
  await dialog
    .getByRole('button', { name: 'Gửi hồ sơ ứng tuyển', exact: true })
    .click();
  await expect(page.getByRole('status')).toContainText('Ứng tuyển thành công');
  const saved = await page.evaluate(
    (key) => JSON.parse(localStorage.getItem(key)),
    DOMAIN_STORAGE_KEY,
  );
  const proposal = saved.proposals.find(
    (item) => item.classPostId === 'post-101' && item.tutorId === 'demo-tutor',
  );
  expect(proposal.proposedFee).toBe(220000);
  await page
    .locator('.my-proposal-card')
    .filter({ hasText: `#${proposal.id}` })
    .getByRole('button', { name: 'Rút đơn ứng tuyển' })
    .click();
  await page.reload();
  await page.getByRole('tab', { name: /Đơn ứng tuyển của tôi/ }).click();
  await expect(
    page.locator('.my-proposal-card').filter({ hasText: `#${proposal.id}` }),
  ).toContainText('Đã rút đơn');
});

test('TUTOR-STITCH legacy non-fixed tuition is explicit and cannot create a counter-offer', async ({
  page,
}) => {
  await resetDemo(page);
  await login(page, 'giabao', '/tutor/find-students');
  const card = page
    .locator('.tutor-find__class')
    .filter({ hasText: 'Mã #post-103' });
  await expect(card).toContainText('Chưa có học phí cố định', { timeout: 20000 });
  await expect(
    card.getByRole('button', { name: 'Ứng tuyển nhận lớp', exact: true }),
  ).toBeDisabled();
});

for (const width of [1440, 1024, 390, 320]) {
  test(`TUTOR-STITCH search, teaching classes, lesson journal and report fit ${width}px`, async ({
    page,
  }, testInfo) => {
    const errors = [];
    page.on('pageerror', (error) => errors.push(String(error)));
    await page.setViewportSize({ width, height: 900 });
    await resetDemo(page);
    await login(page, 'giabao', '/tutor/find-students');
    await expect(
      page.getByRole('heading', { name: 'Tìm lớp mới', exact: true }),
    ).toBeVisible({ timeout: 30000 });
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width);
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({
      path: testInfo.outputPath(`${width}-search.png`),
      fullPage: true,
    });
    await page
      .getByRole('button', { name: 'Báo cáo tin đáng ngờ', exact: true })
      .first()
      .click();
    const report = page.getByRole('dialog', {
      name: 'Báo cáo tin lớp đáng ngờ',
    });
    const reportBounds = await report.boundingBox();
    expect(reportBounds.x + reportBounds.width).toBeLessThanOrEqual(width);
    await expect(report.getByLabel('Lý do báo cáo *')).toBeVisible();
    await page.keyboard.press('Escape');
    await page.goto('/tutor/classes');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(
      'Quản lý lớp dạy & Tiến độ',
      { timeout: 30000 },
    );
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width);
    await expect(page.getByRole('tab', { name: /^Tất cả/ })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    expect(
      await page
        .locator('[data-class-section]')
        .evaluateAll((sections) =>
          sections.map((section) => section.dataset.classSection),
        ),
    ).toEqual(['requests', 'applied', 'teaching', 'history']);
    for (const section of ['requests', 'applied', 'teaching', 'history']) {
      await expect(
        page.locator(`[data-class-section="${section}"]`),
      ).toBeVisible();
    }
    await page.getByRole('tab', { name: /Lớp tôi mở/ }).click();
    await expect(
      page.locator('[data-class-section="created"]'),
    ).toBeVisible();
    await expect(
      page.getByRole('link', { name: /\+ Mở lớp dạy mới/ }),
    ).toBeVisible();
    await page
      .getByRole('tab', { name: /Đã ứng tuyển - Chờ phản hồi/ })
      .click();
    await expect(page.locator('main')).toContainText(
      /Quản lý đơn ứng tuyển|Chưa có đơn/,
    );
    await page.getByRole('tab', { name: /Yêu cầu chờ xác nhận/ }).click();
    await expect(page.locator('main')).toContainText(
      /Xem yêu cầu học|Không có yêu cầu/,
    );
    await page.getByRole('tab', { name: /Lịch sử lớp học/ }).click();
    await expect(page.locator('main')).toContainText(
      'Lớp và buổi học đã kết thúc',
    );
    await page.getByRole('tab', { name: /Đang giảng dạy/ }).click();
    await page.getByRole('tab', { name: /^Tất cả/ }).click();
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({
      path: testInfo.outputPath(`${width}-classes.png`),
      fullPage: true,
    });
    await page
      .getByRole('link', { name: 'Quản lý lớp & Nhật ký học tập', exact: true })
      .first()
      .click();
    await expect(page).toHaveURL(/\/tutor\/classes\/[^/]+$/, { timeout: 30000 });
    await expect(
      page.getByRole('heading', {
        name: 'Nhật ký & Đánh giá từng buổi học',
        exact: true,
      }),
    ).toBeVisible({ timeout: 45000 });
    await expect(page.getByLabel('Điểm số (thang điểm 10)')).toBeDisabled();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width);
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({
      path: testInfo.outputPath(`${width}-detail.png`),
      fullPage: true,
    });
    await page
      .getByRole('button', { name: 'Mở chi tiết buổi học', exact: true })
      .click();
    const lesson = page.getByRole('dialog', {
      name: 'Chi tiết lớp học',
      exact: true,
    });
    await lesson
      .getByLabel('Ghi chú cho lớp học')
      .fill(`Ghi chú Tutor Stitch ${width}`);
    await lesson
      .getByRole('button', { name: 'Lưu ghi chú', exact: true })
      .click();
    await expect(lesson.getByRole('status')).toContainText('Đã lưu ghi chú');
    await page.keyboard.press('Escape');
    await expect(page.locator('main')).toContainText(
      `Ghi chú Tutor Stitch ${width}`,
    );
    await page.goto('/tutor/classes/not-owned');
    await expect(
      page.getByRole('heading', { name: 'Không tìm thấy lớp học của bạn' }),
    ).toBeVisible({ timeout: 30000 });
    expect(errors).toEqual([]);
  });
}

test('TUTOR-STITCH advanced filters retain OR within a group and AND across groups', async ({
  page,
}) => {
  await resetDemo(page);
  await login(page, 'giabao', '/tutor/find-students');
  await page
    .getByText('Bộ lọc nâng cao · Chọn nhiều môn và khu vực', { exact: true })
    .click();
  await page.getByRole('checkbox', { name: 'Toán', exact: true }).check();
  await page.getByRole('checkbox', { name: 'Tiếng Anh', exact: true }).check();
  await expect(page.locator('.tutor-find__class')).toHaveCount(2);
  await page
    .getByRole('checkbox', { name: 'Bình Thạnh, TP. Hồ Chí Minh', exact: true })
    .check();
  await expect(page.locator('.tutor-find__class')).toHaveCount(1);
  await page
    .getByRole('slider', { name: 'Học phí tối thiểu', exact: true })
    .fill('230000');
  await expect(page.getByText('Chưa có lớp phù hợp với bộ lọc')).toBeVisible();
  await page.getByRole('button', { name: 'Xóa bộ lọc', exact: true }).click();
  await expect(page.locator('.tutor-find__class')).toHaveCount(3);
});

test('TUTOR-STITCH lesson detail exposes actual submissions and protects other Tutor records', async ({
  page,
}) => {
  const state = createDemoState(fixedTime);
  const owned = state.lessons.find((lesson) => lesson.tutorId === 'quoc-bao');
  owned.submissions = [
    {
      name: 'bai-lam.txt',
      type: 'text/plain',
      dataUrl: 'data:text/plain;base64,YmFpIGxhbQ==',
      submittedBy: owned.learnerId,
    },
  ];
  state.lessons.push({
    ...owned,
    id: 'other-tutor-private',
    tutorId: 'different-tutor',
    notes: 'Ghi chú không thuộc tài khoản này',
  });
  await resetDemo(page, { state });
  await login(page, 'giabao', `/tutor/classes/${owned.id}`);
  await expect(page.getByText('bai-lam.txt', { exact: true })).toBeVisible({
    timeout: 30000,
  });
  await expect(
    page.getByRole('link', { name: 'Tải xuống', exact: true }).first(),
  ).toHaveAttribute('href', 'data:text/plain;base64,YmFpIGxhbQ==');
  await page.goto('/tutor/classes/other-tutor-private');
  await expect(
    page.getByRole('heading', { name: 'Không tìm thấy lớp học của bạn' }),
  ).toBeVisible({ timeout: 30000 });
  await expect(page.getByText('Ghi chú không thuộc tài khoản này')).toHaveCount(
    0,
  );
});
