import { lstat, realpath } from 'node:fs/promises';
import { createConnection } from 'node:net';
import { posix } from 'node:path';
import type { Duplex } from 'node:stream';
import { ScanFailure, VerifiedScanner, verifyStream, waitFor, within,
  type RuntimeProbe, type ScanRequest, type ScanResult, type ScannerMode, type ScanStatus } from './malware-scanner.js';

type Connect = (signal: AbortSignal) => Promise<Duplex>;

function localSocket(path: string): Connect {
  if (!posix.isAbsolute(path) || posix.normalize(path) !== path || path.startsWith('//')
    || path.includes('\\') || Array.from(path).some(character => character.charCodeAt(0) < 32)) {
    throw new Error('An absolute local Unix socket path is required');
  }
  return async signal => {
    const [socketStat, directoryStat, resolved] = await Promise.all([lstat(path), lstat(posix.dirname(path)), realpath(path)]);
    if (!socketStat.isSocket() || !directoryStat.isDirectory() || resolved !== path
      || (socketStat.mode & 0o007) !== 0 || (directoryStat.mode & 0o002) !== 0) throw new ScanFailure('ERROR');
    signal.throwIfAborted();
    return new Promise((resolve, reject) => {
      const socket = createConnection({ path });
      const abort = () => { socket.destroy(); reject(signal.reason); };
      signal.addEventListener('abort', abort, { once: true });
      socket.once('error', reject);
      socket.once('close', () => signal.removeEventListener('abort', abort));
      socket.once('connect', () => { signal.removeEventListener('abort', abort); resolve(socket); });
    });
  };
}

function responseStatus(bytes: Buffer): ScanStatus {
  if (bytes.length < 2 || bytes.at(-1) !== 0) throw new ScanFailure('ERROR');
  const record = bytes.subarray(0, -1).toString('latin1');
  if (!/^[\x20-\x7e]+$/u.test(record)) throw new ScanFailure('ERROR');
  // CLEAN records no detection under the scanner's current engine and signatures.
  if (record === 'stream: OK') return 'CLEAN';
  if (/^INSTREAM size limit exceeded\.? ERROR$/u.test(record)) return 'LIMIT_EXCEEDED';
  const found = /^stream: ([A-Za-z0-9_.:-]+) FOUND$/u.exec(record);
  if (found) {
    if (found[1].startsWith('Heuristics.Limits.Exceeded')) return 'LIMIT_EXCEEDED';
    if (found[1].startsWith('Heuristics.Encrypted.')) return 'UNSCANNABLE';
    return 'INFECTED';
  }
  const error = /^stream: (.+) ERROR$/u.exec(record);
  if (!error) throw new ScanFailure('ERROR');
  if (/out of memory|cannot allocate memory/i.test(error[1])) return 'RESOURCE_EXHAUSTED';
  if (/queue full/i.test(error[1])) return 'OVERLOADED';
  return 'ERROR';
}

// One outstanding write callback at a time bounds the writable queue even when the peer stalls.
function send(socket: Duplex, bytes: Buffer, signal: AbortSignal): Promise<void> {
  signal.throwIfAborted();
  return waitFor(new Promise<void>((resolve, reject) => {
    socket.write(bytes, error => error ? reject(error) : resolve());
  }), signal);
}

export class ClamdInstreamScanner extends VerifiedScanner {
  private constructor(mode: Exclude<ScannerMode, 'MOCK'>, probe: RuntimeProbe, private readonly connect: Connect) {
    super(mode, probe);
  }

  static unix(mode: Exclude<ScannerMode, 'MOCK'>, probe: RuntimeProbe, path: string) {
    return new ClamdInstreamScanner(mode, probe, localSocket(path));
  }

  static protocolTest(probe: RuntimeProbe, connect: Connect) {
    return new ClamdInstreamScanner('TEST_SIGNATURES', probe, connect);
  }

  protected async inspect(request: ScanRequest, signal: AbortSignal, state: Pick<ScanResult, 'settlement'>): Promise<ScanStatus> {
    const connectBudget = within(signal, 2000);
    connectBudget.throwIfAborted();
    const connecting = this.connect(connectBudget).then(socket => {
      if (connectBudget.aborted) { socket.destroy(); connectBudget.throwIfAborted(); }
      return socket;
    });
    const socket = await waitFor(connecting, connectBudget);
    const failure = new AbortController();
    const active = AbortSignal.any([signal, failure.signal]);
    const replies: Buffer[] = [];
    let replyBytes = 0;
    let finalFrameStarted = false;
    let ended = false;
    try {
      const reply = new Promise<ScanStatus>((resolve, reject) => {
        const fail = (error: Error) => { failure.abort(error); reject(error); };
        socket.on('error', fail);
        socket.on('data', (part: Buffer) => {
          replyBytes += part.length;
          if (replyBytes > 1024) { fail(new ScanFailure('ERROR')); return; }
          if (!finalFrameStarted) { fail(new ScanFailure('ERROR')); return; }
          replies.push(Buffer.from(part));
        });
        socket.once('close', () => { if (!ended) fail(new ScanFailure('ERROR')); });
        socket.once('end', () => {
          ended = true;
          try { resolve(responseStatus(Buffer.concat(replies))); } catch (error) {
            fail(error instanceof Error ? error : new ScanFailure('ERROR'));
          }
        });
      });
      // An early close may reject the reply while the storage stream is still transferring.
      void reply.catch(() => undefined);
      active.throwIfAborted();
      state.settlement = 'UNCERTAIN';
      await send(socket, Buffer.from('zINSTREAM\0'), within(active, 5000));
      await verifyStream(request, active, async (chunk, budget) => {
        const frame = Buffer.allocUnsafe(4 + chunk.length);
        frame.writeUInt32BE(chunk.length);
        chunk.copy(frame, 4);
        await send(socket, frame, budget);
      });
      const engine = within(active, 20_000);
      finalFrameStarted = true;
      await send(socket, Buffer.alloc(4), within(engine, 5000));
      const status = await waitFor(reply, engine);
      state.settlement = 'SETTLED';
      return status;
    } finally { socket.destroy(); }
  }
}
