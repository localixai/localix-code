#!/bin/sh
# Writes apps/desktop/generated/terminals.rs, the Rust types of localixd's terminals the app's
# client speaks (src/terminal/daemon/wire.rs), from the daemon's schema
# (localixd/crates/contracts/tests/fixtures/ai.localix.schema.json) through the components
# generated/terminals.openapi.json names, by flowapi's JSON Schema printer for Rust (serde); then
# the digest of those schemas the app's tests hold the file to (generated/terminals.digest), so a
# change of the daemon's types that is not generated again fails `cargo test`.
#
#   apps/desktop/scripts/gen-terminals.sh           writes both
#   apps/desktop/scripts/gen-terminals.sh --check   fails when the types differ from what it writes
#
# flowapi's command line from its tag (its npm package prints TypeScript only):
#   cargo install --git https://github.com/localixai/flowapi --tag v0.4.0 flowapi-cli --root DIR
# then FLOWAPI=DIR/bin/flowapi, or flowapi on PATH.
set -eu

here=$(cd "$(dirname "$0")/.." && pwd)
flowapi=${FLOWAPI:-flowapi}
wanted="flowapi 0.4.0"
if [ "$("$flowapi" --version 2>/dev/null)" != "$wanted" ]; then
  echo "gen-terminals: needs $wanted's command line (FLOWAPI, or flowapi on PATH); see this script's head" >&2
  exit 1
fi

out=$(mktemp)
trap 'rm -f "$out"' EXIT
# From the repository's root: the selection's references are read from where flowapi runs.
(cd "$here/../.." && "$flowapi" apps/desktop/generated/terminals.openapi.json --target rust --quiet -o "$out")

if [ "${1:-}" = "--check" ]; then
  if ! cmp -s "$out" "$here/generated/terminals.rs"; then
    echo "gen-terminals: generated/terminals.rs differs from what flowapi writes; run apps/desktop/scripts/gen-terminals.sh" >&2
    exit 1
  fi
  exit 0
fi

cp "$out" "$here/generated/terminals.rs"
(cd "$here" && LOCALIX_CODE_WRITE_DIGEST=1 cargo test --lib terminal::daemon::wire::tests::the_generated_types_are_the_schemas -- --exact >/dev/null)
echo "gen-terminals: wrote generated/terminals.rs and generated/terminals.digest"
