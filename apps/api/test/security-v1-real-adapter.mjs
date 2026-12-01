import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { Readable } from 'node:stream';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const [compiledDirectory] = process.argv.slice(2);
assert.ok(compiledDirectory && process.platform === 'linux' && process.getuid?.() !== 0);
const compiled = name => import(pathToFileURL(resolve(compiledDirectory, `${name}.js`)).href);
const { clamavSocket, liteAttestation } = await compiled('clamav-attestation');
const { ClamdInstreamScanner } = await compiled('scanner/clamd-instream');
const probe = liteAttestation('test');
const scanner = ClamdInstreamScanner.unix('LITE_REAL', probe, clamavSocket);

// The standard inert antivirus test string exists only in memory.
const safe = Buffer.from('TutorNearMe Security V1 benign INSTREAM fixture');
const eicar = Buffer.concat([Buffer.from('X5O!P%@AP[4\\PZX54(P^)7CC)7}$'), Buffer.from('EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*')]);
const outcomes = [];
for (const [name, payload, expected] of [['clean', safe, 'CLEAN'], ['eicar', eicar, 'INFECTED']]) {
  const fileId = randomUUID();
  const object = { fileId, storageKey: `fixture/${fileId}`, objectVersion: randomUUID(),
    sha256: createHash('sha256').update(payload).digest('hex'), sizeBytes: payload.length, policyRevision: 'fixture-only' };
  const signal = AbortSignal.timeout(20_000);
  const result = await scanner.scan({ object, signal, verify: async () => object,
    open: async () => Readable.from([payload]) });
  assert.equal(result.status, expected);
  assert.equal(result.settlement, 'SETTLED');
  if (result.runtime) assert.deepEqual(result.object, object);
  outcomes.push({ name, result: result.status, engineVersion: result.runtime?.engineVersion, generation: result.runtime?.generation });
}
console.log(JSON.stringify({ scope: 'actual TypeScript adapter + real Linux daemon; memory fixtures, no HTTP/Storage', outcomes }));
