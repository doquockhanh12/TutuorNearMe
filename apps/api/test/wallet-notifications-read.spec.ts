import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createReadTestApp, OTHER_ID, USER_ID, TUTOR_ID, project } from './read-test-app.js';

let h: Awaited<ReturnType<typeof createReadTestApp>>;
beforeEach(async () => { h = await createReadTestApp(); });
afterEach(async () => { await h.app.close(); });
const get = (path: string) => request(h.app.getHttpServer()).get(path).set('Cookie', 'tnm_access_dev=valid');

describe('Batch C wallet/notifications HTTP (real guards/services; DB mocked)', () => {
  it.each(['/api/wallet/me', '/api/wallet/me/transactions', '/api/notifications'])('%s requires authentication', async (path) => {
    expect((await request(h.app.getHttpServer()).get(path)).status).toBe(401);
  });
  it.each(['/api/wallet/me', '/api/wallet/me/transactions'])('%s rejects admin wallet access', async (path) => {
    h.identity.role = 'admin';
    expect((await get(path)).status).toBe(403);
    expect(h.db.$queryRaw).not.toHaveBeenCalled(); expect(h.db.ledger_entries.findMany).not.toHaveBeenCalled();
  });
  it('uses the verified view with bound principal and exact decimal string balance', async () => {
    const accounts = [{ financial_account_id: TUTOR_ID, account_type: 'user_available', currency: 'VND',
      status: 'active', balance_minor: '9007199254740993' }];
    h.db.$queryRaw.mockResolvedValue(accounts);
    const r = await get('/api/wallet/me');
    expect(r.status).toBe(200); expect(r.body).toEqual({ data: accounts });
    expect(r.headers['cache-control']).toBe('private, no-store');
    const [sql, user] = h.db.$queryRaw.mock.calls[0];
    expect(sql.join('?')).toContain('public.financial_account_balances');
    expect(sql.join('?')).toContain("b.account_type = 'user_available'");
    expect(sql.join('?')).toContain('b.owner_user_id = ?::uuid');
    expect(user).toBe(USER_ID);
  });
  it('does not invent a wallet when no financial account exists', async () => {
    expect((await get('/api/wallet/me')).body).toEqual({ data: [] });
  });
  it('returns only self account legs of posted transactions without private metadata/counterparty legs', async () => {
    h.identity.role = 'tutor';
    const leg = { id: TUTOR_ID, transaction_id: OTHER_ID, amount_minor: -9007199254740993n,
      financial_accounts: { currency: 'VND', owner_user_id: USER_ID },
      ledger_transactions: { status: 'posted', transaction_type: 'payout_hold',
        created_at: new Date('2026-10-01T00:00:00Z'), posted_at: new Date('2026-10-01T00:01:00Z'),
        metadata: { sensitive: 'secret' }, idempotency_key: 'private' } };
    const before = structuredClone(leg);
    h.db.ledger_entries.findMany.mockImplementation(async ({ where, select }) => {
      expect(where.financial_accounts.is.owner_user_id).toBe(USER_ID);
      expect(where.ledger_transactions.is.status).toBe('posted');
      return [project(leg, select)];
    });
    const r = await get('/api/wallet/me/transactions?currency=VND&order=asc');
    expect(r.status).toBe(200); expect(r.body.data[0].amount_minor).toBe('-9007199254740993');
    expect(r.body.data[0].posted_at).toBe('2026-10-01T00:01:00.000Z');
    expect(r.body.data[0].metadata).toBeUndefined(); expect(r.body.data[0].idempotency_key).toBeUndefined();
    expect(leg).toEqual(before);
    expect(h.db.ledger_entries.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { financial_accounts: { is: { owner_user_id: USER_ID, account_type: 'user_available', currency: 'VND' } },
        ledger_transactions: { is: { status: 'posted', posted_at: undefined } } },
      orderBy: [{ ledger_transactions: { posted_at: 'asc' } }, { id: 'asc' }],
    }));
  });
  it.each(['learner', 'tutor', 'admin'])('notifications allows %s but scopes recipient before reading', async (role) => {
    h.identity.role = role;
    const r = await get('/api/notifications?status=unread');
    expect(r.status).toBe(200);
    expect(h.db.notifications.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { recipient_id: USER_ID, created_at: undefined, read_at: null },
    }));
  });
  it('returns notification data without updating read state', async () => {
    const row = { id: TUTOR_ID, type: 'lesson', title: 'Title', body: 'Body', action_url: null,
      read_at: null, created_at: new Date('2026-10-10T00:00:00Z'), recipient_id: USER_ID, users: { metadata: 'private' } };
    const update = vi.fn(); Object.assign(h.db.notifications, { update });
    h.db.notifications.findMany.mockImplementation(async ({ select }) => [project(row, select)]);
    const r = await get('/api/notifications');
    expect(r.body.data[0].read_at).toBeNull(); expect(r.body.data[0].recipient_id).toBeUndefined();
    expect(r.body.data[0].users).toBeUndefined(); expect(update).not.toHaveBeenCalled(); expect(row.read_at).toBeNull();
  });
  it.each(['/api/notifications', '/api/wallet/me/transactions'])('%s supports empty lists and bounded pagination', async (path) => {
    const r = await get(path + '?page=2&limit=3&order=asc');
    expect(r.status).toBe(200); expect(r.body).toEqual({ data: [], meta: { page: 2, limit: 3, hasMore: false } });
    const delegate = path.includes('wallet') ? h.db.ledger_entries : h.db.notifications;
    expect(delegate.findMany).toHaveBeenCalledWith(expect.objectContaining({ skip: 3, take: 4 }));
  });
  it('uses lookahead pagination and read/date filtering without marking notifications read', async () => {
    h.db.notifications.findMany.mockResolvedValue([{ id: USER_ID }, { id: OTHER_ID }]);
    const r = await get('/api/notifications?status=read&limit=1&from=2026-10-01T00:00:00Z');
    expect(r.status).toBe(200); expect(r.body.data).toHaveLength(1); expect(r.body.meta.hasMore).toBe(true);
    expect(h.db.notifications.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { recipient_id: USER_ID, read_at: { not: null }, created_at: { gte: new Date('2026-10-01T00:00:00Z') } },
    }));
  });
  it.each(['/api/notifications', '/api/wallet/me/transactions'])('rejects other-account/query manipulation on %s', async (path) => {
    for (const query of [`userId=${OTHER_ID}`, 'limit=51', 'page=0', 'sort=secret', 'order=invalid',
      'from=2026-10-01', 'from=2026-10-02T00:00:00Z&to=2026-10-01T00:00:00Z']) {
      expect((await get(`${path}?${query}`)).status).toBe(400);
    }
  });
  it.each(['status=pending', 'status=voided', 'currency=vnd', 'currency=VND&currency=USD'])('rejects unsupported transaction query %s', async (query) => {
    expect((await get(`/api/wallet/me/transactions?${query}`)).status).toBe(400);
  });
  it('rejects unsupported notification status and wallet identity injection', async () => {
    expect((await get('/api/notifications?status=pending')).status).toBe(400);
    expect((await get(`/api/wallet/me?userId=${OTHER_ID}`)).status).toBe(400);
  });
  it('never invokes DB write operations for any wallet or notification GET', async () => {
    const execute = vi.fn(); const update = vi.fn(); const create = vi.fn(); const remove = vi.fn();
    Object.assign(h.db, { $executeRaw: execute });
    Object.assign(h.db.ledger_entries, { update, create, delete: remove });
    Object.assign(h.db.notifications, { update, create, delete: remove });
    await get('/api/wallet/me'); await get('/api/wallet/me/transactions'); await get('/api/notifications');
    expect(execute).not.toHaveBeenCalled(); expect(update).not.toHaveBeenCalled();
    expect(create).not.toHaveBeenCalled(); expect(remove).not.toHaveBeenCalled();
  });
});
