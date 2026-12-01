import { createHash } from 'node:crypto';
import { constants } from 'node:fs';
import { lstat, open, readFile } from 'node:fs/promises';
import { createConnection } from 'node:net';
import { ScanFailure, waitFor, within, type RuntimeProbe, type ScannerRuntime } from './scanner/malware-scanner.js';

export const clamavSocket = '/run/tnm-clamav-gate0/clamd.sock';
const directory = '/run/tnm-clamav-attestation';
const snapshotPath = `${directory}/snapshot.json`;
const manifestPath = '/var/lib/tnm-clamav-gate0/db.sha256';
const configPath = '/var/lib/tnm-clamav-gate0/clamd.conf';
const leasePath = '/run/tnm-clamav-client/backend.lock';
const minute = 60_000;

async function rootFile(path: string, max: number) {
  const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const stat = await file.stat();
    if (!stat.isFile() || stat.uid !== 0 || (stat.mode & 0o022) !== 0 || stat.nlink !== 1 || stat.size > max) {
      throw new ScanFailure('ERROR');
    }
    const content = Buffer.alloc(max + 1);
    const { bytesRead } = await file.read(content, 0, content.length, 0);
    if (bytesRead !== stat.size) throw new ScanFailure('ERROR');
    return content.subarray(0, bytesRead);
  } finally { await file.close(); }
}

function requireAge(value: unknown, now: number, maximum: number) {
  const instant = typeof value === 'string' ? Date.parse(value) : NaN;
  if (!Number.isFinite(instant) || instant > now + 1000 || now - instant >= maximum) throw new ScanFailure('ERROR');
}

async function assertExclusiveLease() {
  const [lease, parent, active] = await Promise.all([
    lstat(leasePath, { bigint: true }), lstat('/run/tnm-clamav-client'), readFile('/proc/locks', 'ascii'),
  ]);
  if (!lease.isFile() || lease.uid !== 0n || (lease.mode & 0o027n) !== 0n || !parent.isDirectory()
    || parent.uid !== 0 || (parent.mode & 0o027) !== 0) throw new ScanFailure('ERROR');
  // Linux exposes device major/minor in hexadecimal and the inode in decimal.
  const major = ((lease.dev >> 8n) & 0xfffn) | ((lease.dev >> 32n) & 0xfffff000n);
  const minor = (lease.dev & 0xffn) | ((lease.dev >> 12n) & 0xffffff00n);
  const held = active.split('\n').some(line => {
    const [_, kind, advisory, mode, pid, device] = line.trim().split(/\s+/u);
    if (kind !== 'FLOCK' || advisory !== 'ADVISORY' || mode !== 'WRITE' || pid !== String(process.pid)) return false;
    const [deviceMajor, deviceMinor, inode] = device.split(':');
    return BigInt(`0x${deviceMajor}`) === major && BigInt(`0x${deviceMinor}`) === minor && BigInt(inode) === lease.ino;
  });
  if (!held) throw new ScanFailure('ERROR');
}

function command(message: 'PING' | 'VERSION', signal: AbortSignal) {
  return new Promise<string>((resolve, reject) => {
    signal.throwIfAborted();
    const socket = createConnection({ path: clamavSocket });
    let response = '';
    const abort = () => socket.destroy(signal.reason instanceof Error ? signal.reason : new ScanFailure('ERROR'));
    signal.addEventListener('abort', abort, { once: true });
    socket.once('connect', () => socket.write(`z${message}\0`));
    socket.on('data', chunk => {
      response += (chunk as Buffer).toString('latin1');
      if (response.length > 256) socket.destroy(new ScanFailure('ERROR'));
    });
    socket.once('error', reject);
    socket.once('end', () => {
      if (!/^[ -~]+\0$/u.test(response)) reject(new ScanFailure('ERROR'));
      else resolve(response.slice(0, -1));
    });
    socket.once('close', () => {
      signal.removeEventListener('abort', abort);
      reject(new ScanFailure('ERROR'));
    });
  });
}

