#!/usr/bin/env bash
set -euo pipefail
export PATH=/usr/sbin:/usr/bin:/sbin:/bin LC_ALL=C TZ=UTC

base=/var/lib/tnm-clamav-gate0
scanner=tnm-clamav-gate0.service
updater=tnm-clamav-gate0-update.service
attestation=tnm-clamav-attestation.service
client_dir=/run/tnm-clamav-client
client_lock=$client_dir/backend.lock
source_dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)
asset=clamav-1.4.7.linux.x86_64.deb
asset_sha=3bbb8ac72e9f9238d51ec6d52d8c34ab78967061ce6d15908fcbe4c4fb2bea3a
signature_sha=b3c2d0c48bc9561cfef144c89f756cf80fdcf824a1f1f630f4c94e934de627bc
talos_fingerprint=5BADCA2665EF59DCF8A23D8B707F0DB480836771

fail() { printf 'BLOCKED: %s\n' "$*" >&2; exit 1; }

preflight() {
    [[ $(uname -s) == Linux && $(uname -m) == x86_64 ]] || fail 'Linux x86_64 required'
    [[ $(cat /proc/1/comm) == systemd ]] || fail 'systemd PID 1 required'
    [[ $(stat -fc %T /sys/fs/cgroup) == cgroup2fs ]] || fail 'cgroup v2 required'
    for controller in cpu memory pids; do
        grep -qw "$controller" /sys/fs/cgroup/cgroup.controllers || fail "cgroup controller $controller unavailable"
    done
    for command in systemd-run systemctl journalctl flock dpkg-deb gpg python3; do
        command -v "$command" >/dev/null || fail "$command unavailable"
    done
    python3 -c 'import sys; sys.exit(sys.version_info < (3, 11))' || fail 'Python 3.11 or newer required'
    local free_mib
    free_mib=$(df -Pm -- /var/lib | awk 'NR == 2 {print $4}')
    [[ $free_mib =~ ^[0-9]+$ && $free_mib -ge 5120 ]] || fail '5 GiB free Linux disk space required'
    printf 'preflight=PASS arch=%s kernel=%s systemd=%s free_linux_disk_mib=%s\n' \
        "$(uname -m)" "$(uname -r)" "$(systemctl --version | sed -n '1p')" "$free_mib"
}

binary() {
    for directory in bin sbin; do
        local path="$base/engine/usr/local/$directory/$1"
        if [[ -x $path ]]; then printf '%s\n' "$path"; return; fi
    done
    fail "pinned engine binary $1 unavailable"
}

stopped() {
    local state
    state=$(systemctl show --property=ActiveState --value "$1")
    [[ $state == inactive || $state == failed ]] || fail "$1 is $state"
}

containment=(
    --property=DynamicUser=yes --property=NoNewPrivileges=yes
    --property=CapabilityBoundingSet= --property=ProtectSystem=strict
    --property=ProtectHome=yes
    --property=ProtectKernelTunables=yes --property=ProtectControlGroups=yes
    --property=PrivateDevices=yes --property=RestrictNamespaces=yes
    --property=MemoryMax=1536M --property=MemorySwapMax=0
    --property=CPUQuota=100% --property=TasksMax=32 --property=LimitNOFILE=1024
    --property=MemoryAccounting=yes --property=CPUAccounting=yes
    --property=UMask=0027
    --setenv="LD_LIBRARY_PATH=$base/engine/usr/local/lib:$base/engine/usr/local/lib/x86_64-linux-gnu:$base/engine/usr/local/lib64"
)
offline=(--property=InaccessiblePaths=-/mnt --property=PrivateNetwork=yes --property=RestrictAddressFamilies=AF_UNIX)

