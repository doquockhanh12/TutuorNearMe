import { createHash } from 'node:crypto';
import { Duplex, Readable } from 'node:stream';
import { describe, expect, it, vi } from 'vitest';
import { ClamdInstreamScanner } from './clamd-instream.js';
import { FixtureScanner, type ScanRequest, type ScannerRuntime } from './malware-scanner.js';

const content = Buffer.alloc(80 * 1024, 0x61);
const digest = (b: Buffer) => createHash('sha256').update(b).digest('hex');
const target = Object.freeze({ fileId: 'file', objectVersion: 'v1', storageKey: 'private/key',
  sizeBytes: content.length, sha256: digest(content), policyRevision: 'fixture-rev' });
const runtime: ScannerRuntime = { mode: 'TEST_SIGNATURES', ready: true, engineVersion: 'fixture-engine',
  signatureProfile: 'test', environment: 'test', manifestSha256: digest(Buffer.from('fixture manifest')),
  generation: 'gen1', instanceId: 'daemon1' };

function request(): ScanRequest {
  return { object: target, verify: () => Promise.resolve(target), open: () => Promise.resolve(Readable.from([content])),
    signal: new AbortController().signal };
}

function peer(reply = 'stream: OK\0', delay = false) {
  const writes: Buffer[] = [];
  const socket = new Duplex({
    read() {},
    write(chunk: Buffer, _, done) {
      writes.push(Buffer.from(chunk));
      const complete = () => {
        done();
        if (chunk.length === 4 && chunk.readUInt32BE() === 0) {
          const response = Buffer.from(reply, 'latin1');
          socket.push(response.subarray(0, 3));
          socket.push(response.subarray(3));
          socket.push(null);
        }
      };
      if (delay) setTimeout(complete, 2);
      else complete();
    },
  });
  return { socket, writes };
}

const fake = (socket: Duplex, probe = () => Promise.resolve(runtime)) =>
  ClamdInstreamScanner.protocolTest(probe, () => Promise.resolve(socket));

