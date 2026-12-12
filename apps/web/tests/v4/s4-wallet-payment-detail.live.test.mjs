import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { randomUUID } from 'node:crypto';
import { expect } from '@playwright/test';
import { db, learner, live, post, tutor } from './s2-learner-direct-fixture.mjs';

const MARKERS = ['Chế độ Demo', 'Dữ liệu mẫu', 'Dữ liệu demo', 'TEST MONEY'];

for (const role of ['learner', 'tutor']) {
  test(`T-API-101-WEB-LIVE: ${role} payment detail GET and 500 requestId`, { timeout: 45_000 }, async () => {
    const actor = role === 'learner' ? learner : tutor;
    const page = actor.page;
    assert.equal(process.env.TNM_S4_SIMULATED, '1');
    assert.equal(new URL(live.origin).hostname, '127.0.0.1');
    const created = await post(actor, '/api/payments/intents', {
      operationId: randomUUID(), amountMinor: '12345', currency: 'VND',
    }, 201);
    assert.equal(created.kind, 'deposit'); assert.equal(created.status, 'pending');
    const { rows: [stored] } = await db.query(`SELECT owner_user_id,kind,status,amount_minor::text AS amount,currency
      FROM tnm_private.wallet_sandbox_operations WHERE id=$1`, [created.id]);
    assert.deepEqual(stored, { owner_user_id: actor.id,kind:'deposit',status:'pending',amount:'12345',currency:'VND' });
    await page.goto(role === 'learner' ? '/learner/wallet' : '/tutor/wallet');
    const panel = page.locator('.wallet-sandbox');
    await panel.getByRole('button', { name:'Lệnh nạp', exact:true }).click();
    const row = panel.getByRole('row').filter({ hasText: created.id });
    await expect(row).toBeVisible();
    const button = row.getByRole('button', { name:'Chi tiết lệnh nạp', exact:true });
    await expect(button, 'Payment intent needs a user-visible detail action').toBeVisible({ timeout: 3000 });
    const apiPath = `/api/payments/${created.id}`;
    const detailResponse = page.waitForResponse(r => r.request().method()==='GET' && new URL(r.url()).pathname===apiPath);
    await button.click();
    const response = await detailResponse; assert.equal(response.status(), 200);
    const detail = await response.json();
    assert.equal(detail.id, created.id); assert.equal(detail.kind, stored.kind);
    assert.equal(detail.status, stored.status); assert.equal(detail.amountMinor, stored.amount); assert.equal(detail.currency, stored.currency);
    const region = page.getByRole('region', { name:'Chi tiết lệnh nạp' });
    await expect(region).toContainText(created.id); await expect(region).toContainText(/12[.,]345/);
    await expect(region).toContainText(/Chờ|pending/i);
    await region.getByRole('button', { name:'Đóng chi tiết' }).click();
    await expect(region).toHaveCount(0);
    const requestId = 's4-payment-detail-500'; let hits=0;
    const handler = route => {
      if (route.request().method() !== 'GET' || new URL(route.request().url()).pathname !== apiPath) return route.fallback();
      hits++; return route.fulfill({ status:500, contentType:'application/json', body:JSON.stringify({code:'INTERNAL_ERROR',message:'Unavailable',requestId}) });
    };
    await page.route('**/*', handler);
    try {
      await button.click();
      await expect.poll(() => hits).toBeGreaterThan(0);
      await expect(page.getByRole('alert').filter({hasText:requestId})).toBeVisible();
      if (await region.count()) await expect(region).not.toContainText(created.id);
      for(const marker of MARKERS) await expect(page.locator('body')).not.toContainText(marker);
    } finally { await page.unroute('**/*', handler); }
  });
}

