#!/usr/bin/env python3
import importlib.util
import json
import os
import re
import subprocess
import sys
import time
from pathlib import Path


BASE = Path("/var/lib/tnm-clamav-gate0")
UNIT = "tnm-clamav-ci.service"
MIB = 1024 * 1024
PROFILES = {"LITE_REAL": ({"daily.cvd", "bytecode.cvd"}, 1536),
            "FULL": ({"daily.cvd", "bytecode.cvd", "main.cvd"}, 4096)}


def require(condition, reason):
    if not condition:
        raise ValueError(reason)


def unit_property(name):
    return subprocess.check_output(["systemctl", "show", "--property", name, "--value", UNIT],
                                   text=True, timeout=10).strip()


def load_fixture_helpers():
    spec = importlib.util.spec_from_file_location("scanner_fixtures", BASE / "gate0.py")
    fixtures = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(fixtures)
    return fixtures


def verify_inventory(profile, fixtures):
    archives, _ = PROFILES[profile]
    scanned = BASE / "db"
    require({path.name for path in scanned.iterdir()} == archives, "scanner signature inventory does not match its profile")
    manifest = {}
    for line in (BASE / "ci-db.sha256").read_text().splitlines():
        digest, name = line.split("  ", 1)
        require(name not in manifest, "duplicate signature in the local manifest")
        manifest[name] = digest
    require(manifest.keys() == archives, "signature manifest inventory mismatch")
    for name in archives:
        path = scanned / name
        require(not path.is_symlink() and path.stat().st_uid == 0 and path.stat().st_mode & 0o022 == 0,
                "scanner signature is not root-owned and read-only to the service")
        require(fixtures.sha256(path) == manifest[name], "scanner signature SHA-256 mismatch")
    with (scanned / "daily.cvd").open("rb") as daily:
        header = daily.read(512).strip().split(b":")
    require(len(header) == 9 and header[0] == b"ClamAV-VDB", "daily CVD header invalid")
    checked = int((BASE / "ci-checked.epoch").read_text())
    now = int(time.time())
    require(0 <= now - int(header[8]) < 72 * 3600, "official daily CVD is stale or future-dated")
    require(0 <= now - checked < 24 * 3600, "successful official update check is stale or future-dated")
    return int(header[2]), checked, manifest


def wait_ready(fixtures):
    deadline = time.monotonic() + 90
    while time.monotonic() < deadline:
        require(unit_property("ActiveState") == "active", "scanner service stopped before it was ready")
        if fixtures.SOCKET.is_socket():
            try:
                require(fixtures.request(b"PING") == "PONG", "scanner PING failed")
                return
            except (ConnectionRefusedError, FileNotFoundError):
                pass
        time.sleep(0.5)
    raise ValueError("scanner did not become ready within 90 seconds")


