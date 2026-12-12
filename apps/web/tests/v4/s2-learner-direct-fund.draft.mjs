import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { expect } from '@playwright/test';
import {
  available, approve, booking, cancelName, confirmName, create, deposit, expectBound,
  fundingName, hold, launchedOfferings, learner, live, openDetail, pathFor, post, refund,
  requestData, reserve, responseFor, total,
} from './s2-learner-direct-fixture.draft.mjs';

test('LRN-24 holds exact tuition once after short balance and an interrupted desktop reply', { timeout: 100_000 }, async () => {
  const id = await create(launchedOfferings[0], 'Yêu cầu giữ học phí đúng bằng số dư kiểm thử.');
  const fundPath = pathFor(id, 'fund');
  const { page } = learner;
  await approve(id);
  await deposit(total - 1);
  await live.scheduling.pause();
  try {
    const main = await openDetail(id);
    const funding = main.getByRole('region', { name: fundingName });
    const check = funding.getByRole('checkbox', { name: /720\.000 đ cho 4 buổi/ });
    const confirm = funding.getByRole('button', { name: confirmName });
    await expect(funding).toContainText('Gia sư đã chấp thuận điều kiện');
    await expect(confirm).toBeDisabled();
    await expect(funding.getByRole('alert')).toHaveCount(0);
    await check.check();
    const insufficient = responseFor(page, 'POST', fundPath);
    await confirm.click();
    const denied = await insufficient;
    expect(denied.status()).toBe(409);
    expect(await denied.json()).toMatchObject({ code: 'INSUFFICIENT_BALANCE' });
    const operationId = denied.request().postDataJSON().operationId;
    expect(operationId).toMatch(/^[a-f\d-]{36}$/i);
    await expect(funding.getByRole('alert')).toContainText('Số dư khả dụng không đủ');
    await expect(funding.getByRole('link', { name: 'Mở ví' })).toHaveAttribute('href', '/learner/wallet');
    expect(await available()).toBe('719999');
    expect(await booking(id)).toEqual({ reservations: [], lessons: [], ledger: [] });
    expect(await requestData(id)).toMatchObject({ status: 'pending', funding: { fundingStatus: 'unfunded', consentStatus: 'approved' } });
    await deposit(1);
    expect(await available()).toBe('720000');

    const submitted = [];
    const observe = request => {
      if (request.method() === 'POST' && new URL(request.url()).pathname === fundPath) submitted.push(request.postDataJSON());
    };
    page.on('request', observe);
    const forwarded = Promise.withResolvers();
    const release = Promise.withResolvers();
    const routeMatch = url => url.pathname === fundPath;
    const sendWithoutReply = async route => {
      try {
        const result = await route.fetch();
        forwarded.resolve({ status: result.status(), data: await result.json() });
        await release.promise;
        await route.abort('failed');
      } catch (error) { forwarded.reject(error); }
    };
    await page.route(routeMatch, sendWithoutReply, { times: 1 });
    try {
      await confirm.click();
      expect(await forwarded.promise).toMatchObject({ status: 200, data: { requestId: id, fundingStatus: 'reserved', scheduling: { status: 'queued' } } });
      const waiting = funding.getByRole('button', { name: 'Đang xác nhận…' });
      await expect(waiting).toBeDisabled();
      await expect(check).toBeDisabled();
      await waiting.evaluate(button => { button.click(); button.click(); });
      expect(submitted).toEqual([{ operationId }]);
      expect(await booking(id)).toEqual({ reservations: [reserve('reserved')], lessons: [], ledger: [hold] });
      expect(await available()).toBe('0');
      release.resolve();
      await expect(funding.getByRole('alert')).toBeVisible();
      const retried = responseFor(page, 'POST', fundPath);
      await confirm.click();
      expect((await retried).status()).toBe(200);
      expect(submitted).toEqual([{ operationId }, { operationId }]);
    } finally {
      release.resolve();
      page.off('request', observe);
      await page.unroute(routeMatch, sendWithoutReply);
    }
    await expect(funding.getByRole('heading', { name: 'Đã giữ học phí', exact: true })).toBeVisible();
    await expect(main.getByText('Hệ thống đang xử lý lịch học.', { exact: true })).toBeVisible();
    await openDetail(id);
    await expect(confirm).toHaveCount(0);
    expect(await requestData(id)).toMatchObject({ status: 'pending', funding: { fundingStatus: 'reserved', amountMinor: '720000', sessionCount: 4 } });
    expect(await booking(id)).toEqual({ reservations: [reserve('reserved')], lessons: [], ledger: [hold] });
  } finally { await live.scheduling.resume(); }
  await expectBound(id);
  const confirmed = await openDetail(id);
  await expect(confirmed.getByRole('heading', { name: 'Đã giữ học phí cho lịch học' })).toBeVisible();
  expect(await requestData(id)).toMatchObject({ status: 'accepted', funding: { fundingStatus: 'bound' } });
});

