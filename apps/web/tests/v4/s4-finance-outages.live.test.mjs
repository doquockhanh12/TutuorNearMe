import { after, test } from 'node:test';
import { strict as assert } from 'node:assert';
import { randomBytes, randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { expect } from '@playwright/test';
import { db, deposit, learner, live, tutor } from './s2-learner-direct-fixture.mjs';
import { hash } from './s2-live/marketplace-fixture.mjs';

const DEMO_MARKERS = ['Chế độ Demo', 'Dữ liệu mẫu', 'Dữ liệu demo', 'TEST MONEY', 'INTERNAL_DRAFT_NOTICE'];
const repoRoot = fileURLToPath(new URL('../../../../', import.meta.url));
let setupPromise, adminContext, adminPage, learnerTx, tutorTx;

async function ready() {
  if (setupPromise) return setupPromise;
  setupPromise = (async () => {
    assert.equal(process.env.TNM_S4_SIMULATED, '1');
    assert.equal(new URL(live.origin).hostname, '127.0.0.1');
    await deposit(12345);
    await db.query(
      `INSERT INTO public.financial_accounts(owner_user_id,account_type,currency)
       VALUES($1,'user_available','VND') ON CONFLICT DO NOTHING`,
      [tutor.id],
    );
    const ref = randomUUID();
    await db.query(
      `SELECT tnm_private.wallet_sandbox_post('deposit',$2,
       (SELECT id FROM public.financial_accounts WHERE owner_user_id IS NULL AND account_type='payment_clearing' AND currency='VND'),
       (SELECT id FROM public.financial_accounts WHERE owner_user_id=$1 AND account_type='user_available' AND currency='VND'),
       23456,$3)`,
      [tutor.id, ref, `s4-finance-outage-${ref}`],
    );
    const { rows } = await db.query(
      `SELECT a.owner_user_id,t.id FROM public.ledger_transactions t
       JOIN public.ledger_entries e ON e.transaction_id=t.id
       JOIN public.financial_accounts a ON a.id=e.financial_account_id
       WHERE a.owner_user_id IN ($1,$2) AND a.account_type='user_available' AND t.status='posted'`,
      [learner.id, tutor.id],
    );
    learnerTx = rows.find(row => row.owner_user_id === learner.id)?.id;
    tutorTx = rows.find(row => row.owner_user_id === tutor.id)?.id;
    assert.ok(learnerTx && tutorTx && learnerTx !== tutorTx);

    const build = resolve(repoRoot, process.env.S1_API_DIST || 'apps/api/dist');
    const { hashAccountPassword } = await import(pathToFileURL(resolve(build, 'auth/account-password.js')).href);
    const uid = randomUUID(), id = randomUUID();
    const email = `s4-outage-admin-${id}@example.test`;
    const password = `S4-Admin-${randomBytes(16).toString('hex')}`;
    await db.query(
      `INSERT INTO auth.users(id,aud,role,email,email_confirmed_at,phone,phone_confirmed_at,created_at,updated_at)
       VALUES($1,'authenticated','authenticated',$2,now(),'12025550795',now(),now(),now())`,
      [uid, email],
    );
    await db.query(
      `INSERT INTO public.users(id,auth_user_id,role,username,full_name,display_name)
       VALUES($1,$2,'admin',$3,'Admin đối soát tài chính','Admin đối soát tài chính')`,
      [id, uid, `s4_admin_${id.replaceAll('-', '').slice(0, 16)}`],
    );
    await db.query(
      'INSERT INTO tnm_private.account_auth_state(account_id,password_record) VALUES($1,$2)',
      [id, await hashAccountPassword(password)],
    );
    await db.query(
      "INSERT INTO tnm_private.account_login_grants(account_id,method,primary_fingerprint) VALUES($1,'email_password',$2)",
      [id, hash(email)],
    );

    adminContext = await learner.context.browser().newContext({
      baseURL: live.origin,
      viewport: { width: 1440, height: 900 },
      timezoneId: 'Asia/Ho_Chi_Minh',
      reducedMotion: 'reduce',
      serviceWorkers: 'block',
    });
    await adminContext.route('**/*', route =>
      new URL(route.request().url()).origin === live.origin ? route.fallback() : route.abort(),
    );
    adminPage = await adminContext.newPage();
    const csrf = await adminPage.request.get('/api/auth/csrf');
    expect(csrf.status()).toBe(200);
    const login = await adminPage.request.post('/api/auth/login', {
      headers: { Origin: live.origin, 'X-CSRF-Token': (await csrf.json()).csrfToken },
      data: { email, password, role: 'admin' },
    });
    expect(login.status()).toBe(200);
  })();
  return setupPromise;
}

after(async () => {
  await adminContext?.close();
});

async function assertNoDemo(page) {
  const text = await page.locator('body').innerText();
  for (const marker of DEMO_MARKERS) expect(text).not.toContain(marker);
}

async function runOutageCase({ page, id, getPath, trigger, assertNoFallback, retry }) {
  const requestId = `${id.toLowerCase()}-${randomUUID().slice(0, 8)}`;
  const intercepted = [];
  const targetPath = getPath();
  const handler = route => {
    const req = route.request();
    if (req.method() !== 'GET' || new URL(req.url()).pathname !== targetPath) return route.fallback();
    intercepted.push({ path: targetPath, status: 500, requestId });
    return route.fulfill({
      status: 500,
      contentType: 'application/json',
      body: JSON.stringify({ code: 'INTERNAL_ERROR', message: 'Simulated outage 500', requestId }),
    });
  };
  await page.route('**/*', handler);
  try {
    await trigger(page);
    await expect.poll(() => intercepted.length, { timeout: 10_000 }).toBeGreaterThan(0);
    assert.equal(intercepted[0].status, 500);
    assert.equal(intercepted[0].requestId, requestId);
    await expect(page.getByRole('alert').filter({ hasText: requestId }).first()).toBeVisible();
    await assertNoFallback?.(page);
    await assertNoDemo(page);
  } finally {
    await page.unroute('**/*', handler);
  }
  await retry(page);
  await assertNoDemo(page);
}

const openAdminTab = async (page, tabName) => {
  await page.goto('/admin/finance');
  await page.getByRole('tablist', { name: 'Phân mục tài chính' }).getByRole('tab', { name: tabName }).click();
};

const openAdminTxDetail = async (page, clickEntries = false) => {
  await openAdminTab(page, 'Giao dịch');
  await page.getByRole('region', { name: 'Bảng dữ liệu API' }).locator('tbody tr', { hasText: learnerTx })
    .getByRole('button', { name: 'Xem', exact: true }).click();
  if (clickEntries) await page.getByRole('button', { name: 'Xem bút toán', exact: true }).click();
};

const ADMIN_CASES = [
  {
    id: 'T-API-020-WEB-LIVE',
    getPath: () => '/api/admin/finance',
    trigger: p => p.goto('/admin/finance'),
    assertNoFallback: p => expect(p.getByRole('main')).not.toContainText('12.345 VND'),
    retry: async p => {
      await p.reload();
      await expect(p.getByRole('main')).toContainText('Dữ liệu được cung cấp bởi máy chủ.');
    },
  },
  {
    id: 'T-API-025-WEB-LIVE',
    getPath: () => '/api/admin/finance/escrows',
    trigger: p => openAdminTab(p, 'Escrow'),
    retry: async p => {
      await openAdminTab(p, 'Escrow');
      await expect(p.getByRole('region', { name: 'Bảng dữ liệu API' })).toBeVisible();
    },
  },
  {
    id: 'T-API-026-WEB-LIVE',
    getPath: () => '/api/admin/finance/payouts',
    trigger: p => openAdminTab(p, 'Chi trả'),
    retry: async p => {
      await openAdminTab(p, 'Chi trả');
      await expect(p.getByRole('region', { name: 'Bảng dữ liệu API' })).toBeVisible();
    },
  },
  {
    id: 'T-API-027-WEB-LIVE',
    getPath: () => '/api/admin/finance/transactions',
    trigger: p => openAdminTab(p, 'Giao dịch'),
    assertNoFallback: p => expect(p.getByRole('main').getByText(learnerTx)).toHaveCount(0),
    retry: async p => {
      await openAdminTab(p, 'Giao dịch');
      await expect(p.getByRole('region', { name: 'Bảng dữ liệu API' }).getByText(learnerTx)).toBeVisible();
    },
  },
  {
    id: 'T-API-028-WEB-LIVE',
    getPath: () => `/api/admin/finance/transactions/${learnerTx}`,
    trigger: p => openAdminTxDetail(p, false),
    assertNoFallback: p => expect(p.getByRole('heading', { name: 'Chi tiết hồ sơ' })).toHaveCount(0),
    retry: async p => {
      await openAdminTxDetail(p, false);
      await expect(p.getByRole('heading', { name: 'Chi tiết hồ sơ' })).toBeVisible();
    },
  },
  {
    id: 'T-API-029-WEB-LIVE',
    getPath: () => `/api/admin/finance/transactions/${learnerTx}/entries`,
    trigger: p => openAdminTxDetail(p, true),
    assertNoFallback: p => expect(p.getByRole('heading', { name: 'Bút toán', exact: true })).toHaveCount(0),
    retry: async p => {
      await p.getByRole('button', { name: 'Xem bút toán', exact: true }).click();
      await expect(p.getByRole('heading', { name: 'Bút toán', exact: true })).toBeVisible();
    },
  },
];

for (const c of ADMIN_CASES) {
  test(`${c.id}: admin HTTP 500 shows requestId without demo`, { timeout: 45_000 }, async () => {
    await ready();
    await runOutageCase({ ...c, page: adminPage });
  });
}

const WALLET_CASES = [
  {
    id: 'T-API-146-WEB-LIVE',
    actor: () => learner.page,
    getPath: () => '/api/wallet/me',
    trigger: p => p.goto('/learner/wallet'),
    assertNoFallback: p => expect(p.getByText('12.345', { exact: false })).toHaveCount(0),
    retry: async p => {
      await p.reload();
      await expect(p.getByText('12.345', { exact: false }).first()).toBeVisible();
    },
  },
  {
    id: 'T-API-149-WEB-LIVE',
    actor: () => learner.page,
    getPath: () => '/api/wallet/me/transactions',
    trigger: p => p.goto('/learner/wallet'),
    assertNoFallback: p => expect(p.getByRole('button', { name: `Xem ${learnerTx.slice(0, 8)}` })).toHaveCount(0),
    retry: async p => {
      await p.reload();
      await expect(p.getByRole('button', { name: `Xem ${learnerTx.slice(0, 8)}` })).toBeVisible();
    },
  },
  {
    id: 'T-API-150-WEB-LIVE',
    actor: () => learner.page,
    getPath: () => `/api/wallet/me/transactions/${learnerTx}`,
    trigger: async p => {
      await p.goto('/learner/wallet');
      await p.getByRole('button', { name: `Xem ${learnerTx.slice(0, 8)}` }).click();
    },
    assertNoFallback: async p => {
      const region = p.getByRole('region', { name: 'Chi tiết giao dịch ví' });
      await expect(region).not.toContainText(learnerTx);
      const stillLoading = await region.getByText('Đang tải…', { exact: true }).count();
      await region.getByRole('button', { name: 'Đóng chi tiết' }).click();
      await expect(region).toHaveCount(0);
      assert.equal(stillLoading, 0, 'Detail remains loading after HTTP 500');
    },
    retry: async p => {
      await p.getByRole('button', { name: `Xem ${learnerTx.slice(0, 8)}` }).click();
      await expect(p.getByRole('region', { name: 'Chi tiết giao dịch ví' })).toContainText(learnerTx);
    },
  },
  {
    id: 'T-API-148-WEB-LIVE',
    actor: () => learner.page,
    getPath: () => '/api/wallet/me/escrows',
    trigger: async p => {
      await p.goto('/learner/wallet');
      await p.getByRole('button', { name: 'Tạm giữ Ký quỹ' }).click();
    },
    assertNoFallback: p => expect(p.getByText('Chưa có giao dịch nào trong danh mục này.')).toHaveCount(0),
    retry: async p => {
      await p.reload();
      await p.getByRole('button', { name: 'Tạm giữ Ký quỹ' }).click();
      await expect(p.getByText('Chưa có giao dịch nào trong danh mục này.')).toBeVisible();
    },
  },
  {
    id: 'T-API-147-WEB-LIVE',
    actor: () => tutor.page,
    getPath: () => '/api/wallet/me/earnings',
    trigger: p => p.goto('/tutor/income'),
    retry: async p => {
      await p.reload();
      await expect(p.getByRole('heading', { name: 'Thu nhập từ buổi học đã xác nhận và quyết toán' })).toBeVisible();
    },
  },
  {
    id: 'T-API-102-WEB-LIVE',
    actor: () => learner.page,
    getPath: () => '/api/payments/intents',
    trigger: async p => {
      await p.goto('/learner/wallet');
      await p.locator('.wallet-sandbox').getByRole('button', { name: 'Lệnh nạp', exact: true }).click();
    },
    retry: async p => {
      await p.locator('.wallet-sandbox').getByRole('button', { name: 'Tải lại', exact: true }).click();
      await expect(p.getByRole('region', { name: 'Bảng giao dịch sandbox, có thể cuộn' })).toBeVisible();
    },
  },
  {
    id: 'T-API-103-WEB-LIVE',
    actor: () => tutor.page,
    getPath: () => '/api/payout-requests',
    trigger: async p => {
      await p.goto('/tutor/wallet');
      await p.locator('.wallet-sandbox').getByRole('button', { name: 'Yêu cầu rút', exact: true }).click();
    },
    retry: async p => {
      await p.getByRole('button', { name: 'Tải lại', exact: true }).click();
      await expect(p.getByRole('region', { name: 'Bảng giao dịch sandbox, có thể cuộn' })).toBeVisible();
    },
  },
];

for (const c of WALLET_CASES) {
  test(`${c.id}: HTTP 500 shows requestId without demo`, { timeout: 45_000 }, async () => {
    await ready();
    await runOutageCase({ ...c, page: c.actor() });
  });
}