def verify_runtime(fixtures, memory_mib):
    pid = int(unit_property("MainPID"))
    require(pid > 1, "scanner service PID unavailable")
    process = Path(f"/proc/{pid}")
    status = dict(line.split(":", 1) for line in (process / "status").read_text().splitlines())
    require(all(int(uid) != 0 for uid in status["Uid"].split()) and status["NoNewPrivs"].strip() == "1"
            and int(status["CapEff"], 16) == 0, "scanner service privilege restrictions are missing")
    require((process / "exe").readlink() == BASE / "engine/usr/local/sbin/clamd", "unexpected scanner executable")
    command = (process / "cmdline").read_bytes().rstrip(b"\0").decode().split("\0")
    require(command == [str(BASE / "engine/usr/local/sbin/clamd"), f"--config-file={BASE / 'clamd.conf'}"],
            "daemon is not using the verified scanner configuration")
    config = dict(line.split(None, 1) for line in (BASE / "clamd.conf").read_text().splitlines())
    require(config["DatabaseDirectory"] == str(BASE / "db") and config["OfficialDatabaseOnly"] == "yes"
            and config["Bytecode"] == "yes" and config["BytecodeSecurity"] == "TrustSigned" and config["BytecodeUnsigned"] == "no",
            "scanner configuration does not enforce the signed inventory")
    require((process / "ns/net").readlink() != Path("/proc/self/ns/net").readlink(), "scanner network namespace is shared")
    require(fixtures.SOCKET.stat().st_mode & 0o777 == 0o660, "unexpected scanner socket permissions")
    ip_tables = ((process / "net" / table) for table in ("tcp", "tcp6", "udp", "udp6"))
    require(all(len(path.read_text().splitlines()) == 1 for path in ip_tables if path.exists()), "scanner has an IP socket")
    mount_line = next((line for line in (process / "mountinfo").read_text().splitlines()
                       if line.split()[4] == str(fixtures.SCAN_TEMP)), "")
    mount, filesystem = mount_line.split(" - ") if " - " in mount_line else ("", "")
    tmp = os.statvfs(process / "root" / fixtures.SCAN_TEMP.relative_to("/"))
    require(filesystem.startswith("tmpfs ") and tmp.f_frsize * tmp.f_blocks == 512 * MIB
            and {"nodev", "nosuid", "noexec"} <= set(mount.split()[5].split(",")), "incorrect scanner temporary mount")
    group_name = unit_property("ControlGroup")
    require(group_name == f"/system.slice/{UNIT}", "unexpected scanner service cgroup")
    group = Path("/sys/fs/cgroup") / group_name.lstrip("/")
    quota, period = (group / "cpu.max").read_text().split()
    require(quota == period and quota.isdecimal() and int((group / "pids.max").read_text()) == 64,
            "scanner CPU or process limits are missing")
    require(int((group / "memory.max").read_text()) == memory_mib * MIB and int((group / "memory.swap.max").read_text()) == 0,
            "scanner memory or swap limits are missing")
    if memory_mib == PROFILES["LITE_REAL"][1]:
        require(int((group / "memory.high").read_text()) == 1024 * MIB
                and (group / "cpu.weight").read_text().strip() == "50", "Lite scanner resource policy is missing")
    invocation = unit_property("InvocationID")
    require(re.fullmatch(r"[0-9a-f]{32}", invocation), "scanner invocation ID unavailable")
    return group, invocation


def main():
    profile = sys.argv[1]
    _, memory_mib = PROFILES[profile]
    fixtures = load_fixture_helpers()
    daily_version, checked, manifest = verify_inventory(profile, fixtures)
    wait_ready(fixtures)
    group, invocation = verify_runtime(fixtures, memory_mib)
    version = fixtures.request(b"VERSION")
    require(version.startswith(f"ClamAV 1.4.7/{daily_version}/"), "scanner engine or loaded daily database does not match the manifest")
    fixtures.smoke()
    peak = int((group / "memory.peak").read_text())
    events = dict(line.split() for line in (group / "memory.events").read_text().splitlines())
    require(0 < peak <= memory_mib * MIB and events["oom"] == events["oom_kill"] == "0", "scanner exceeded resource limits")
    log = fixtures.SOCKET.with_name("startup.log")
    require(log.is_file() and not log.is_symlink() and log.stat().st_size <= 512 * 1024,
            "scanner startup evidence is missing")
    loaded = re.search(r"\bLoaded ([1-9]\d*) signatures\.", log.read_text())
    require(loaded is not None, "loaded signature count is missing")
    print(json.dumps({"profile": profile, "real_scanner_smoke": "PASS", "t4_api_integration": "SKIP",
                      "version": version, "invocation_id": invocation, "scanner_cgroup_memory_peak_bytes": peak,
                      "official_update_check_epoch": checked,
                      "loaded_signature_count": int(loaded[1]),
                      "official_database_sha256": manifest}), flush=True)


if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError, KeyError, subprocess.SubprocessError) as error:
        print(json.dumps({"real_scanner_smoke": "FAIL_OR_BLOCKED", "reason": str(error)}), file=sys.stderr)
        sys.exit(1)
