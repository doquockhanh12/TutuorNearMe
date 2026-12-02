#!/usr/bin/env bash
set -euo pipefail
export PATH=/usr/sbin:/usr/bin:/sbin:/bin LC_ALL=C TZ=UTC
umask 077

base=/var/lib/tnm-clamav-gate0
lease=/run/tnm-clamav-client/backend.lock
state=/run/tnm-clamav-supervision
history=$state/recoveries
recoveries=()

log() { printf '%s %s\n' "$(date -u +%FT%TZ)" "$*"; }
fail() { log "BLOCKED $*" >&2; exit 1; }
integer() { [[ $1 =~ ^(0|[1-9][0-9]{0,10})$ ]]; }
recovery_due() { (( $1 - $2 >= 10 )); }
update_due() { (( $1 - $2 >= 7200 )); }

prune_recoveries() {
    local now=$1 attempt
    local -a previous=("${recoveries[@]}")
    recoveries=()
    for attempt in "${previous[@]}"; do
        integer "$attempt" && (( attempt <= now )) || return 1
        if (( now - attempt <= 300 )); then recoveries+=("$attempt"); fi
    done
}

self_test() {
    ! recovery_due 109 100 && recovery_due 110 100 || fail '10-second recovery delay'
    ! update_due 8199 1000 && update_due 8200 1000 || fail 'two-hour update cadence'
    recoveries=(10 100 200)
    prune_recoveries 310
    [[ ${#recoveries[@]} == 3 ]] || fail 'third recovery still counted at 300-second boundary'
    prune_recoveries 311
    [[ ${#recoveries[@]} == 2 ]] || fail 'recovery budget failed to reopen after window'
    recoveries=(312)
    ! prune_recoveries 311 || fail 'future recoveries must be rejected'
    recoveries=(invalid)
    ! prune_recoveries 311 || fail 'invalid recovery history must be rejected'
    log 'PASS supervisor timing and rolling budget control logic'
}

if [[ ${1:-} == --self-test && $# == 1 ]]; then self_test; exit 0; fi
[[ $# == 1 && $1 =~ ^[1-9][0-9]{0,9}$ && $1 -gt 1 ]] || fail 'usage: supervise.sh <non-root leased Backend PID>'
[[ $EUID == 0 ]] || fail 'supervision requires the WSL fixture operator'
pid=$1
gate=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)/gate0.sh

process_start() {
    local stat_line
    local -a fields
    IFS= read -r stat_line < "/proc/$pid/stat" || return 1
    read -ra fields <<< "${stat_line##*) }"
    [[ ${fields[0]:-} != Z && ${fields[0]:-} != X ]] && integer "${fields[19]:-}" || return 1
    printf '%s\n' "${fields[19]}"
}

same_backend() {
    [[ $(process_start 2>/dev/null) == "$start_ticks" ]] &&
        awk '/^Uid:/ { unprivileged = $2 > 0 && $3 > 0 && $4 > 0 && $5 > 0 } END { exit !unprivileged }' \
            "/proc/$pid/status" 2>/dev/null &&
        /usr/bin/python3 -B "$base/runtime-attestation.py" lease "$lease" "$pid" >/dev/null 2>&1
}

uptime_seconds() { awk '{split($1, seconds, "."); print seconds[1]}' /proc/uptime; }

save_recoveries() {
    local next
    next=$(mktemp -- "$state/recoveries.XXXXXXXX")
    if ((${#recoveries[@]})); then printf '%s\n' "${recoveries[@]}" > "$next"; fi
    mv -T -- "$next" "$history"
}

gate_action() {
    local action=$1 limit=$2 output result
    if ! same_backend; then return 76; fi
    if output=$(timeout --kill-after=5 "$limit" bash "$gate" "$action" 2>&1); then
        printf '%s\n' "$output"
        return 0
    else
        result=$?
    fi
    printf '%s\n' "$output" >&2
    if grep -Fxq 'BLOCKED: another Gate 0 operation is running' <<< "$output"; then return 75; fi
    log "$action failed with status $result" >&2
    return 1
}

start_ticks=$(process_start 2>/dev/null) || fail 'designated Backend process unavailable'
same_backend || fail 'designated Backend process does not have the active lease'
[[ ! -L $state ]] || fail 'supervisor state path is a symlink'
if [[ ! -e $state ]]; then install -d -m 0700 -- "$state"; fi
[[ -d $state && $(stat -c '%u:%a' -- "$state") == 0:700 ]] || fail 'unsafe supervisor state directory'
[[ ! -L $state/supervisor.lock ]] || fail 'supervisor lock path is a symlink'
exec 8>>"$state/supervisor.lock"
flock -n 8 || fail 'supervisor already running'
if [[ -e $history || -L $history ]]; then
    [[ -f $history && ! -L $history && $(stat -c '%u:%a:%h' -- "$history") == 0:600:1 ]] || fail 'unsafe recovery history'
    mapfile -t recoveries < "$history"
fi

unhealthy_since=
recovery_limit_logged=false
log "supervising only Backend pid=$pid start_ticks=$start_ticks"
while same_backend; do
    tick=$(uptime_seconds)
    [[ ! -e $base/update.blocked && ! -L $base/update.blocked ]] || fail 'signature update requires operator review before supervision can resume'
    [[ -f $base/checked.epoch && ! -L $base/checked.epoch ]] || fail 'verified signature update timestamp unavailable'
    checked=$(< "$base/checked.epoch")
    now=$(date +%s)
    integer "$checked" && (( checked <= now )) || fail 'invalid signature update timestamp'
    if update_due "$now" "$checked"; then
        log 'refresh due under the shared Gate 0 lock'
        if gate_action refresh 780; then
            unhealthy_since=
        else
            case $? in
                75) ;; # The active operation owns the Gate 0 lock.
                76) break ;;
                *) fail 'signature refresh failed or the CDN requested cooldown. Resume after operator review.' ;;
            esac
        fi
    elif timeout --kill-after=2 4 bash "$gate" health >/dev/null 2>&1; then
        unhealthy_since=
        recovery_limit_logged=false
    else
        if [[ -z $unhealthy_since ]]; then unhealthy_since=$tick; fi
        if recovery_due "$tick" "$unhealthy_since"; then
            prune_recoveries "$tick" || fail 'invalid recovery history'
            if ((${#recoveries[@]} < 3)); then
                same_backend || break
                recoveries+=("$tick")
                save_recoveries
                if gate_action recover 165; then
                    :
                else
                    result=$?
                    if [[ $result == 75 || $result == 76 ]]; then
                        unset 'recoveries[${#recoveries[@]}-1]'
                        save_recoveries
                        if [[ $result == 76 ]]; then break; fi
                    else
                        gate_action status 4 >&2 || true
                    fi
                fi
                unhealthy_since=$(uptime_seconds)
            elif ! "$recovery_limit_logged"; then
                log 'recovery budget exhausted. Readiness remains closed while the scanner is unhealthy.'
                recovery_limit_logged=true
            fi
        fi
    fi
    pause=$((tick + 5 - $(uptime_seconds)))
    if (( pause > 0 )); then sleep "$pause"; fi
done
log 'designated Backend lease ended. Supervision stopped.'
