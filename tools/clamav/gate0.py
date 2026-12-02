#!/usr/bin/env python3
import hashlib
import http.client
import io
import json
import math
import os
import platform
import re
import socket
import stat
import struct
import subprocess
import sys
import time
import zipfile
from pathlib import Path
from urllib.parse import urlsplit


UNIT = "tnm-clamav-gate0.service"
SOCKET = Path("/run/tnm-clamav-gate0/clamd.sock")
SCAN_TEMP = Path("/run/tnm-clamav-gate0-tmp")
MIB = 1024 * 1024
MEMORY_CAP = 1536 * MIB
EICAR = rb"X5O!P%@AP[4\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*"


def require(condition, reason):
    if not condition:
        raise ValueError(reason)


def read(path):
    return path.read_text().strip()


def sha256(path):
    with path.open("rb") as file:
        return hashlib.file_digest(file, "sha256").hexdigest()


def database_metadata(base):
    files = base / "db"
    names = {path.name for path in files.iterdir()}
    daily = names & {"daily.cvd", "daily.cld"}
    bytecode = names & {"bytecode.cvd", "bytecode.cld"}
    require(len(daily) == len(bytecode) == 1 and names == daily | bytecode, "unexpected scanner database files")
    daily_name, bytecode_name = next(iter(daily)), next(iter(bytecode))
    actual = []
    for name in (daily_name, bytecode_name):
        path = files / name
        require(path.is_file() and not path.is_symlink(), f"unsafe file {name}")
        actual.append(f"{sha256(path)}  {name}")
    require(read(base / "db.sha256").splitlines() == actual, "database manifest mismatch")
    with (files / daily_name).open("rb") as archive:
        header = archive.read(512).strip().split(b":")
    require(len(header) == 9 and header[0] == b"ClamAV-VDB", "invalid daily CVD header")
    version, build = int(header[2]), int(header[8])
    now = int(time.time())
    checked = int(read(base / "checked.epoch"))
    require(0 <= now - checked < 24 * 3600, "last official database check exceeds 24 hours or is in the future")
    require(0 <= now - build < 72 * 3600, "daily CVD build exceeds 72 hours or is in the future")
    return version, min(checked + 24 * 3600, build + 72 * 3600) - now, checked, build


def request(command, payload=None, timeout=25):
    with socket.socket(socket.AF_UNIX, socket.SOCK_STREAM) as connection:
        connection.settimeout(timeout)
        connection.connect(str(SOCKET))
        connection.sendall(b"z" + command + b"\0")
        if payload is not None:
            for offset in range(0, len(payload), 65536):
                chunk = payload[offset:offset + 65536]
                connection.sendall(struct.pack("!I", len(chunk)) + chunk)
            connection.sendall(b"\0\0\0\0")
        reply = bytearray()
        while b"\0" not in reply and len(reply) < 4096:
            data = connection.recv(4096)
            require(data, "daemon closed without a complete reply")
            reply.extend(data)
        require(reply.endswith(b"\0") and reply.count(b"\0") == 1, "invalid daemon response framing")
        return bytes(reply[:-1]).decode("ascii")


def unit_property(name):
    return subprocess.check_output(["systemctl", "show", "--property", name, "--value", UNIT],
                                   text=True, timeout=3).strip()


