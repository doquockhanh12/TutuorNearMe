import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { test, expect } from '@playwright/test';
import { browserLogin, browserMutation, fixtures, saveEvidence } from './local-api-helpers.js';

test.afterAll(saveEvidence);
test('Learner candidate chat preserves class context and Tutor sends exact creator-priced invitation', async ({ browser, page }) => {
  const { accounts, runtime } = await fixtures();
  const candidate = (await runtime.query(`SELECT p.id,p.learner_id,p.discipline_id,a.id AS application_id,t.id AS tutor_id,t.user_id AS tutor_user_id,
      tu.display_name AS tutor_name,pr.fee_per_session_minor::text AS fee
    FROM public.class_posts p JOIN public.class_listing_prices pr ON pr.class_post_id=p.id
    JOIN public.class_applications a ON a.class_post_id=p.id AND a.status='submitted'
    JOIN public.tutor_profiles t ON t.id=a.tutor_id JOIN public.users lu ON lu.id=p.learner_id JOIN public.users tu ON tu.id=t.user_id
    WHERE p.status='open' AND p.moderation_status='approved' AND p.format='online' AND lu.status='active' AND tu.status='active'
      AND NOT EXISTS(SELECT 1 FROM public.class_post_schedule_slots s WHERE s.class_post_id=p.id AND
        (s.starts_at<=now() OR NOT EXISTS(SELECT 1 FROM public.tutor_availability_slots av WHERE av.tutor_id=t.id AND av.status='available' AND av.starts_at<=s.starts_at AND av.ends_at>=s.ends_at)))
    ORDER BY p.id LIMIT 1`)).rows[0];
  expect(candidate, 'Existing approved local class with an eligible submitted candidate').toBeTruthy();
  const learner = accounts.find(row => row.userId === candidate.learner_id);
  const tutor = accounts.find(row => row.userId === candidate.tutor_user_id);
  expect(learner).toBeTruthy(); expect(tutor).toBeTruthy();
  const originalSlots = (await runtime.query('SELECT starts_at,ends_at FROM public.class_post_schedule_slots WHERE class_post_id=$1 ORDER BY starts_at', [candidate.id])).rows;
  const ledger = (await runtime.query('SELECT id,status FROM public.ledger_transactions ORDER BY id')).rows;
  await browserLogin(page, learner, '/learner/my-classes');
  const card = page.locator('article.learner-owned-card').filter({ has: page.locator(`a[href="/learner/classes/${candidate.id}"]`) });
  await card.getByRole('button', { name: 'Xem hồ sơ ứng tuyển', exact: true }).click();
  const panel = page.getByRole('dialog');
  await expect(panel).toBeVisible();
  const applicant = panel.locator('article.learner-application').filter({ has: page.getByRole('heading', { name: candidate.tutor_name, exact: true }) });
  const started = page.waitForResponse(response => response.url().endsWith('/api/conversations') && response.request().method() === 'POST');
  await applicant.getByRole('button', { name: 'Nhắn tin phỏng vấn', exact: true }).click();
  const response = await started;
  const thread = await browserMutation(response, learner, 201);
  expect(response.request().postDataJSON().classId).toBe(candidate.id);
  await expect.poll(() => new URL(page.url()).searchParams.get('thread')).toBe(thread.id);
  expect((await runtime.query('SELECT class_post_id FROM public.conversations WHERE id=$1', [thread.id])).rows[0].class_post_id).toBe(candidate.id);
  const tutorContext = await browser.newContext({ baseURL: 'http://127.0.0.1:5173', timezoneId: 'Asia/Ho_Chi_Minh' });
  try {
    const tutorPage = await tutorContext.newPage();
    await browserLogin(tutorPage, tutor, '/tutor/dashboard');
    await tutorPage.goto(`/messages?thread=${thread.id}`);
    await tutorPage.getByRole('button', { name: 'Gửi Đề xuất Học phí', exact: true }).click();
    const dialog = tutorPage.getByRole('dialog', { name: 'Lời mời học cố định', exact: true });
    await expect(dialog.getByLabel('Học phí / buổi (VNĐ)')).toHaveValue(candidate.fee);
    await expect(dialog.getByLabel('Số buổi học')).toHaveValue(String(originalSlots.length));
    await expect(dialog.locator('input[type="checkbox"]')).toHaveCount(0);
    await expect(dialog.getByLabel('Học phí / buổi (VNĐ)')).toHaveAttribute('readonly', '');
    const screenshots = fileURLToPath(new URL('../../../../artifacts/frontend-local-integration/class-chat-visual/', import.meta.url));
    mkdirSync(screenshots, { recursive: true });
    for (const width of [1440, 390]) {
      await tutorPage.setViewportSize({ width, height: 900 });
      await expect(dialog).toBeVisible();
      expect(await tutorPage.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
      const bounds = await dialog.boundingBox();
      for (const input of ['#offer-subject', '#offer-grade']) {
        const field = await dialog.locator(input).boundingBox();
        expect(field.x + field.width).toBeLessThanOrEqual(bounds.x + bounds.width);
      }
      await tutorPage.screenshot({ path: `${screenshots}/class-invitation-${width}.png`, fullPage: true });
    }
    const submitted = tutorPage.waitForResponse(row => row.url().endsWith(`/api/conversations/${thread.id}/invitations`) && row.request().method() === 'POST');
    await dialog.getByRole('button', { name: 'Xác nhận gửi đề xuất', exact: true }).click();
    const invitationResponse = await submitted;
    const payload = invitationResponse.request().postDataJSON();
    expect(payload).not.toHaveProperty('availabilitySlotIds'); expect(payload).not.toHaveProperty('sessionFee'); expect(payload.format).toBe('online');
    const invitation = await browserMutation(invitationResponse, tutor, 201);
    expect(invitation.feePerSessionMinor).toBe(candidate.fee);
    const persisted = (await runtime.query('SELECT class_post_id,fee_per_session_minor::text AS fee,sessions_count,status FROM public.commercial_offers WHERE id=$1', [invitation.offerId])).rows[0];
    expect(persisted).toEqual({ class_post_id: candidate.id, fee: candidate.fee, sessions_count: originalSlots.length, status: 'pending' });
    expect((await runtime.query('SELECT starts_at,ends_at FROM public.offer_session_slots WHERE offer_id=$1 ORDER BY starts_at', [invitation.offerId])).rows).toEqual(originalSlots);
    expect((await runtime.query('SELECT id,status FROM public.ledger_transactions ORDER BY id')).rows).toEqual(ledger);
    await tutorPage.reload();
    await expect(tutorPage.locator('.chat-messages-stream')).toContainText(candidate.fee.replace(/\B(?=(\d{3})+(?!\d))/g, '.'));
  } finally { await tutorContext.close(); }
});
