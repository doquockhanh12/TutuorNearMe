# TutorNearMe Gate 0 – ClamAV Lite

Current acceptance uses a production-equivalent Linux Staging runtime with Backend, clamd and Supabase Staging. The laptop commands and results below document the earlier fixture setup.

Learning file uploads accepted by the existing lesson route are private attachments. The scan gate verifies size, SHA-256, version and access, then inspects the stored bytes without using the fixture corpus as a format policy. Deliver the original as an attachment. Never execute or compile uploaded content. `CLEAN` records no detection under the currently loaded signatures and does not certify file safety.

This runbook implements `LITE_DAILY_BYTECODE` for the Security Module V1 attachment §5–6 and Security Spec §8B. Run in the designated Linux x86_64 WSL2 distro. Shell commands below assume Bash and an operator with `sudo` in that distro. The scanner and updater run as separate systemd dynamic users. The scanner has no IP network, uses a Unix socket with mode `0660`, and has a private 512 MiB tmpfs. The updater runs once while the scanner is stopped.

## Verify and extract the pinned release

```bash
gate0=/mnt/d/IE106_tutor_near_me/tools/clamav/gate0.sh
bash "$gate0" preflight
package_dir=$(mktemp -d /var/tmp/tnm-clamav-pkg.XXXXXXXX)
release=https://github.com/Cisco-Talos/clamav/releases/download/clamav-1.4.7
asset=clamav-1.4.7.linux.x86_64.deb
curl --fail --show-error --location --proto '=https' --proto-redir '=https' \
  "$release/$asset" --output "$package_dir/$asset"
curl --fail --show-error --location --proto '=https' --proto-redir '=https' \
  "$release/$asset.sig" --output "$package_dir/$asset.sig"
curl --fail --show-error --location --proto '=https' --proto-redir '=https' \
  https://raw.githubusercontent.com/Cisco-Talos/clamav-documentation/main/src/manual/cisco-talos.gpg \
  --output "$package_dir/cisco-talos.gpg"
sudo bash "$gate0" install "$package_dir/$asset" "$package_dir/$asset.sig" "$package_dir/cisco-talos.gpg"
```