def probe(base, startup=False):
    daily_version, remaining, checked, build = database_metadata(base)
    deadline = time.monotonic() + 120
    while not SOCKET.is_socket() and time.monotonic() < deadline:
        require(unit_property("ActiveState") == "active", "daemon is not active")
        time.sleep(1)
    require(SOCKET.is_socket() and not SOCKET.is_symlink(), "private Unix socket unavailable")
    require(SOCKET.stat().st_mode & 0o777 == 0o660, "unexpected Unix socket permissions")
    require(SOCKET.parent.stat().st_mode & 0o777 == 0o750, "unexpected socket directory permissions")
    pid = int(unit_property("MainPID"))
    require(pid > 1, "daemon PID unavailable")
    process = Path(f"/proc/{pid}")
    command = (process / "cmdline").read_bytes().split(b"\0")[:-1]
    require(len(command) == 2 and Path(command[0].decode()).name == "clamd"
            and command[1].decode() == f"--config-file={base / 'clamd.conf'}", "daemon startup command is not the pinned fixture")
    executable = Path(command[0].decode())
    require(executable.is_relative_to(base / "engine") and (process / "exe").readlink() == executable,
            "daemon executable is outside the verified release path")
    status = dict(line.split(":", 1) for line in read(process / "status").splitlines())
    require(all(int(uid) != 0 for uid in status["Uid"].split()), "daemon runs as root")
    require(status["NoNewPrivs"].strip() == "1" and int(status["CapEff"], 16) == 0, "daemon privilege restrictions are missing")
    require((process / "ns/net").readlink() != Path("/proc/self/ns/net").readlink(), "daemon network namespace is not private")
    require(all(len(read(process / f"net/{table}").splitlines()) == 1 for table in ("tcp", "tcp6", "udp", "udp6")), "daemon network namespace is listening on IP")
    cgroup_name = unit_property("ControlGroup")
    require(cgroup_name == f"/system.slice/{UNIT}", "unexpected systemd control group")
    cgroup = Path("/sys/fs/cgroup") / cgroup_name.removeprefix("/")
    require(read(cgroup / "memory.max") == str(MEMORY_CAP), "memory cgroup limit is not effective")
    require(read(cgroup / "memory.swap.max") == "0", "swap cgroup limit is not effective")
    require(read(cgroup / "memory.high") == str(1024 * MIB), "memory high threshold is not effective")
    require(read(cgroup / "pids.max") == "64", "process cgroup limit is not effective")
    require(read(cgroup / "cpu.weight") == "50", "CPU cgroup weight is not effective")
    quota, period = read(cgroup / "cpu.max").split()
    require(quota == period and quota.isdecimal(), "CPU cgroup limit is not effective")
    mount_line = next((line for line in read(process / "mountinfo").splitlines() if line.split()[4] == str(SCAN_TEMP)), "")
    mount, filesystem = mount_line.split(" - ") if " - " in mount_line else ("", "")
    # Query the mount in the daemon namespace, independent of mountinfo's unit and encoding.
    temporary_space = os.statvfs(process / "root" / SCAN_TEMP.relative_to("/"))
    temporary_capacity = temporary_space.f_frsize * temporary_space.f_blocks
    require(filesystem.startswith("tmpfs ") and temporary_capacity == 512 * MIB,
            f"private tmpfs size is not 512 MiB: {temporary_capacity} bytes ({mount_line})")
    require({"nodev", "nosuid", "noexec"} <= set(mount.split()[5].split(",")), "private tmpfs mount options are missing")
    require(request(b"PING") == "PONG", "daemon PING failed")
    ready_usec = time.monotonic_ns() // 1000
    version = request(b"VERSION")
    require(version.startswith(f"ClamAV 1.4.7/{daily_version}/"), "engine version or loaded daily database mismatches manifest")
    invocation = unit_property("InvocationID")
    require(re.fullmatch(r"[0-9a-f]{32}", invocation), "daemon invocation ID unavailable")
    # These ClamAV startup messages go to LogFile. RuntimeDirectory ties the
    # bounded log to this daemon and systemd removes it on stop.
    startup_log = SOCKET.with_name("startup.log")
    started_usec = int(unit_property("ExecMainStartTimestampMonotonic"))
    require(0 < started_usec <= ready_usec, "daemon startup timestamp unavailable")
    startup_messages = ""
    if startup_log.is_file() and not startup_log.is_symlink():
        file_info = startup_log.stat()
        require(file_info.st_uid == int(status["Uid"].split()[1]) and file_info.st_mode & 0o007 == 0,
                "daemon startup log owner or permissions mismatch")
        require(file_info.st_size <= 512 * 1024, "startup evidence exceeds the declared log limit")
        startup_messages = read(startup_log)
    loaded = re.search(r"\bLoaded ([1-9]\d*) signatures\.", startup_messages)
    provenance = bool(loaded and "Only loading official signatures." in startup_messages
                      and 'Security mode set to "TrustSigned".' in startup_messages)
    require("Enabled support for unsigned bytecode" not in startup_messages, "daemon loaded with unsigned bytecode enabled")
    os_release = platform.freedesktop_os_release()
    evidence = {"probe": "PASS" if provenance else "PARTIAL", "profile": "LITE_DAILY_BYTECODE", "version": version,
                      "os": os_release.get("PRETTY_NAME"), "kernel": platform.release(),
                      "pid": pid, "cgroup": cgroup_name, "cpu_max": f"{quota} {period}",
                      "memory_max": MEMORY_CAP, "memory_high": 1024 * MIB, "swap_max": 0, "tasks_max": 64,
                      "cpu_weight": 50,
                      "daemon_rss_kib": int(status["VmRSS"].split()[0]), "daemon_peak_rss_kib": int(status["VmHWM"].split()[0]),
                      "last_successful_check_epoch": checked, "daily_build_epoch": build,
                      "freshness_remaining_seconds": remaining, "mount": mount_line,
                      "invocation_id": invocation, "loaded_signature_count": int(loaded[1]) if loaded else None,
                      "config_sha256": {name: sha256(base / name) for name in ("clamd.conf", "freshclam.conf")},
                      "database_manifest": read(base / "db.sha256").splitlines()}
    if startup:
        evidence["startup_ms"] = round((ready_usec - started_usec) / 1000, 2)
    if not provenance:
        evidence["missing"] = "startup signature-load log evidence"
    print(json.dumps(evidence), flush=True)
    return cgroup, provenance


