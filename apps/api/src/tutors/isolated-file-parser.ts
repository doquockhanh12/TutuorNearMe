import { spawn, execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execute = promisify(execFile);

// Wait for the resource monitor before starting the actual executable. The launcher and
// descendants inherit the Windows Job Object or the Unix process group used for cleanup.
const launcher = `
const { spawn } = require('node:child_process');
process.stdin.once('readable', () => {
  if (!process.stdin.read(1)) { process.exitCode = 1; return; }
  const child = spawn(process.argv[1], JSON.parse(process.argv[2]), { windowsHide: true, shell: false, stdio: ['pipe','pipe','pipe'] });
  let failed = false;
  process.stdin.pipe(child.stdin);
  child.stdin.on('error', () => {});
  child.stdout.pipe(process.stdout); child.stderr.pipe(process.stderr);
  child.once('error', error => { failed = true; process.exitCode = error.code === 'ENOENT' ? 127 : 1; process.stdin.destroy(); });
  child.once('close', code => { if (!failed) process.exitCode = code === null ? 1 : code; process.stdin.destroy(); });
});`;

export class FileProcessError extends Error {
  constructor(readonly code: string, readonly killed = false) { super('Isolated file processing failed'); }
}

export interface FileProcessLimits {
  timeoutMs: number;
  maxRssBytes: number;
  cpuSeconds: number;
  maxOutputBytes: number;
}

// The monitor is a separate process so synchronous parser/decompressor work cannot stop it.
// Windows Job Objects additionally enforce committed-memory and CPU limits in the kernel.
const windowsMonitor = `
param([int]$TargetId, [long]$MemoryLimit, [int]$CpuSeconds)
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class ParserJob {
  [StructLayout(LayoutKind.Sequential)] public struct Basic {
    public long ProcessTime, JobTime; public uint Flags;
    public UIntPtr MinimumWorkingSet, MaximumWorkingSet; public uint ActiveProcesses;
    public UIntPtr Affinity; public uint Priority, Scheduling;
  }
  [StructLayout(LayoutKind.Sequential)] public struct Io {
    public ulong ReadOps, WriteOps, OtherOps, ReadBytes, WriteBytes, OtherBytes;
  }
  [StructLayout(LayoutKind.Sequential)] public struct Extended {
    public Basic BasicLimit; public Io IoLimit;
    public UIntPtr ProcessMemory, JobMemory, PeakProcessMemory, PeakJobMemory;
  }
  [DllImport("kernel32.dll", CharSet=CharSet.Unicode)] public static extern IntPtr CreateJobObject(IntPtr attributes, string name);
  [DllImport("kernel32.dll")] public static extern bool SetInformationJobObject(IntPtr job, int kind, ref Extended info, uint size);
  [DllImport("kernel32.dll")] public static extern bool AssignProcessToJobObject(IntPtr job, IntPtr process);
  [DllImport("kernel32.dll")] public static extern bool CloseHandle(IntPtr handle);
  public static IntPtr Attach(System.Diagnostics.Process process, long memory, int cpu) {
    IntPtr job = CreateJobObject(IntPtr.Zero, null);
    if (job == IntPtr.Zero) throw new Exception();
    Extended info = new Extended();
    info.BasicLimit.Flags = 0x00000002 | 0x00000004 | 0x00000100 | 0x00000200 | 0x00002000;
    info.BasicLimit.ProcessTime = TimeSpan.FromSeconds(cpu).Ticks;
    info.BasicLimit.JobTime = TimeSpan.FromSeconds(cpu).Ticks;
    info.ProcessMemory = new UIntPtr((ulong)memory);
    info.JobMemory = new UIntPtr((ulong)memory);
    if (!SetInformationJobObject(job, 9, ref info, (uint)Marshal.SizeOf(info)) || !AssignProcessToJobObject(job, process.Handle)) {
      CloseHandle(job); throw new Exception();
    }
    return job;
  }
}
'@
$job = [IntPtr]::Zero
try {
  $target = [System.Diagnostics.Process]::GetProcessById($TargetId)
  $job = [ParserJob]::Attach($target, $MemoryLimit, $CpuSeconds)
  [Console]::Out.WriteLine('READY')
  while (-not $target.HasExited) {
    $target.Refresh()
    if ($target.WorkingSet64 -gt $MemoryLimit -or $target.TotalProcessorTime.TotalSeconds -gt $CpuSeconds) {
      $target.Kill(); break
    }
    Start-Sleep -Milliseconds 50
  }
} catch { exit 1 } finally { if ($job -ne [IntPtr]::Zero) { [void][ParserJob]::CloseHandle($job) } }
`;

function cpuTimeSeconds(value: string) {
  const match = /^(?:(\d+)-)?(?:(\d+):)?(\d+):(\d+(?:\.\d+)?)$/.exec(value);
  if (!match) throw new Error('File resource monitor unavailable');
  return Number(match[1] ?? 0) * 86400 + Number(match[2] ?? 0) * 3600 + Number(match[3]) * 60 + Number(match[4]);
}

/** Trusted executable/arguments only. Never include user-controlled paths outside private temp storage. */
export async function runIsolatedFileProcess(command: string, args: string[], limits: FileProcessLimits, input?: Buffer) {
  if (![limits.timeoutMs, limits.maxRssBytes, limits.cpuSeconds, limits.maxOutputBytes]
    .every(value => Number.isSafeInteger(value) && value > 0)) throw new Error('Invalid file process resource limits');
  // Decoders never need database credentials, provider keys, Node loaders or the API environment.
  const environment = Object.fromEntries(['PATH', 'SystemRoot', 'WINDIR', 'TEMP', 'TMP', 'TMPDIR', 'LANG', 'LC_ALL']
    .flatMap(key => process.env[key] === undefined ? [] : [[key, process.env[key]!]]));
  const child = spawn(process.execPath, ['-e', launcher, command, JSON.stringify(args)],
    { windowsHide: true, detached: process.platform !== 'win32', stdio: ['pipe', 'pipe', 'pipe'], shell: false, env: environment });
  let monitor: ReturnType<typeof spawn> | undefined;
  let polling: ReturnType<typeof setTimeout> | undefined;
  let complete = false;
  let monitorStopped = false;
  let stdout = '';
  let stderr = '';
  let outputBytes = 0;
  let failure: Error | undefined;

  const kill = () => {
    if (process.platform !== 'win32' && child.pid) {
      try { process.kill(-child.pid, 'SIGKILL'); } catch { child.kill('SIGKILL'); }
    } else child.kill('SIGKILL');
  };
  const fail = () => {
    failure ??= new FileProcessError('FILE_PROCESS_LIMIT', true);
    kill();
  };
  // Startup has its own bound. No untrusted file is passed to a decoder until the monitor is ready.
  let deadline = setTimeout(fail, 5000);
  const append = (name: 'stdout' | 'stderr', bytes: Buffer) => {
    outputBytes += bytes.length;
    if (outputBytes > limits.maxOutputBytes) { fail(); return; }
    if (name === 'stdout') stdout += bytes.toString('utf8');
    else stderr += bytes.toString('utf8');
  };
  child.stdout.on('data', bytes => append('stdout', bytes));
  child.stderr.on('data', bytes => append('stderr', bytes));
  child.stdin.on('error', () => { if (!complete) fail(); });
  const exited = new Promise<number | null>((resolve, reject) => {
    child.once('error', reject);
    child.once('close', code => { complete = true; resolve(code); });
  });
  // Attach a rejection handler before asynchronous monitor startup to avoid unhandled spawn failures.
  void exited.catch(() => undefined);
  try {
    if (!child.pid) throw new Error('Isolated file processing unavailable');
    if (process.platform === 'win32') {
      const powershell = `${process.env.SystemRoot || 'C:\\Windows'}\\System32\\WindowsPowerShell\\v1.0\\powershell.exe`;
      const script = `& { ${windowsMonitor} } ${child.pid} ${limits.maxRssBytes} ${Math.ceil(limits.cpuSeconds)}`;
      monitor = spawn(powershell, ['-NoLogo', '-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')],
        { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'], shell: false, env: environment });
      await new Promise<void>((resolve, reject) => {
        let status = '';
        monitor!.stdout!.on('data', bytes => {
          status += bytes.toString('utf8');
          if (status.trim() === 'READY') resolve();
          else if (status.length > 1024) reject(new Error('File resource monitor unavailable'));
        });
        monitor!.once('error', reject);
        monitor!.once('close', () => {
          // The kernel monitor can observe process exit before Node has drained its stdout pipes.
          if (!complete && child.exitCode === null && child.signalCode === null && !monitorStopped) {
            fail(); reject(new Error('File resource monitor unavailable'));
          }
        });
        child.once('close', () => reject(new Error('Isolated file processing failed')));
      });
    } else {
      const sample = async () => {
        if (complete) return;
        try {
          const result = await execute('ps', ['-axo', 'pid=,ppid=,rss=,time='],
            { timeout: 1000, maxBuffer: 1_048_576, windowsHide: true });
          if (complete) return;
          const processes = result.stdout.trim().split('\n').map(line => {
            const values = line.trim().split(/\s+/);
            if (values.length !== 4 || values.slice(0, 3).some(value => !/^\d+$/.test(value))) throw new Error('File resource monitor unavailable');
            return { pid: Number(values[0]), parent: Number(values[1]), rss: Number(values[2]) * 1024, cpu: cpuTimeSeconds(values[3]!) };
          });
          const descendants = new Set([child.pid]);
          let size = 0;
          while (size !== descendants.size) {
            size = descendants.size;
            for (const entry of processes) if (descendants.has(entry.parent)) descendants.add(entry.pid);
          }
          const usage = processes.filter(entry => descendants.has(entry.pid));
          if (usage.reduce((total, entry) => total + entry.rss, 0) > limits.maxRssBytes
            || usage.reduce((total, entry) => total + entry.cpu, 0) > limits.cpuSeconds) { fail(); return; }
          polling = setTimeout(() => { void sample(); }, 50);
        } catch { if (!complete) fail(); }
      };
      await sample();
    }
    if (failure || complete) throw new Error('Isolated file processing failed');
    clearTimeout(deadline);
    deadline = setTimeout(fail, limits.timeoutMs);
    child.stdin.write(Buffer.from([1]));
    child.stdin.end(input);
    const code = await exited;
    if (failure) throw failure;
    if (code !== 0) throw new FileProcessError(code === 127 ? 'ENOENT' : 'FILE_PROCESS_EXIT');
    return { stdout, stderr };
  } finally {
    clearTimeout(deadline);
    clearTimeout(polling);
    monitorStopped = true;
    if (!complete) kill();
    await exited.catch(() => undefined);
    monitor?.kill('SIGKILL');
  }
}