If the three source files already exist locally, pass those paths directly to `install`. The installer checks the [publisher's asset digests](https://github.com/Cisco-Talos/clamav/releases/expanded_assets/clamav-1.4.7), checks the [official Talos public key](https://docs.clamav.net/manual/Installing.html#verifying-clamavnet-downloads-with-gpg), and verifies the detached package signature. It requires at least 5 GiB free on the Linux disk and extracts into `/var/lib/tnm-clamav-gate0/engine` without registering an OS package. It saves the package verification inputs under that fixture directory. Systemd units are transient.

## Check signatures and run smoke tests

```bash
sudo bash "$gate0" update
sudo bash "$gate0" start
sudo bash "$gate0" smoke
```

The FreshClam configuration uses the official mirror, excludes `main`, and allows signed incremental updates to the daily and bytecode archives. It runs as a one-shot service on this laptop. Run `stop`, `update`, then `start` for another check, at the two-hour check interval while the fixture is in use. Leave the scanner stopped if the official check or verification fails. A current package and reachable CDN are required. Honor any CDN cooldown reported by FreshClam.

`update` checks that there is exactly one archive per database, validates both with the pinned `sigtool`, and records their SHA-256 manifest and successful official check time. The scanner requires an intact manifest, an official check within 24 hours, and a daily database built within 72 hours. The transient unit lifetime is limited by the nearer freshness deadline. Retain the fixture's `package.sha256`, `db.sha256`, `checked.epoch`, `daily.signature`, `bytecode.signature`, and the corresponding `freshclam.log`. The FreshClam log includes systemd's updater cgroup completion statistics when available. `smoke` verifies `PING`, engine and daily versions, containment, one clean buffer and the standard benign EICAR test string. Both buffers are streamed over the Unix socket. Capture the JSON from `start` for time to first successful probe, the invocation ID, and loaded signature count. It reads startup messages from the private runtime log before systemd removes that log on stop.

The scanner uses a dedicated tmpfs at `/run/tnm-clamav-gate0-tmp`. WSL can place its resolver behind a symlink from `/etc/resolv.conf` to `/mnt/wsl/resolv.conf`. In that configuration only the resolver file is visible to the updater under `/mnt`. The updater connects to the official mirror at the application level. An enforceable network destination policy is still needed for a release environment.

## Run the isolated Backend

If ClamAV was installed before the attestation publisher was added, run `stop` and `sync-tools` once. Supply an existing non-root Backend user and a group limited to this fixture. The root launcher takes the exclusive lease, rotates the scanner before starting the Backend, and drops privileges before executing Node. The process depends on holding its lease for its entire lifetime, so pass Node directly or use `exec node` in the wrapper.

```bash
sudo bash "$gate0" stop
sudo bash "$gate0" sync-tools
sudo bash "$gate0" backend-run "$TNM_FIXTURE_USER" "$TNM_FIXTURE_GROUP" \
  "$TNM_NODE_PATH" "$TNM_FIXTURE_BACKEND_ENTRY"
```

The launcher keeps the root-owned `/run/tnm-clamav-client/backend.lock` inode stable during a boot. The API must run unprivileged, bind to `127.0.0.1`, use isolated fixture dependencies and pass its own readiness check. During operation, `health` checks the root-owned `/run/tnm-clamav-attestation/snapshot.json`. A separate systemd unit publishes it atomically every five seconds for the active scanner invocation. It binds the snapshot to the scanner process and socket, manifest and configuration hashes, and signature freshness. When the scanner exits or the publisher fails, the API must fail closed. Use `recover` to rotate an unhealthy scanner with current signatures, or `refresh` to stop scanning, check official signatures, and restart only after verification. A running benchmark holds its operation lease until completion or interruption.

Use the Linux x64 Node.js `24.23.0` binary in a dedicated WSL fixture directory. The published SHA-256 for `node-v24.23.0-linux-x64.tar.xz` is `2fc22187ff0f84142061112bb34fa8e1f5161172f0735b8aa98ba45917fa2369`. Copy the API source, lockfile and needed migrations into the Linux filesystem. Run `npm ci` and `prisma generate --config prisma7.config.ts` there. Keep Windows `node_modules` and provider configuration files outside the fixture checkout. [Official Node.js archive](https://nodejs.org/en/download/archive/v24.23.0)

## GitHub Actions references

For an approved learning attachment workflow, set `SECURITY_LEARNING_SCAN_CACHE_TTL_SECONDS` only after the release TTL has been approved. The Backend requires a positive whole number of seconds. If the setting is absent or invalid, authorized downloads use a fresh scan. The isolated fixture keeps a 24-hour default for its regression cases.

The `Security Module ClamAV references` workflow runs T1–T3 Backend checks with an exact Node version and `npm ci`. A push to `codex/security-v1-ci` selects both official scanner inventories on distinct Ubuntu runner jobs. For manual dispatch, select `both` for the same coverage. The Lite job also runs a standalone custom-signature check and a T4 HTTP fixture using the real Nest route and attested scanner with isolated database and storage doubles. The summary reports those checks independently from private Staging, release enforcement, and the laptop benchmark.

Manual dispatch requires the workflow on the default branch and repository write access or a token with Actions write permission for API dispatch. Repository and organization policy must allow Actions, the pinned actions, and GitHub-hosted runners. The owner must verify included Linux minutes or an approved budget. A run with both profiles can use up to 67 Linux runner minutes based on the three job timeouts. [GitHub manual dispatch requirements](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/manually-run-a-workflow) · [GitHub-hosted runner reference](https://docs.github.com/en/actions/reference/runners/github-hosted-runners)

## Historical laptop benchmark

Run with an authorized Backend fixture health URL on WSL loopback. Confirm Windows has at least 1 GiB of available physical memory before starting the timed run. A real Backend health endpoint supplies the responsiveness evidence.

```bash
set -o pipefail
sudo bash "$gate0" benchmark "http://127.0.0.1:$TNM_GATE0_BACKEND_PORT/api/health" 2>&1 | tee "$package_dir/benchmark.jsonl"
sudo bash "$gate0" stop
```

The benchmark runs 100 rounds over at least 30 minutes. Each round streams synthetic PDFs and DOCX documents at 0.1, 1, 3 and 6 MiB, with 50 instances of each format at every size. It records scanner latency, Backend HTTP latency, Windows physical memory, cgroup memory peak, swap, OOM, CPU and process counters. It checks scan P95 ≤ 5 seconds at each size, cgroup peak ≤ 1536 MiB, no cgroup OOM or swap, and Windows available memory ≥ 1 GiB. The HTTP probe checks the Nest health body and requires the actual lease PID to own the loopback listener. The synthetic corpus covers these two document types, and scans are sent directly to ClamAV while the API is running. An absent Backend health URL or unavailable Windows telemetry is `SKIP` and yields a nonzero benchmark exit status. Use `stop` after a passed, failed or interrupted run. To investigate a launch or probe failure, inspect `sudo journalctl -u tnm-clamav-gate0.service -u tnm-clamav-attestation.service -u tnm-clamav-gate0-update.service --no-pager -n 80`.

## Optional operator supervision

Run the supervisor in a separate WSL terminal after confirming the designated non-root Backend PID owns the scanner lease. The operator must leave this process running. Keep it off during the controlled E2E and 30-minute benchmark.

```bash
sudo bash /mnt/d/IE106_tutor_near_me/tools/clamav/supervise.sh "$TNM_FIXTURE_BACKEND_PID"
```

The supervisor checks scanner health every five seconds. It waits at least ten seconds after observing unhealthy status or after a previous attempt completes and allows at most three recovery attempts per rolling five minutes. The boot-local root-owned history persists across supervisor restarts. Once two hours have elapsed since the last verified update, the supervisor uses the same Gate 0 operation lock to stop the scanner, check signatures, and restart after verification. Gate 0's recovery path preserves the existing private socket group. On update failure, an update blocker, or CDN cooldown, the supervisor stops and the signature checks remain fail closed. Review the updater evidence and respect any CDN cooldown before resuming. The supervisor rechecks the original Backend lease and process start time before each operation and exits when that lease ends. A Gate 0 operation already in progress can finish after the Backend exits.

`bash tools/clamav/supervise.sh --self-test` checks the timing and recovery budget without accessing systemd, the scanner, or the network.