install_engine() {
    [[ $# == 3 ]] || fail 'install expects the published .deb, .deb.sig and Talos public key paths'
    [[ ! -e $base/engine && ! -L $base/engine ]] || fail 'engine already installed in the dedicated state directory'
    local stage fingerprint config
    stage=$(mktemp -d -- "$base/install.XXXXXXXX")
    # Copy to root-owned staging before checking hashes and unpacking the bytes.
    install -m 0600 -- "$1" "$stage/$asset"
    install -m 0600 -- "$2" "$stage/$asset.sig"
    install -m 0600 -- "$3" "$stage/talos.gpg"
    printf '%s  %s\n%s  %s\n' "$asset_sha" "$stage/$asset" "$signature_sha" "$stage/$asset.sig" | sha256sum --check --strict
    install -d -m 0700 -- "$stage/keyring"
    fingerprint=$(gpg --batch --homedir "$stage/keyring" --with-colons --show-keys "$stage/talos.gpg" |
        awk -F: '$1 == "pub" {primary = 1} $1 == "fpr" && primary {print $10; primary = 0}')
    [[ $fingerprint == "$talos_fingerprint" ]] || fail 'unexpected Talos public key'
    gpg --batch --homedir "$stage/keyring" --import "$stage/talos.gpg"
    gpg --batch --no-auto-key-retrieve --homedir "$stage/keyring" --verify "$stage/$asset.sig" "$stage/$asset"
    [[ $(dpkg-deb -f "$stage/$asset" Architecture) == amd64 ]] || fail 'unexpected package architecture'
    dpkg-deb -x "$stage/$asset" "$stage/engine"
    mv -T -- "$stage/engine" "$base/engine"
    for config in clamd.conf freshclam.conf; do
        sed 's/\r$//' "$source_dir/$config" > "$base/$config"
        chmod 0644 "$base/$config"
    done
    install -m 0644 -- "$source_dir/gate0.py" "$base/gate0.py"
    install -m 0644 -- "$source_dir/runtime-attestation.py" "$base/runtime-attestation.py"
    printf '%s  %s\n' "$asset_sha" "$asset" > "$base/package.sha256"
    binary clamd
    binary freshclam
    binary sigtool
    # Keep the signed package and verification key with the local evidence.
    printf 'install=PASS package_evidence=%s\n' "$stage"
}

update_database() {
    stopped "$scanner"
    local stage db sigtool entry file extension
    local files=() db_files=()
    local host_paths=(--property=InaccessiblePaths=-/mnt)
    local put=(db.sha256 checked.epoch daily.signature bytecode.signature)
    local update_dir=/var/lib/private/tnm-clamav-gate0-update
    sigtool=$(binary sigtool)
    touch -- "$base/update.blocked"
    stage=$(mktemp -d -- "$base/update.XXXXXXXX")
    # WSL may store the generated resolver file below /mnt. Expose only that file.
    if [[ $(readlink -f /etc/resolv.conf) == /mnt/wsl/resolv.conf ]]; then
        host_paths=(--property=TemporaryFileSystem=/mnt:ro --property=BindReadOnlyPaths=/mnt/wsl/resolv.conf)
    fi
    if ! systemd-run --wait --pipe --collect --unit="$updater" "${containment[@]}" "${host_paths[@]}" \
        --property=StateDirectory=tnm-clamav-gate0-update \
        --property=RuntimeMaxSec=600 \
        --property='RestrictAddressFamilies=AF_UNIX AF_INET AF_INET6' \
        --property='TemporaryFileSystem=/tmp:rw,nodev,nosuid,noexec,size=512M,mode=1777' \
        "$(binary freshclam)" --config-file="$base/freshclam.conf" 2>&1 | tee "$stage/freshclam.log"; then
        fail "official signature update failed; evidence=$stage/freshclam.log"
    fi
    if grep -Eiq 'cool-down until|error code (403|429)' "$stage/freshclam.log"; then
        fail 'official CDN check rate limited or blocked'
    fi
    stopped "$updater"
    chmod 0755 "$stage"
    mkdir -- "$stage/db"
    for entry in "$update_dir"/*; do
        case ${entry##*/} in daily.cvd|daily.cld|bytecode.cvd|bytecode.cld|freshclam.dat) ;; *) fail 'unexpected updater directory entry';; esac
        [[ -f $entry && ! -L $entry && $(stat -c %h -- "$entry") == 1 ]] || fail 'unsafe updater state entry'
    done
    for db in daily bytecode; do
        files=()
        for extension in cvd cld; do
            if [[ -f $update_dir/$db.$extension ]]; then files+=("$update_dir/$db.$extension"); fi
        done
        [[ ${#files[@]} == 1 ]] || fail "expected exactly one official $db archive"
        file=${files[0]##*/}
        db_files+=("$file")
        install -m 0644 -- "${files[0]}" "$stage/db/$file"
        systemd-run --quiet --wait --pipe --collect "${containment[@]}" "${offline[@]}" \
            "$sigtool" --info="$stage/db/$file" | tee "$stage/$db.signature"
        grep -Fxq 'Verification OK.' "$stage/$db.signature" || fail "$db signature verification failed"
    done
    (cd -- "$stage/db" && sha256sum "${db_files[@]}") > "$stage/db.sha256"
    date +%s > "$stage/checked.epoch"
    python3 "$base/gate0.py" freshness "$stage" >/dev/null
    if [[ -d $base/db ]]; then
        mv -T -- "$base/db" "$stage/previous-db"
    fi
    mv -T -- "$stage/db" "$base/db"
    for file in "${put[@]}"; do mv -T -- "$stage/$file" "$base/$file"; done
    if [[ -d $stage/previous-db ]]; then
        rm -f -- "$stage/previous-db/"{daily,bytecode}.{cvd,cld}
        rmdir -- "$stage/previous-db"
    fi
    unlink "$base/update.blocked"
    if grep -Eq '^[[:space:]]*Memory peak:' "$stage/freshclam.log"; then
        printf 'update=PASS checked_at=%s updater_evidence=%s\n' "$(date -u +%FT%TZ)" "$stage/freshclam.log"
    else
        printf 'update=PARTIAL reason=updater_peak_unavailable checked_at=%s updater_evidence=%s\n' "$(date -u +%FT%TZ)" "$stage/freshclam.log"
    fi
}

freshness() {
    [[ ! -e $base/update.blocked ]] || fail 'database update is incomplete'
    python3 "$base/gate0.py" freshness "$base"
}

start_scanner() {
    stopped "$scanner"
    stopped "$updater"
    local lifetime
    local socket_gid
    local scanner_group=()
    [[ $# -le 1 ]] || fail 'start expects at most one existing Backend group'
    if [[ $# == 1 ]]; then
        prepare_client_lock "$1"
        scanner_group=(--property="Group=$(stat -c %g -- "$client_lock")")
    elif [[ -e $client_lock ]]; then
        prepare_client_lock "$(stat -c %g -- "$client_lock")"
        scanner_group=(--property="Group=$(stat -c %g -- "$client_lock")")
    fi
    lifetime=$(freshness)
    if ! systemd-run --quiet --collect --unit="$scanner" "${containment[@]}" "${offline[@]}" \
        "${scanner_group[@]}" \
        --property=Type=exec --property=RuntimeDirectory=tnm-clamav-gate0 \
        --property=RuntimeDirectoryMode=0750 --property=TimeoutStopSec=15 \
        --property=MemoryHigh=1024M --property=CPUWeight=50 --property=TasksMax=64 \
        --property="RuntimeMaxSec=$lifetime" \
        --property='TemporaryFileSystem=/run/tnm-clamav-gate0-tmp:rw,nodev,nosuid,noexec,size=512M,mode=1777' \
        "$(binary clamd)" --config-file="$base/clamd.conf"; then
        fail 'systemd could not launch a contained daemon'
    fi
    if ! python3 "$base/gate0.py" probe "$base" startup; then
        systemctl show "$scanner" -p ActiveState -p MemoryCurrent -p MemoryPeak -p MemorySwapCurrent >&2 || true
        systemctl stop "$scanner"
        fail 'daemon failed profile or containment checks'
    fi
    socket_gid=$(stat -c %g -- /run/tnm-clamav-gate0/clamd.sock)
    if [[ ! $socket_gid =~ ^[1-9][0-9]*$ || ( ${#scanner_group[@]} != 0 && $socket_gid != "$(stat -c %g -- "$client_lock")" ) ]]; then
        stop_scanner
        fail 'scanner socket group is unavailable or mismatched'
    fi
    if ! systemd-run --quiet --collect --unit="$attestation" \
        --property=Type=exec --property="BindsTo=$scanner" --property="After=$scanner" \
        --property=RuntimeDirectory=tnm-clamav-attestation --property=RuntimeDirectoryMode=0755 \
        --property=ProtectSystem=strict --property=ProtectHome=yes --property=PrivateDevices=yes \
        --property="SupplementaryGroups=$socket_gid" \
        --property=NoNewPrivileges=yes --property=CapabilityBoundingSet= --property=MemoryMax=96M \
        --property=MemorySwapMax=0 --property=TasksMax=8 --property=TimeoutStopSec=5 \
        --property="RuntimeMaxSec=$lifetime" --property=RestrictAddressFamilies=AF_UNIX \
        /usr/bin/python3 -B "$base/runtime-attestation.py" publish "$base"; then
        stop_scanner
        fail 'could not start scanner attestation publisher'
    fi
    if ! timeout 12 bash -c 'until "$@" 2>/dev/null; do sleep 1; done' _ /usr/bin/python3 -B \
        "$base/runtime-attestation.py" health "$base"; then
        /usr/bin/python3 -B "$base/runtime-attestation.py" health "$base" || true
        stop_scanner
        fail 'scanner attestation publisher did not become healthy'
    fi
}

stop_scanner() {
    local unit
    for unit in "$attestation" "$scanner"; do
        if [[ $(systemctl show -p LoadState --value "$unit") == loaded ]]; then systemctl stop "$unit"; fi
    done
}

prepare_client_lock() {
    local group=$1 group_id
    group_id=$(getent group "$group" | cut -d: -f3)
    [[ $group_id =~ ^[1-9][0-9]*$ ]] || fail 'an existing non-root Backend group is required'
    [[ ! -L $client_dir ]] || fail 'Backend lease directory must not be a symlink'
    if [[ ! -e $client_dir ]]; then install -d -o root -g "$group_id" -m 0750 -- "$client_dir"; fi
    [[ -d $client_dir && $(stat -c '%u:%g:%a' -- "$client_dir") == "0:$group_id:750" ]] || fail 'unsafe Backend lease directory'
    [[ ! -L $client_lock ]] || fail 'Backend lease must not be a symlink'
    if [[ ! -e $client_lock ]]; then install -o root -g "$group_id" -m 0640 /dev/null "$client_lock"; fi
    [[ -f $client_lock && $(stat -c '%u:%g:%a:%h' -- "$client_lock") == "0:$group_id:640:1" ]] || fail 'unsafe Backend lease file'
}

backend_locked() {
    local backend_user=$1 group=$2
    shift 2
    local uid group_id
    uid=$(id -u "$backend_user")
    group_id=$(getent group "$group" | cut -d: -f3)
    [[ $uid =~ ^[1-9][0-9]*$ && $group_id =~ ^[1-9][0-9]*$ ]] || fail 'an existing non-root Backend user and group are required'
    [[ $1 == /* && -x $1 ]] || fail 'Backend executable must be an absolute executable path'
    python3 -B "$base/runtime-attestation.py" lease "$client_lock" "$$"
    stop_scanner
    start_scanner "$group_id"
    exec 9>&-
    exec setpriv --reuid "$uid" --regid "$group_id" --clear-groups --no-new-privs -- "$@"
}

action=${1:-preflight}
if [[ $# != 0 ]]; then shift; fi
preflight
if [[ $action == preflight ]]; then exit 0; fi
if [[ $action == health ]]; then exec /usr/bin/python3 -B "$base/runtime-attestation.py" health "$base"; fi
[[ $EUID == 0 ]] || fail 'use sudo for the fixture-only transient services'
[[ ! -L $base ]] || fail 'state directory is a symlink'
if [[ ! -e $base && $action == install ]]; then install -d -m 0755 -- "$base"; fi
[[ -d $base && $(stat -c '%u:%a' -- "$base") == 0:755 ]] || fail 'state directory unavailable or unsafe'
exec 9>"$base/operation.lock"
flock -n 9 || fail 'another Gate 0 operation is running'
case $action in
    install) install_engine "$@" ;;
    sync-tools)
        stopped "$scanner"
        stopped "$attestation"
        install -m 0644 -- "$source_dir/gate0.py" "$source_dir/runtime-attestation.py" "$base/"
        ;;
    update) stop_scanner; update_database ;;
    start) start_scanner "$@" ;;
    recover) stop_scanner; start_scanner "$@" ;;
    refresh) stop_scanner; update_database; start_scanner "$@" ;;
    backend-run)
        [[ $# -ge 3 ]] || fail 'backend-run requires Backend user, group and an absolute executable with optional arguments'
        prepare_client_lock "$2"
        exec 9>&-
        exec flock --exclusive --nonblock --no-fork "$client_lock" "$BASH" "$source_dir/gate0.sh" backend-locked "$@"
        ;;
    backend-locked) backend_locked "$@" ;;
    status) freshness >/dev/null; python3 "$base/gate0.py" probe "$base" ;;
    smoke) freshness >/dev/null; python3 "$base/gate0.py" smoke "$base" ;;
    benchmark) freshness >/dev/null; python3 "$base/gate0.py" benchmark "$base" "$@" ;;
    stop) stop_scanner ;;
    *) fail 'use preflight, install, sync-tools, update, start, recover, refresh, health, backend-run, status, smoke, benchmark or stop' ;;
esac
