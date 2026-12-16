#!/usr/bin/env bash
# A published version, seen from outside (notes/working-fast.md, rule 6: a green publish is not a
# listed version). A marketplace validates a version before it lists it, so this asks again for
# a while (LISTED_TRIES times, LISTED_PAUSE seconds apart; 20 times 15 s by default).
# Usage: is-listed.sh marketplace|openvsx <version>
set -uo pipefail

where="${1:?usage: is-listed.sh marketplace|openvsx <version>}"
version="${2:?usage: is-listed.sh marketplace|openvsx <version>}"
tries="${LISTED_TRIES:-20}"
pause="${LISTED_PAUSE:-15}"

listed() {
  case "$where" in
    marketplace)
      curl -fsS --max-time 30 -X POST 'https://marketplace.visualstudio.com/_apis/public/gallery/extensionquery' \
        -H 'Accept: application/json;api-version=7.1-preview.1' -H 'Content-Type: application/json' \
        -d '{"filters":[{"criteria":[{"filterType":7,"value":"localix.localix-code"}]}],"flags":1}' |
        jq -e --arg v "$version" '[.results[0].extensions[0].versions[]?.version] | index($v) != null' >/dev/null
      ;;
    openvsx) curl -fsS --max-time 30 -o /dev/null "https://open-vsx.org/api/localix/localix-code/$version" ;;
  esac
}

case "$where" in marketplace | openvsx) ;; *) echo "unknown marketplace: $where" >&2; exit 2 ;; esac

for ((attempt = 1; attempt <= tries; attempt += 1)); do
  if listed; then
    echo "localix.localix-code $version is listed on $where"
    exit 0
  fi
  echo "localix.localix-code $version is not on $where yet ($attempt/$tries)"
  [ "$attempt" -lt "$tries" ] && sleep "$pause"
done
echo "localix.localix-code $version is not listed on $where" >&2
exit 1