def windows_available_memory():
    # This is host telemetry collected by the operator, outside clamd's sandbox.
    candidates = (Path("/mnt/c/Windows/System32/WindowsPowerShell/v1.0/powershell.exe"),)
    for program in candidates:
        if program.is_file():
            result = subprocess.check_output([str(program), "-NoProfile", "-NonInteractive", "-Command",
                                               "(Get-CimInstance Win32_OperatingSystem).FreePhysicalMemory"],
                                              text=True, timeout=15).strip()
            return int(result) * 1024
    return None


def backend_latency(url):
    if url is None:
        return None
    parsed = urlsplit(url)
    require(parsed.scheme == "http" and parsed.hostname == "127.0.0.1" and parsed.port
            and parsed.path == "/api/health" and not (parsed.username or parsed.password or parsed.query or parsed.fragment),
            "backend fixture requires a credential-free http://127.0.0.1:<port>/api/health URL")
    started = time.perf_counter()
    connection = http.client.HTTPConnection(parsed.hostname, parsed.port, timeout=5)
    try:
        connection.request("GET", parsed.path)
        response = connection.getresponse()
        require(response.status == 200, f"backend fixture HTTP status {response.status}")
        payload = response.read(4097)
        require(len(payload) <= 4096, "backend fixture health response exceeds its evidence bound")
        health = json.loads(payload)
        require(isinstance(health, dict) and health.get("status") == "ok" and health.get("service") == "tutornearme-api"
                and isinstance(health.get("timestamp"), str), "health response does not identify the TutorNearMe Backend")
        return round((time.perf_counter() - started) * 1000, 2)
    finally:
        connection.close()


def lease_owner(path):
    info = path.lstat()
    require(stat.S_ISREG(info.st_mode) and info.st_uid == 0 and info.st_nlink == 1 and info.st_mode & 0o027 == 0,
            "Backend lease file is mutable or unsafe")
    for line in read(Path("/proc/locks")).splitlines():
        fields = line.split()
        if fields[1:4] == ["FLOCK", "ADVISORY", "WRITE"]:
            major, minor, inode = fields[5].split(":")
            if (int(major, 16), int(minor, 16), int(inode)) == (os.major(info.st_dev), os.minor(info.st_dev), info.st_ino):
                return int(fields[4])
    raise ValueError("Backend exclusive scanner client lease is unavailable")


def backend_identity(url):
    if url is None:
        return None
    pid = lease_owner(Path("/run/tnm-clamav-client/backend.lock"))
    require(pid > 1, "Backend client PID is unavailable")
    process = Path(f"/proc/{pid}")
    status = dict(line.split(":", 1) for line in read(process / "status").splitlines())
    require(all(int(uid) != 0 for uid in status["Uid"].split()), "Backend fixture must run as an unprivileged user")
    fds = set()
    for descriptor in (process / "fd").iterdir():
        try:
            fds.add(str(descriptor.readlink()))
        except FileNotFoundError:
            pass
    port = urlsplit(url).port
    require(port is not None, "Backend fixture port is required")
    listen = [entry for line in read(process / "net/tcp").splitlines()[1:]
              if (entry := line.split())[1].endswith(f":{port:04X}") and entry[3] == "0A"
              and f"socket:[{entry[9]}]" in fds]
    require(len(listen) == 1 and listen[0][1] == f"0100007F:{port:04X}",
            "the Backend lock holder does not own the loopback health listener")
    return pid