test('LRN-25 cancels only pending desktop requests and reconciles a held reservation once', { timeout: 110_000 }, async () => {
  const { page } = learner;
  const offer = launchedOfferings[1];
  const unfunded = await create(offer, 'Hủy yêu cầu trước khi giữ học phí.');
  const held = await create(offer, 'Hủy yêu cầu khi học phí còn được giữ cho yêu cầu.');
  const stale = await create(offer, 'Giữ nguyên lịch đã chốt khi tab cũ thử hủy yêu cầu.');
  await approve(held);
  await approve(stale);
  await deposit(total);
  await live.scheduling.pause();
  let staleTab;
  try {
    expect(await post(learner, pathFor(held, 'fund'), { operationId: randomUUID() }, 200))
      .toMatchObject({ requestId: held, fundingStatus: 'reserved', scheduling: { status: 'queued' } });
    expect(await booking(held)).toEqual({ reservations: [reserve('reserved')], lessons: [], ledger: [hold] });
    const balanceWhileHeld = await available();
    for (const [id, fundingStatus] of [[unfunded, 'unfunded'], [held, 'refunded']]) {
      const main = await openDetail(id);
      const cancel = main.getByRole('button', { name: cancelName, exact: true });
      const cancelled = responseFor(page, 'POST', pathFor(id, 'cancel'));
      await cancel.click();
      const response = await cancelled;
      expect(response.status()).toBe(200);
      expect(await response.json()).toMatchObject({ id, status: 'cancelled' });
      await expect(cancel).toHaveCount(0);
      await openDetail(id);
      await expect(main.getByText('Đã hủy', { exact: true }).first()).toBeVisible();
      expect(await requestData(id)).toMatchObject({ status: 'cancelled', funding: { fundingStatus } });
      expect(await post(learner, pathFor(id, 'cancel'), {}, 200)).toMatchObject({ status: 'cancelled' });
    }
    await delay(1500);
    await page.goto('/requests');
    for (const goal of ['Hủy yêu cầu trước khi giữ học phí.', 'Hủy yêu cầu khi học phí còn được giữ cho yêu cầu.']) {
      const row = page.getByRole('article').filter({ hasText: goal });
      await expect(row.getByText('Đã hủy', { exact: true })).toBeVisible();
    }
    expect(await booking(unfunded)).toEqual({ reservations: [], lessons: [], ledger: [] });
    expect(await booking(held)).toEqual({ reservations: [reserve('refunded')], lessons: [], ledger: [hold, refund] });
    expect(BigInt(await available()) - BigInt(balanceWhileHeld)).toBe(BigInt(total));
    staleTab = await learner.context.newPage();
    await openDetail(stale, staleTab);
    await expect(staleTab.getByRole('button', { name: cancelName, exact: true })).toBeVisible();
    expect(await post(learner, pathFor(stale, 'fund'), { operationId: randomUUID() }, 200))
      .toMatchObject({ requestId: stale, fundingStatus: 'reserved', scheduling: { status: 'queued' } });
  } finally { await live.scheduling.resume(); }
  try {
    const stored = await expectBound(stale);
    const cancelInStaleTab = staleTab.getByRole('button', { name: cancelName, exact: true });
    const blocked = responseFor(staleTab, 'POST', pathFor(stale, 'cancel'));
    await cancelInStaleTab.click();
    expect((await blocked).status()).toBe(409);
    await expect(staleTab.getByRole('main').getByRole('alert')).toBeVisible();
    await openDetail(stale, staleTab);
    await expect(cancelInStaleTab).toHaveCount(0);
    await expect(staleTab.getByRole('link', { name: /Mở thời khóa biểu/ })).toHaveAttribute('href', '/learner/schedule');
    expect(await requestData(stale)).toMatchObject({ status: 'accepted', funding: { fundingStatus: 'bound' } });
    expect(await booking(stale)).toEqual(stored);
  } finally { await staleTab?.close(); }
});
