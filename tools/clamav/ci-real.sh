#!/usr/bin/env bash
set -euo pipefail
export PATH=/usr/sbin:/usr/bin:/sbin:/bin LC_ALL=C TZ=UTC

fail() { printf 'BLOCKED: %s\n' "$*" >&2; exit 1; }
[[ ${GITHUB_ACTIONS:-} == true && ${RUNNER_OS:-} == Linux && ${RUNNER_ARCH:-} == X64 ]] || fail 'requires an isolated GitHub Actions Linux x64 runner'
[[ ${GITHUB_EVENT_NAME:-} == workflow_dispatch ||
   ( ${GITHUB_EVENT_NAME:-} == push && ${GITHUB_REF:-} == refs/heads/codex/security-v1-ci ) ||
   ( ${GITHUB_EVENT_NAME:-} == push && ${GITHUB_REF:-} == refs/heads/staging &&
     ${GITHUB_REPOSITORY_ID:-} == 1406280434 ) ]] || fail 'manual dispatch, isolated CI ref, or allowlisted Staging repository push is required'
profile=${1:?profile is required}
base=/var/lib/tnm-clamav-gate0
engine=$base/engine/usr/local

test_signatures() (
    [[ -x $engine/bin/clamscan ]] || fail 'run the pinned real-scanner CI step before the test signature check'
    local work status=0 digest size
    work=$(sudo mktemp -d -- /run/tnm-clamav-test.XXXXXXXX)
    trap 'sudo rm -f -- "$work/positive.bin" "$work/negative.bin" "$work/fixture.hsb"; sudo rmdir -- "$work"' EXIT
    printf 'TutorNearMe benign fixture\x00\x01\x02\xff\x80' | sudo tee "$work/positive.bin" >/dev/null
    printf 'TutorNearMe second benign fixture\x00\x03\x04\xff\x80' | sudo tee "$work/negative.bin" >/dev/null
    digest=$(sudo sha256sum -- "$work/positive.bin" | cut -d' ' -f1)
    size=$(sudo stat -c %s -- "$work/positive.bin")
    printf '%s:%s:TutorNearMe.Benign.TestSignature\n' "$digest" "$size" | sudo tee "$work/fixture.hsb" >/dev/null
    sudo chmod 0755 "$work"
    sudo chmod 0644 "$work/positive.bin" "$work/negative.bin" "$work/fixture.hsb"
    local output
    output=$(sudo systemd-run --quiet --wait --pipe --collect \
        --property=DynamicUser=yes --property=NoNewPrivileges=yes --property=CapabilityBoundingSet= \
        --property=ProtectSystem=strict --property=ProtectHome=yes --property=PrivateNetwork=yes \
        --property=RestrictAddressFamilies=AF_UNIX --property=MemoryMax=256M --property=MemorySwapMax=0 \
        --property=CPUQuota=100% --property=TasksMax=12 --property=RuntimeMaxSec=25 \
        --property='TemporaryFileSystem=/tmp:rw,nodev,nosuid,noexec,size=32M,mode=1777' \
        --setenv="LD_LIBRARY_PATH=$engine/lib:$engine/lib/x86_64-linux-gnu:$engine/lib64" \
        "$engine/bin/clamscan" --bytecode=no --database="$work/fixture.hsb" "$work/positive.bin" "$work/negative.bin" 2>&1) || status=$?
    printf '%s\n' "$output"
    [[ $status == 1 ]] && grep -Fxq 'Known viruses: 1' <<< "$output" \
        && grep -Fxq 'Engine version: 1.4.7' <<< "$output" \
        && grep -Fxq "$work/positive.bin: TutorNearMe.Benign.TestSignature.UNOFFICIAL FOUND" <<< "$output" \
        && grep -Fxq "$work/negative.bin: OK" <<< "$output" || fail 'isolated custom-signature fixture result differs'
    printf 'test_signatures=PASS scope=standalone_clamscan\n'
)

case $profile in
    LITE_REAL) inventory=(daily bytecode); memory_mib=1536 ;;
    FULL) inventory=(daily bytecode main); memory_mib=4096 ;;
    TEST_SIGNATURES) test_signatures; exit ;;
    *) fail 'unknown profile' ;;
esac

script_dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)
updater_state=tnm-clamav-ci-update
updater=$updater_state.service
scanner=tnm-clamav-ci.service
[[ ! -e $base && ! -L $base ]] || fail 'expected a fresh runner with no previous scanner state'
work=$(mktemp -d -- "${RUNNER_TEMP:?RUNNER_TEMP is required}/tnm-clamav.XXXXXXXX")
trap 'sudo systemctl stop "$scanner" "$updater" >/dev/null 2>&1 || true' EXIT

bash "$script_dir/gate0.sh" preflight
available_kib=$(awk '$1 == "MemAvailable:" {print $2}' /proc/meminfo)
[[ $available_kib =~ ^[0-9]+$ && $available_kib -ge $(((memory_mib + 1024) * 1024)) ]] || fail 'runner lacks memory budget and 1 GiB headroom'
printf 'profile=%s runner_image=%s runner_image_version=%s free_ram_kib=%s cpu_count=%s\n' \
    "$profile" "${ImageOS:-unknown}" "${ImageVersion:-unknown}" "$available_kib" "$(nproc)"