describe('Clamd INSTREAM contract with harmless in-memory fixtures', () => {
  it('honors writable backpressure, length framing, byte order and one fragmented NUL-terminated reply', async () => {
    const { socket, writes } = peer('stream: OK\0', true);
    expect(await fake(socket).scan(request())).toEqual({ status: 'CLEAN', settlement: 'SETTLED', runtime, object: target });
    expect(writes[0].equals(Buffer.from('zINSTREAM\0'))).toBe(true);
    const frames = writes.slice(1, -1);
    expect(frames.map(f => f.readUInt32BE())).toEqual([65536, 16384]);
    expect(Buffer.concat(frames.map(f => f.subarray(4))).equals(content)).toBe(true);
    expect(writes.at(-1)).toEqual(Buffer.alloc(4));
  });

  it.each([
    ['stream: Fixture.A FOUND\0', 'INFECTED'], ['stream: Heuristics.Limits.Exceeded.MaxFiles FOUND\0', 'LIMIT_EXCEEDED'],
    ['stream: Heuristics.Encrypted.Zip FOUND\0', 'UNSCANNABLE'], ['stream: Out of memory ERROR\0', 'RESOURCE_EXHAUSTED'],
    ['stream: queue full ERROR\0', 'OVERLOADED'], ['stream: read failed ERROR\0', 'ERROR'],
    ['INSTREAM size limit exceeded. ERROR\0', 'LIMIT_EXCEEDED'],
  ])('maps one finished daemon result %j', async (reply, status) => {
    const proof = ['UNSCANNABLE', 'LIMIT_EXCEEDED'].includes(status) ? { runtime, object: target } : {};
    expect(await fake(peer(reply).socket).scan(request())).toEqual({ status, settlement: 'SETTLED', ...proof });
  });

  it.each(['stream: OK', 'other: OK\0', 'stream: OK\n', 'stream: OK\0stream: OK\0', 'x'.repeat(1025)])(
    'rejects malformed or incomplete reply %#', async reply => {
      expect(await fake(peer(reply).socket).scan(request())).toEqual({ status: 'ERROR', settlement: 'UNCERTAIN' });
    });

  it.each([Buffer.from('short'), Buffer.alloc(content.length, 3), Buffer.alloc(content.length + 1)])(
    'does not finalize truncated, mismatched or oversized input %#', async bytes => {
      const { socket, writes } = peer();
      expect(await fake(socket).scan({ ...request(), open: () => Promise.resolve(Readable.from([bytes])) }))
        .toEqual({ status: 'UNSCANNABLE', settlement: 'UNCERTAIN' });
      expect(writes.some(f => f.equals(Buffer.alloc(4)))).toBe(false);
    });

  it('rejects a clean reply before transfer completion', async () => {
    const socket = new Duplex({ read() {}, write(_chunk, _encoding, done) { this.push(Buffer.from('stream: OK\0')); done(); } });
    expect(await fake(socket).scan(request())).toEqual({ status: 'ERROR', settlement: 'UNCERTAIN' });
  });

  it.each([{ generation: 'gen2' }, { ready: false }, { instanceId: 'daemon2' }, { environment: 'staging' as const },
    { manifestSha256: digest(Buffer.from('other')) }])('rejects changed readiness or engine identity %#', async change => {
    const probe = vi.fn().mockResolvedValueOnce(runtime).mockResolvedValueOnce({ ...runtime, ...change });
    expect(await fake(peer().socket, probe).scan(request())).toEqual({ status: 'ERROR', settlement: 'SETTLED' });
  });

  it('rejects changed object version or revoked access after transfer', async () => {
    for (const after of [{ ...target, objectVersion: 'v2' }, null]) {
      const verify = vi.fn().mockResolvedValueOnce(target).mockResolvedValueOnce(after);
      expect(await fake(peer().socket).scan({ ...request(), verify })).toEqual({ status: 'UNSCANNABLE', settlement: 'SETTLED' });
    }
  });

  it('cancels a stalled active transfer and retains the uncertain slot', async () => {
    const abort = new AbortController();
    const source = new Readable({ read() { abort.abort(); } });
    const result = await fake(peer().socket).scan({ ...request(), signal: abort.signal, open: () => Promise.resolve(source) });
    expect(result).toEqual({ status: 'ERROR', settlement: 'UNCERTAIN' });
    expect(source.destroyed).toBe(true);
  });

  it('maps a failed connection before sending any bytes', async () => {
    const scanner = ClamdInstreamScanner.protocolTest(() => Promise.resolve(runtime),
      () => Promise.reject(Object.assign(new Error('busy'), { code: 'EAGAIN' })));
    expect(await scanner.scan(request())).toEqual({ status: 'OVERLOADED', settlement: 'SETTLED' });
  });

  it('times out during a stalled transfer when the caller budget expires', async () => {
    const abort = new AbortController();
    const socket = new Duplex({ read() {}, write() { abort.abort(new DOMException('Deadline reached', 'TimeoutError')); } });
    expect(await fake(socket).scan({ ...request(), signal: abort.signal })).toEqual({ status: 'TIMEOUT', settlement: 'UNCERTAIN' });
  });

  it('enforces its own idle timeout and destroys a stalled storage reader', async () => {
    const source = new Readable({ read() {} });
    const result = await fake(peer().socket).scan({ ...request(), open: () => Promise.resolve(source) });
    expect(result).toEqual({ status: 'TIMEOUT', settlement: 'UNCERTAIN' });
    expect(source.destroyed).toBe(true);
  }, 10_000);

  it('keeps settlement uncertain on a midstream socket disconnect', async () => {
    const socket = new Duplex({ read() {}, write(_chunk, _encoding, done) {
      done(Object.assign(new Error('fixture peer disconnected'), { code: 'ECONNRESET' }));
    } });
    expect(await fake(socket).scan(request())).toEqual({ status: 'ERROR', settlement: 'UNCERTAIN' });
  });

  it('refuses TCP or relative endpoints for the real adapter', () => {
    for (const path of ['tcp://localhost:3310', 'clamd.sock', '//server/socket', '/var/../socket']) {
      expect(() => ClamdInstreamScanner.unix('LITE_REAL', () => Promise.resolve(runtime), path)).toThrow();
    }
  });

  it('does not permit a test signature engine in production', async () => {
    const connect = vi.fn();
    const scanner = ClamdInstreamScanner.protocolTest(() => Promise.resolve({ ...runtime, environment: 'production' }), connect);
    expect(await scanner.scan(request())).toEqual({ status: 'ERROR', settlement: 'SETTLED' });
    expect(connect).not.toHaveBeenCalled();
  });

  it('MOCK requires an explicit fixture verdict and verified bytes', async () => {
    const probe = () => Promise.resolve({ ...runtime, mode: 'MOCK' as const });
    expect((await new FixtureScanner(probe, new Map()).scan(request())).status).toBe('UNSCANNABLE');
    expect((await new FixtureScanner(probe, new Map([[target.sha256, 'CLEAN']])).scan(request())).status).toBe('CLEAN');
    expect((await new FixtureScanner(probe, new Map([[target.sha256, 'CLEAN']])).scan({
      ...request(), open: () => Promise.resolve(Readable.from([Buffer.from('unlisted fixture')])),
    })).status).toBe('UNSCANNABLE');
  });
});
