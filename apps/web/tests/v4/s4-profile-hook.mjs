import { registerHooks } from 'node:module';
import { resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';

if (process.env.TNM_S4_SIMULATED !== '1') throw new Error('S4 simulated profile requires explicit opt-in');
if (!process.env.S1_API_DIST || !process.env.S1_WEB_DIST) throw new Error('S4 requires explicit API and Web artifacts');
const apiRoot = resolve(process.cwd(), process.env.S1_API_DIST);
const target = pathToFileURL(resolve(apiRoot, 'payments/sandbox-provider.js')).href;
const harness = pathToFileURL(resolve('apps/web/tests/v4/s1-live/harness.mjs')).href;
const key = Symbol.for('tnm.s4.simulated.profile');
const replaceOnce = (source, needle, replacement) => {
  if (source.split(needle).length !== 2) throw new Error('S4 profile anchor mismatch; refusing to run');
  return source.replace(needle, replacement);
};
registerHooks({ load(url, context, nextLoad) {
  const result = nextLoad(url, context);
  if (url !== target && url !== harness) return result;
  let source = String(result.source);
  if (url === target) {
    source = replaceOnce(source, 'export function sandboxEnvironment(nodeEnv, authUrl, dbUrl) {', `export function sandboxEnvironment(nodeEnv, authUrl, dbUrl) {
      const p = globalThis[Symbol.for('tnm.s4.simulated.profile')];
      return Boolean(p && nodeEnv === 'development' && authUrl === p.authUrl && dbUrl === p.databaseUrl);
      `);
  } else {
    if (!source.includes("OTP_DELIVERY_MODE: 'disabled', PAYOS_DEPOSITS_ENABLED: 'false'")) throw new Error('S4 requires disabled PayOS');
    source = replaceOnce(source, '    // Read the app module from an empty owned directory', `    const s4url = new URL(profile.runtimeDatabaseUrl);
    const s4auth = new URL(authGatewayOrigin);
    const { rows: [s4db] } = await profile.operator.query("SELECT current_setting('data_directory') AS dir, current_setting('listen_addresses') AS address, current_database() AS name");
    const s4root = resolve(root, 'tmp', 's0-postgres') + sep;
    assert.equal(s4url.hostname, local); assert.equal(s4url.pathname, '/tnm_s1_auth');
    assert.equal(s4auth.hostname, local); assert.equal(s4auth.protocol, 'https:');
    assert.equal(s4db.address, local); assert.equal(s4db.name, 'tnm_s1_auth');
    assert.ok(resolve(s4db.dir).startsWith(s4root) && /^tnm-s0-/.test(resolve(s4db.dir).slice(s4root.length).split(sep)[0]));
    globalThis[Symbol.for('tnm.s4.simulated.profile')] = Object.freeze({authUrl: authGatewayOrigin, databaseUrl: profile.runtimeDatabaseUrl});
    // Read the app module from an empty owned directory`);
    source = replaceOnce(source, '    backend = await app.getUrl();', `    backend = await app.getUrl();
    assert.equal(config.get('PAYOS_DEPOSITS_ENABLED'), 'false');
    const { PaymentsService } = await load('payments/payments.service');
    const s4payments = app.get(PaymentsService);
    assert.equal(s4payments.enabled, true);
    const s4backend = new URL(backend); assert.equal(s4backend.hostname, local);
    s4payments.callbackPort = Number(s4backend.port);
    const { PayosTopupService } = await load('payments/payos-topup.service');
    assert.equal(app.get(PayosTopupService).enabled, false);
    const { providerSignature } = await load('payments/sandbox-provider');
    globalThis[Symbol.for('tnm.s4.sign')] = (timestamp, body) => {
      assert.ok(globalThis[Symbol.for('tnm.s4.simulated.profile')]);
      assert.equal(typeof timestamp, 'string'); assert.ok(Buffer.isBuffer(body));
      return providerSignature(s4payments.key, timestamp, body);
    };`);
    source = replaceOnce(source, '      tls.setDefaultCACertificates(trusted);', `      delete globalThis[Symbol.for('tnm.s4.sign')];
      delete globalThis[Symbol.for('tnm.s4.simulated.profile')];
      tls.setDefaultCACertificates(trusted);`);
  }
  return { ...result, source };
}});