def record_round(cgroup, backend_url, backend_pid, invocation_id, result):
    result["utc"] = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
    result["backend_ms"] = backend_latency(backend_url)
    require(backend_identity(backend_url) == backend_pid and unit_property("InvocationID") == invocation_id,
            "scanner or Backend changed during the benchmark")
    result["backend_pid"] = backend_pid
    result["windows_available_bytes"] = windows_available_memory()
    cpu_ticks = list(map(int, read(Path("/proc/stat")).splitlines()[0].split()[1:9]))
    result["wsl_cpu_total_ticks"] = sum(cpu_ticks)
    result["wsl_cpu_idle_ticks"] = cpu_ticks[3]
    for label in ("memory.current", "memory.peak", "memory.swap.current", "memory.swap.peak"):
        result[label] = int(read(cgroup / label))
    for label in ("memory.events", "cpu.stat", "pids.events"):
        result[label] = dict((key, int(value)) for key, value in
                             (line.split() for line in read(cgroup / label).splitlines()))
    print(json.dumps(result), flush=True)
    require(result["memory.peak"] <= MEMORY_CAP and result["memory.swap.peak"] == 0, "memory or swap budget exceeded")
    require(all(result["memory.events"][event] == 0 for event in ("oom", "oom_kill")), "daemon had an OOM event")
    require(result["windows_available_bytes"] is None or result["windows_available_bytes"] >= 1024 * MIB,
            "Windows available physical memory dropped below 1 GiB")
    return result


def smoke():
    require(request(b"INSTREAM", b"TutorNearMe clean Gate 0 fixture\n") == "stream: OK", "benign fixture was not clean")
    eicar = request(b"INSTREAM", EICAR)
    require(re.fullmatch(r"stream: [^\r\n]*Eicar[^\r\n]* FOUND", eicar, re.IGNORECASE), "EICAR was not detected")
    print(json.dumps({"functional_fixture": "PASS", "benign": "CLEAN", "eicar": eicar}), flush=True)


def pdf_fixture(size, serial):
    def render(padding_size):
        stream = f"BT /F1 12 Tf 12 24 Td (TutorNearMe sample {serial:04d}) Tj ET\n".encode("ascii") + b" " * padding_size
        objects = (
            b"<< /Type /Catalog /Pages 2 0 R >>",
            b"<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
            b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 100 100] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
            f"<< /Length {len(stream):010d} >>\nstream\n".encode("ascii") + stream + b"\nendstream",
            b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
        )
        output = bytearray(b"%PDF-1.4\n")
        offsets = []
        for number, item in enumerate(objects, 1):
            offsets.append(len(output))
            output.extend(f"{number} 0 obj\n".encode("ascii") + item + b"\nendobj\n")
        xref = len(output)
        output.extend(b"xref\n0 6\n0000000000 65535 f \n")
        for offset in offsets:
            output.extend(f"{offset:010d} 00000 n \n".encode("ascii"))
        output.extend(f"trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n{xref:010d}\n%%EOF\n".encode("ascii"))
        return output

    result = render(size - len(render(0)))
    require(len(result) == size, "PDF fixture size differs from its target")
    return result


def docx_fixture(size, serial):
    def render(padding_size):
        buffer = io.BytesIO()
        with zipfile.ZipFile(buffer, "w", compression=zipfile.ZIP_STORED) as package:
            package.writestr("[Content_Types].xml", """<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
</Types>""")
            package.writestr("_rels/.rels", """<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>""")
            package.writestr("word/document.xml", f'''<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
<w:body><w:p><w:r><w:t>TutorNearMe sample {serial:04d}</w:t></w:r></w:p><!--''' + " " * padding_size + "--></w:body></w:document>")
        return buffer.getvalue()

    result = render(size - len(render(0)))
    require(len(result) == size, "DOCX fixture size differs from its target")
    return result