release=https://github.com/Cisco-Talos/clamav/releases/download/clamav-1.4.7
asset=clamav-1.4.7.linux.x86_64.deb
fetch=(curl --fail --silent --show-error --location --proto '=https' --proto-redir '=https' --connect-timeout 15 --max-time 90)
"${fetch[@]}" "$release/$asset" --output "$work/$asset"
"${fetch[@]}" "$release/$asset.sig" --output "$work/$asset.sig"
"${fetch[@]}" https://raw.githubusercontent.com/Cisco-Talos/clamav-documentation/main/src/manual/cisco-talos.gpg \
    --output "$work/cisco-talos.gpg"
sudo bash "$script_dir/gate0.sh" install "$work/$asset" "$work/$asset.sig" "$work/cisco-talos.gpg"

limits=(
    --property=DynamicUser=yes --property=NoNewPrivileges=yes --property=CapabilityBoundingSet=
    --property=ProtectSystem=strict --property=ProtectHome=yes --property=PrivateDevices=yes
    --property=ProtectKernelTunables=yes --property=ProtectControlGroups=yes --property=RestrictNamespaces=yes
    --property="MemoryMax=${memory_mib}M" --property=MemorySwapMax=0 --property=MemoryAccounting=yes
    --property=CPUQuota=100% --property=TasksMax=64 --property=LimitNOFILE=1024 --property=TimeoutStopSec=10
    --setenv="LD_LIBRARY_PATH=$engine/lib:$engine/lib/x86_64-linux-gnu:$engine/lib64"
    --setenv=LC_ALL=C
)
offline=(--property=PrivateNetwork=yes --property=RestrictAddressFamilies=AF_UNIX)

# This updater is one-shot on a new runner. FULL changes the official inventory only.
awk -v profile="$profile" -v path="/var/lib/$updater_state" '
    $1 == "DatabaseDirectory" {print "DatabaseDirectory " path; next}
    profile == "FULL" && $0 == "ExcludeDatabase main" {next}
    {print}
' "$base/freshclam.conf" > "$work/freshclam.conf"
sudo install -m 0644 -- "$work/freshclam.conf" "$base/ci-freshclam.conf"
sudo systemd-run --wait --pipe --collect --unit="$updater" "${limits[@]}" \
    --property="StateDirectory=$updater_state" --property=RuntimeMaxSec=420 \
    --property='RestrictAddressFamilies=AF_UNIX AF_INET AF_INET6' \
    --property='TemporaryFileSystem=/tmp:rw,nodev,nosuid,noexec,size=512M,mode=1777' \
    "$engine/bin/freshclam" --config-file="$base/ci-freshclam.conf" 2>&1 | tee "$work/freshclam.log"
if grep -Eiq 'cool-down until|error code (403|429)' "$work/freshclam.log"; then
    fail 'official CDN check rate limited or blocked'
fi
date +%s | sudo tee "$base/ci-checked.epoch"

mapfile -t actual < <(sudo find "/var/lib/private/$updater_state" -mindepth 1 -maxdepth 1 -printf '%f\n' | sort)
expected=(freshclam.dat)
for database in "${inventory[@]}"; do expected+=("$database.cvd"); done
[[ $(printf '%s\n' "${actual[@]}") == "$(printf '%s\n' "${expected[@]}" | sort)" ]] || fail 'official signature inventory mismatch'
sudo install -d -m 0755 -- "$base/db"
for database in "${inventory[@]}"; do
    source_file=/var/lib/private/$updater_state/$database.cvd
    if ! sudo test -f "$source_file" || sudo test -L "$source_file"; then fail 'unsafe updater signature archive'; fi
    sudo install -m 0644 -- "$source_file" "$base/db/$database.cvd"
    sudo systemd-run --quiet --wait --pipe --collect "${limits[@]}" "${offline[@]}" \
        --property=RuntimeMaxSec=45 "$engine/bin/sigtool" --info="$base/db/$database.cvd" | tee "$work/$database.sigtool.log"
    grep -Fxq 'Verification OK.' "$work/$database.sigtool.log" || fail "official $database signature verification failed"
done
(cd -- "$base/db" && sha256sum "${inventory[@]/%/.cvd}") | sudo tee "$base/ci-db.sha256"
sha256sum "$base/clamd.conf" "$base/ci-freshclam.conf"

scanner_limits=()
if [[ $profile == LITE_REAL ]]; then
    scanner_limits=(--property=MemoryHigh=1024M --property=CPUWeight=50)
fi
sudo systemd-run --quiet --collect --unit="$scanner" "${limits[@]}" "${offline[@]}" \
    "${scanner_limits[@]}" \
    --property=Type=exec --property=RuntimeDirectory=tnm-clamav-gate0 \
    --property=RuntimeDirectoryMode=0750 --property=RuntimeMaxSec=150 \
    --property='TemporaryFileSystem=/run/tnm-clamav-gate0-tmp:rw,nodev,nosuid,noexec,size=512M,mode=1777' \
    "$engine/sbin/clamd" --config-file="$base/clamd.conf"
sudo python3 -B "$script_dir/ci-real.py" "$profile"