export function liteAttestation(environment: ScannerRuntime['environment']): RuntimeProbe {
  return async signal => {
    const budget = within(signal, 2000);
    return waitFor((async () => {
      if (process.platform !== 'linux' || process.getuid?.() === 0) throw new ScanFailure('ERROR');
      await assertExclusiveLease();
      const dir = await lstat(directory);
      if (!dir.isDirectory() || dir.uid !== 0 || (dir.mode & 0o022) !== 0) throw new ScanFailure('ERROR');
      const initial = await rootFile(snapshotPath, 4096);
      const s = JSON.parse(initial.toString('utf8')) as Record<string, unknown>;
      const { instanceId, generation, pid, dailyVersion } = s;
      if (s.schemaVersion !== 1 || s.profile !== 'LITE_DAILY_BYTECODE' || s.engineVersion !== '1.4.7'
        || s.socketPath !== clamavSocket || typeof instanceId !== 'string' || !/^[a-f0-9]{32}$/u.test(instanceId)
        || typeof generation !== 'string' || !/^[a-f0-9]{64}$/u.test(generation)
        || typeof pid !== 'number' || !Number.isSafeInteger(pid) || pid < 2
        || typeof dailyVersion !== 'number' || !Number.isSafeInteger(dailyVersion) || dailyVersion <= 0) throw new ScanFailure('ERROR');
      const now = Date.now();
      requireAge(s.observedAt, now, 12_000);
      requireAge(s.dailyBuiltAt, now, 72 * 60 * minute);
      requireAge(s.officialCheckedAt, now, 24 * 60 * minute);
      const bootId = (await readFile('/proc/sys/kernel/random/boot_id', 'utf8')).trim();
      const stat = await readFile(`/proc/${pid}/stat`, 'utf8');
      const fields = stat.slice(stat.lastIndexOf(')') + 2).split(' ');
      if (s.bootId !== bootId || fields[0] === 'Z' || fields[19] !== s.processStartTicks) throw new ScanFailure('ERROR');
      const matchesSocket = async () => {
        const socket = await lstat(clamavSocket, { bigint: true });
        return socket.isSocket() && (socket.mode & 0o007n) === 0n
          && socket.ino.toString() === s.socketInode && socket.dev.toString() === s.socketDevice;
      };
      const [manifest, config] = await Promise.all([rootFile(manifestPath, 1024), rootFile(configPath, 4096)]);
      const actual = manifest.toString('ascii').trimEnd().split('\n');
      if (actual.length !== 2 || !/^[a-f0-9]{64}  daily\.c[vl]d$/u.test(actual[0])
        || !/^[a-f0-9]{64}  bytecode\.c[vl]d$/u.test(actual[1])
        || createHash('sha256').update(config).digest('hex') !== s.configSha256
        || createHash('sha256').update(manifest).digest('hex') !== generation
        || !(await matchesSocket()) || await command('PING', budget) !== 'PONG'
        || !(await command('VERSION', budget)).startsWith(`ClamAV 1.4.7/${dailyVersion}/`)) throw new ScanFailure('ERROR');
      const final = JSON.parse((await rootFile(snapshotPath, 4096)).toString('utf8')) as Record<string, unknown>;
      requireAge(final.observedAt, Date.now(), 12_000);
      if (Object.keys(s).length !== Object.keys(final).length || Object.entries(s).some(([key, value]) =>
        key !== 'observedAt' && value !== final[key]) || !(await matchesSocket())) throw new ScanFailure('ERROR');
      budget.throwIfAborted();
      return { ready: true, mode: 'LITE_REAL', environment, engineVersion: '1.4.7',
        signatureProfile: 'LITE_DAILY_BYTECODE', manifestSha256: generation, generation, instanceId };
    })(), budget);
  };
}