def benchmark(base, backend_url=None):
    cgroup, initial_provenance = probe(base)
    require(database_metadata(base)[1] > 1800, "less than 30 minutes remain before signature freshness expires")
    smoke()
    sizes = (MIB // 10, MIB, 3 * MIB, 6 * MIB)
    latencies = {size: [] for size in sizes}
    backend_pid = backend_identity(backend_url)
    invocation_id = unit_property("InvocationID")
    generation = sha256(base / "db.sha256")
    baseline = record_round(cgroup, backend_url, backend_pid, invocation_id, {"baseline": True})
    samples = [baseline]
    started = time.monotonic()
    for round_number in range(1, 101):
        time.sleep(max(0, started + 18 * (round_number - 1) - time.monotonic()))
        sample = {}
        for offset, size in enumerate(sizes):
            is_pdf = (round_number + offset) % 2 == 0
            payload = (pdf_fixture if is_pdf else docx_fixture)(size, round_number)
            scan_started = time.perf_counter()
            require(request(b"INSTREAM", payload) == "stream: OK", "benign benchmark fixture was not clean")
            elapsed = (time.perf_counter() - scan_started) * 1000
            sample[size] = {"format": "pdf" if is_pdf else "docx", "elapsed_ms": round(elapsed, 2)}
            latencies[size].append(elapsed)
        samples.append(record_round(cgroup, backend_url, backend_pid, invocation_id,
                                     {"round": round_number, "scan_ms_by_bytes": sample}))
    time.sleep(max(0, started + 1800 - time.monotonic()))
    tail = record_round(cgroup, backend_url, backend_pid, invocation_id, {"tail": True})
    samples.append(tail)
    _, final_provenance = probe(base)
    require(sha256(base / "db.sha256") == generation, "scanner manifest generation changed during the benchmark")
    p95 = {size: round(sorted(values)[math.ceil(0.95 * len(values)) - 1], 2) for size, values in latencies.items()}
    require(max(p95.values()) <= 5000, f"scan P95 exceeds 5 seconds {p95}")
    complete = backend_url and tail["windows_available_bytes"] is not None and initial_provenance and final_provenance
    cpu_total = tail["wsl_cpu_total_ticks"] - baseline["wsl_cpu_total_ticks"]
    cpu_idle = tail["wsl_cpu_idle_ticks"] - baseline["wsl_cpu_idle_ticks"]
    host_samples = [sample["windows_available_bytes"] for sample in samples if sample["windows_available_bytes"] is not None]
    backend_samples = sorted(sample["backend_ms"] for sample in samples if sample["backend_ms"] is not None)
    print(json.dumps({"status": "PASS" if complete else "PARTIAL", "scanner_benchmark": "PASS",
                      "fixture_scope": "synthetic_pdf_docx_50_each_per_size",
                      "backend_probe": "PASS" if backend_url else "SKIP",
                      "backend_pid": backend_pid, "scanner_invocation_id": invocation_id, "manifest_generation": generation,
                      "windows_ram_probe": "PASS" if tail["windows_available_bytes"] is not None else "SKIP",
                      "windows_available_min_bytes": min(host_samples, default=None),
                      "backend_health_p95_ms": backend_samples[math.ceil(0.95 * len(backend_samples)) - 1] if backend_samples else None,
                      "scanner_cgroup_peak_bytes": tail["memory.peak"], "scanner_swap_peak_bytes": tail["memory.swap.peak"],
                      "wsl_cpu_idle_percent": round(cpu_idle / cpu_total * 100, 2),
                      "minimum_seconds": round(time.monotonic() - started, 2), "rounds": 100,
                      "scans": 400, "p95_ms_by_bytes": p95}), flush=True)
    return 0 if complete else 1


def main():
    action, location, *arguments = sys.argv[1:]
    base = Path(location)
    if action == "freshness":
        print(database_metadata(base)[1])
    elif action == "probe":
        _, provenance = probe(base, startup=arguments == ["startup"])
        require(provenance, "daemon startup provenance unavailable")
    elif action == "smoke":
        _, provenance = probe(base)
        require(provenance, "daemon startup provenance unavailable")
        smoke()
    elif action == "benchmark":
        return benchmark(base, *arguments)
    else:
        raise ValueError("expected freshness, probe or benchmark")
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except (OSError, ValueError, KeyError, subprocess.SubprocessError, http.client.HTTPException) as error:
        print(json.dumps({"status": "BLOCKED_OR_FAIL", "reason": str(error)}), file=sys.stderr, flush=True)
        sys.exit(1)
