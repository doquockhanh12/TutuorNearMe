import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { expect } from '@playwright/test';
import { browserFixture, scenario } from './v4/s0-browser-fixture.js';

const appealId = 'f2400000-0000-4000-8000-000000000007';
const issueId = 'f2400000-0000-4000-8000-000000000008';
const accountId = 'f2400000-0000-4000-8000-000000000009';
const caseId = 'f2400000-0000-4000-8000-000000000010';
const lessonId = 'f2400000-0000-4000-8000-000000000011';
const requestId = 'f2400000-0000-4000-8000-000000000012';
const submissionId = 'f2400000-0000-4000-8000-000000000013';
const initialSubmissionId = 'f2400000-0000-4000-8000-000000000014';
const timestamp = '2026-11-23T10:00:00Z';
const meta = { page: 1, limit: 20, hasMore: false };
const appealApiPath = /^\/api\/(?:admin\/)?appeals(?:\/|$)/;

let browser;
before(async () => { browser = await browserFixture(); });
after(async () => { await browser?.close(); });

test('Admin opens appeal metadata from the list without requesting protected appeal content', async () => {
  const { context, page, pageErrors } = await scenario(browser, { role: 'admin' });
  try {
    const appealRequests = [];
    await page.route(url => appealApiPath.test(url.pathname) || url.pathname.includes(appealId), route => {
      const request = route.request();
      const path = new URL(request.url()).pathname;
      appealRequests.push(`${request.method()} ${path}`);
      if (path !== '/api/admin/appeals' || request.method() !== 'GET') {
        return route.fulfill({ status: 404 });
      }
      return route.fulfill({ json: { data: [{
        id: appealId, issue_id: issueId, appellant_id: accountId,
        reason: 'other', status: 'pending', created_at: timestamp, reviewed_at: null,
      }], meta } });
    });

    await page.goto('/admin/appeals');
    const detail = page.getByRole('region', { name: 'Chi tiết hồ sơ' });
    await expect(detail).toHaveCount(0);
    const appealRow = page.getByRole('row').filter({ has: page.getByRole('cell', { name: 'Khác', exact: true }) });
    await appealRow.getByRole('button', { name: 'Xem', exact: true }).click();
    await expect(detail.getByText('Khác', { exact: true })).toBeVisible();
    await expect(detail.getByText('Chờ xử lý', { exact: true })).toBeVisible();
    await detail.getByRole('button', { name: 'Đóng chi tiết' }).click();
    await expect(detail).toHaveCount(0);
    assert.deepEqual([...new Set(appealRequests)], ['GET /api/admin/appeals']);
    assert.deepEqual(pageErrors, []);
  } finally {
    await context.close();
  }
});

test('Admin Finance Disputes displays the server appeal response as literal text when opened', async () => {
  const { context, page, pageErrors } = await scenario(browser, { role: 'admin' });
  try {
    const initialReason = 'Giải trình ban đầu về kết quả buổi học.';
    const reason = 'Giải trình đã lưu <tnm-appeal-probe>Nhóm A & "nhóm B"</tnm-appeal-probe>';
    const listPath = '/api/admin/finance/disputes';
    const detailPath = `${listPath}/${caseId}`;
    const responses = {
      [listPath]: { data: [{
        id: caseId, lesson_id: lessonId, status: 'open', reason: initialReason,
        created_at: timestamp, attention_required: false,
      }], meta },
      [detailPath]: {
        lessonId, status: 'scheduled', report: null, submittedAt: null, evidence: [],
        assessment: null, dispute: null, escrow: null, financialWindow: null,
        completionWindow: null, teachingOutcome: null, attendance: null,
        canonicalAppeal: {
          id: caseId, canonicalCaseId: caseId, lessonId, requestId, issueKind: 'teaching_outcome',
          status: 'open', revision: 2, queuedAt: timestamp, attentionRequired: false, decisions: [],
          submissions: [
            { id: initialSubmissionId, actorRole: 'learner', kind: 'initial', reason: initialReason,
              submittedAt: timestamp, reconsiderationReview: null, evidenceIds: [] },
            { id: submissionId, actorRole: 'tutor', kind: 'response', reason,
              submittedAt: '2026-11-23T10:05:00Z', reconsiderationReview: null, evidenceIds: [] },
          ],
        },
      },
    };
    const reads = [];
    await page.route(url => appealApiPath.test(url.pathname)
      || url.pathname === listPath || url.pathname.startsWith(`${listPath}/`), route => {
      const request = route.request();
      const path = new URL(request.url()).pathname;
      reads.push(`${request.method()} ${path}`);
      if (request.method() !== 'GET' || !Object.hasOwn(responses, path)) return route.fulfill({ status: 404 });
      return route.fulfill({ json: responses[path] });
    });

    await page.goto('/admin/finance');
    const open = page.getByRole('button', { name: 'Xem bằng chứng và xử lý' });
    await expect(open).toBeVisible();
    await expect(page.getByText(reason, { exact: true })).toHaveCount(0);
    await open.click();
    const renderedReason = page.getByRole('region', { name: 'Xử lý hồ sơ khiếu nại buổi học', exact: true })
      .getByText(reason, { exact: true });
    await expect(renderedReason).toBeVisible();
    assert.equal(await renderedReason.textContent(), reason);
    await expect(page.locator('tnm-appeal-probe')).toHaveCount(0);
    assert.deepEqual([...new Set(reads)], [`GET ${listPath}`, `GET ${detailPath}`]);
    assert.deepEqual(pageErrors, []);
  } finally {
    await context.close();
  }
});
