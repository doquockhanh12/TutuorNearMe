import { spawn, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

if (process.platform !== 'win32') {
  console.log('[nginx] Windows development only; skipped.');
  process.exit(0);
}

const root = process.env.IE106_NGINX_HOME || 'C:/tools/nginx';
const exe = path.join(root, 'nginx.exe');
const config = path.join(root, 'conf', 'nginx.conf');
const args = ['-p', path.resolve(root) + path.sep, '-c', 'conf/nginx.conf'];
const ps = String.raw`$connections=@(Get-NetTCPConnection -LocalPort 18080 -State Listen -ErrorAction SilentlyContinue);
if($connections.Count -eq 0){ exit 3 }
foreach($c in $connections){
  $p=Get-Process -Id $c.OwningProcess -ErrorAction SilentlyContinue;
  if(-not $p -or $p.ProcessName -ne 'nginx'){ exit 2 }
}
if(-not ($connections | Where-Object { $_.LocalAddress -eq '127.0.0.1' -or $_.LocalAddress -eq '0.0.0.0' })){ exit 2 }
exit 0`;
function running() {
  const r = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], {
    encoding: 'utf8', windowsHide: true, timeout: 10000
  });
  if (r.status === 0) return true;
  if (r.status === 3) return false;
  throw new Error('Port 18080 is occupied by an unexpected process or cannot be inspected: ' + (r.stderr || r.status));
}

try {
  if (running()) {
    console.log('[nginx] Already running on 127.0.0.1:18080; reuse existing process.');
  } else {
    if (!existsSync(exe) || !existsSync(config)) throw new Error('Nginx binary/config not found under ' + root);
    const test = spawnSync(exe, [...args, '-t'], {
      cwd: root, windowsHide: true, encoding: 'utf8', timeout: 20000
    });
    if (test.status !== 0) throw new Error('nginx -t failed: ' + (test.stderr || test.stdout || test.error));
    if (running()) throw new Error('Port 18080 became occupied before Nginx start; retry manually.');
    const child = spawn(exe, args, { cwd: root, detached: true, stdio: 'ignore', windowsHide: true });
    await new Promise((resolve, reject) => { child.once('spawn', resolve); child.once('error', reject); });
    child.unref();
    let ready = false;
    for (let i = 0; i < 8; i++) {
      await delay(350);
      if (running()) { ready = true; break; }
    }
    if (!ready) throw new Error('Nginx did not listen on 127.0.0.1:18080 after startup.');
    console.log('[nginx] Started; the process stays independent of NestJS.');
  }
} catch (error) {
  console.error('[nginx] ' + error.message);
  process.exitCode = 1;
}
