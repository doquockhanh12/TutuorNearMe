import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { resolve, extname, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const edge = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const appRoot = fileURLToPath(new URL('../..', import.meta.url));
const artifact = resolve(appRoot, process.env.S0_WEB_DIST || 'dist');
const origin = 'http://127.0.0.1:47550';
const index = resolve(artifact, 'index.html');
const contentTypes = { '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2' };
const fixtureId = '10000000-0000-4000-8000-000000000010';
const pageMeta = { page: 1, limit: 20, hasMore: false };
export const dashboards = { guest: '/', learner: '/learner/dashboard', tutor: '/tutor/dashboard', admin: '/admin/dashboard', super_admin: '/super-admin' };
export const oldMessageUrl = '/messages?thread=legacy-fixture';
export const fixtureRequest = '/requests/' + fixtureId;
const roleList = Object.keys(dashboards);

function account(role) {
  const id = `10000000-0000-4000-8000-00000000000${roleList.indexOf(role)}`;
  return { id, role, status: 'active', display_name: 'Tài khoản kiểm thử ' + role, email: role + '@example.test' };
}

function mockApi(path, request, state) {
  const loggedIn = state.role !== 'guest';
  const current = loggedIn ? account(state.role) : null;
  const session = current && { user: current, context: { accountId: current.id, context: '20000000-0000-4000-8000-00000000000' + roleList.indexOf(state.role) } };
  if (path === '/api/auth/me') {
    return loggedIn ? { json: session } : { status: 401, json: { code: 'AUTH_SESSION_INVALID' } };
  }
  if (path === '/api/auth/csrf' || path === '/api/auth/csrf/session') return { json: { csrfToken: 'fixture' } };
  if (path === '/api/auth/refresh') return { status: 401, json: { code: 'AUTH_SESSION_INVALID' } };
  if (path === '/api/auth/login') return state.loginResponse ?? { status: 401, json: { code: 'AUTH_INVALID_CREDENTIALS' } };
  if (path === '/api/users/me/profile') return { json: current };
  if (path === '/api/auth/realtime') return { status: 204 };
  if (path === '/api/auth/accounts') return { json: { accounts: ['learner', 'tutor'].map(account) } };
  if (path === '/api/auth/account/switch') {
    const target = ['learner', 'tutor'].find(role => account(role).id === request.postDataJSON()?.accountId);
    assert(target, 'unknown fixture account');
    state.role = target;
    const { json } = mockApi('/api/auth/me', request, state);
    return { json: { ...json, state: 'authenticated' } };
  }
  if (path === '/api/identity/verification/status') return { json: { status: 'verified' } };
  if (path === '/api/tutors/me/profile') return { json: {
    id: fixtureId, moderation_status: 'approved', tutor_subjects: [], tutor_levels: [], tutor_formats: [],
  } };
  if (path === '/api/wallet/me') return { json: { data: [{ currency: 'VND', balance_minor: '0' }], held_balance_minor: '0', pending_balance_minor: '0' } };
  if (path === '/api/learners/me/profile') return { json: { id: current?.id, account_type: 'learner' } };
  if (path === '/api/notifications') return { json: { data: state.notifications ?? [], meta: pageMeta } };
  if (/^\/api\/notifications\/[^/]+\/read$/.test(path)) return { json: { id: path.split('/')[3], read_at: '2026-12-07T00:00:00Z' } };
  if (path === '/api' + fixtureRequest + '/cancel') {
    if (state.cancelResponse) return state.cancelResponse;
    state.requestStatus = 'cancelled';
    return { json: { id: fixtureId, status: 'cancelled' } };
  }
  if (path === '/api' + fixtureRequest) return { json: { id: fixtureId, learner_id: account('learner').id, source_type: 'direct', fee_per_session_minor: '150000', status: state.requestStatus || 'pending', goal: 'Yêu cầu học của fixture', disciplines: { name: 'Toán' } } };
  return { json: { data: [], meta: pageMeta } };
}

export async function browserFixture() {
  assert(existsSync(index), 'Build Website API mode before running S0 browser tests.');
  return chromium.launch({
    ...(process.env.S0_WEB_BROWSER || existsSync(edge) ? { executablePath: process.env.S0_WEB_BROWSER || edge } : {}),
    args: ['--disable-background-networking'],
  });
}

export async function scenario(browser, state, { width = 1440, theme = 'light' } = {}) {
  const context = await browser.newContext({ baseURL: origin, viewport: { width, height: 900 }, reducedMotion: 'reduce', colorScheme: theme, serviceWorkers: 'block' });
  await context.addInitScript(({ mode, expectedOrigin }) => {
    if (window === window.top && location.origin === expectedOrigin) {
      window.localStorage.setItem('tnm.theme', mode);
    }
  }, { mode: theme, expectedOrigin: origin });
  const requests = [], pageErrors = [], consoleErrors = [];
  await context.route('**/*', async route => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin !== origin) return route.fulfill({ status: 204 });
    if (url.pathname.startsWith('/api/')) {
      if (url.pathname === '/api/auth/me') {
        await state.beforeAuthResponse?.();
        if (state.authDelay) await new Promise(resolve => setTimeout(resolve, state.authDelay));
      }
      const response = mockApi(url.pathname, request, state);
      requests.push({ method: request.method(), path: url.pathname, status: response.status ?? 200 });
      return route.fulfill(response);
    }
    const path = resolve(artifact, '.' + url.pathname);
    if (!path.startsWith(artifact + sep) || request.isNavigationRequest()) return route.fulfill({ path: index });
    if (!existsSync(path)) return route.fulfill({ status: 204 });
    return route.fulfill({ body: readFileSync(path), ...(contentTypes[extname(path)] && { contentType: contentTypes[extname(path)] }) });
  });
  context.on('page', page => {
    page.on('pageerror', error => pageErrors.push(error.message));
    page.on('console', message => {
      if (message.type() !== 'error') return;
      const expected = new Set(requests.filter(({ status }) => status >= 400).map(({ path }) => origin + path));
      if (message.text().startsWith('Failed to load resource:') && expected.has(message.location().url)) return;
      consoleErrors.push(message.text());
    });
  });
  return { page: await context.newPage(), context, requests, pageErrors, consoleErrors };
}

export function assertNoChat(requests) {
  assert.deepEqual(requests.filter(({ path }) => /^\/api\/(?:conversations|commercial-offers)(?:\/|$)/.test(path)), []);
}
