#!/usr/bin/env python3
import json
import os
import re
import stat
import subprocess
import sys
import tempfile
import time
from datetime import datetime, timezone
from pathlib import Path

from gate0 import SOCKET, UNIT, database_metadata, lease_owner, read, request, require, sha256


SNAPSHOT = Path("/run/tnm-clamav-attestation/snapshot.json")
BOOT_ID = Path("/proc/sys/kernel/random/boot_id")


def utc(epoch):
    return datetime.fromtimestamp(epoch, timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def root_owned_file(path):
    info = path.lstat()
    require(stat.S_ISREG(info.st_mode) and info.st_uid == 0 and not info.st_mode & 0o022,
            f"mutable runtime proof file {path.name}")


def identity():
    info = subprocess.check_output(["systemctl", "show", "--property=ActiveState,MainPID,InvocationID", UNIT],
                                   text=True, timeout=2)
    unit = dict(line.split("=", 1) for line in info.splitlines())
    pid = int(unit["MainPID"])
    instance = unit["InvocationID"]
    require(unit["ActiveState"] == "active" and pid > 1 and re.fullmatch(r"[0-9a-f]{32}", instance),
            "scanner has no active systemd invocation")
    fields = read(Path(f"/proc/{pid}/stat")).rsplit(")", 1)[1].split()
    require(fields[0] not in {"Z", "X"} and fields[19].isdecimal(), "scanner process identity is unavailable")
    sock = SOCKET.lstat()
    require(stat.S_ISSOCK(sock.st_mode) and sock.st_uid != 0 and sock.st_mode & 0o777 == 0o660,
            "scanner socket is unavailable or has unexpected permissions")
    return {"instanceId": instance, "pid": pid, "processStartTicks": fields[19],
            "socketDevice": str(sock.st_dev), "socketInode": str(sock.st_ino)}


def publish(payload):
    directory = SNAPSHOT.parent.lstat()
    require(stat.S_ISDIR(directory.st_mode) and directory.st_uid == 0 and not directory.st_mode & 0o022,
            "snapshot directory is mutable")
    fd, name = tempfile.mkstemp(prefix=".snapshot.", dir=SNAPSHOT.parent)
    try:
        with os.fdopen(fd, "w") as output:
            json.dump(payload, output, separators=(",", ":"))
            output.write("\n")
            os.fchmod(output.fileno(), 0o644)
        os.replace(name, SNAPSHOT)
    finally:
        Path(name).unlink(missing_ok=True)


def attest(base):
    manifest, config = base / "db.sha256", base / "clamd.conf"
    root_owned_file(manifest)
    root_owned_file(config)
    daily, _, checked, built = database_metadata(base)
    generation, config_digest = sha256(manifest), sha256(config)
    pinned = identity()
    boot_id = read(BOOT_ID)
    evidence = {"schemaVersion": 1, "profile": "LITE_DAILY_BYTECODE", "generation": generation,
                "configSha256": config_digest, "engineVersion": "1.4.7", "dailyVersion": daily,
                "dailyBuiltAt": utc(built), "officialCheckedAt": utc(checked), "socketPath": str(SOCKET),
                "bootId": boot_id, **pinned}
    sample = time.monotonic()
    try:
        while True:
            now = time.time()
            require(not (base / "update.blocked").exists() and 0 <= now - checked < 24 * 3600
                    and 0 <= now - built < 72 * 3600 and int(read(base / "checked.epoch")) == checked,
                    "signatures are stale or changing")
            root_owned_file(manifest)
            root_owned_file(config)
            require(sha256(manifest) == generation and sha256(config) == config_digest,
                    "runtime manifest or scanner config changed")
            require(identity() == pinned, "scanner invocation or socket identity changed")
            require(request(b"VERSION", timeout=1.5).startswith(f"ClamAV 1.4.7/{daily}/"),
                    "loaded scanner version differs from attested database")
            require(identity() == pinned, "scanner restarted during heartbeat")
            publish({**evidence, "observedAt": utc(now)})
            sample += 5
            time.sleep(max(0, sample - time.monotonic()))
    finally:
        SNAPSHOT.unlink(missing_ok=True)


def check(base):
    root_owned_file(SNAPSHOT)
    snapshot = json.loads(SNAPSHOT.read_text())
    observed = datetime.fromisoformat(snapshot["observedAt"]).timestamp()
    matched = identity()
    require(0 <= time.time() - observed < 12 and snapshot["bootId"] == read(BOOT_ID)
            and snapshot["generation"] == sha256(base / "db.sha256")
            and all(snapshot.get(key) == value for key, value in matched.items()), "stale scanner snapshot")
    print(json.dumps({"attestation": "PASS", **snapshot}), flush=True)


def check_lease(path, pid):
    require(lease_owner(path) == int(pid), "Backend process does not hold the exclusive scanner client lease")


if __name__ == "__main__":
    try:
        action, location, *extra = sys.argv[1:]
        base = Path(location)
        if action == "publish":
            attest(base)
        elif action == "health":
            check(base)
        elif action == "lease" and len(extra) == 1:
            check_lease(base, extra[0])
        else:
            raise ValueError("expected publish, health or lease")
    except (OSError, ValueError, KeyError, IndexError, subprocess.SubprocessError) as error:
        print(json.dumps({"attestation": "BLOCKED_OR_FAIL", "reason": str(error)}), file=sys.stderr, flush=True)
        sys.exit(1)
