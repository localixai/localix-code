#!/bin/bash
# The checks of the code that is macOS's, run at a Mac: the lab runs no macOS in CI, so this is
# what CI's Linux job cannot see. Run it before a push that touches the app, and before a release.
#   scripts/check-macos.sh
# The versions agree, the scripts pass shellcheck, then fmt, clippy and every test on macOS, the
# plugin's and the UI's bun tests, the React WebViews' typecheck, tests and bundle check, cargo
# deny, and last the app bundled from a debug build with its ad hoc signature verified. Stops at the
# first failure; bun, cargo-deny and the shell linter must be on PATH.
set -euo pipefail
cd "$(dirname "$0")/.."

say() { printf '\n== %s\n' "$*"; }
for tool in bun shellcheck cargo-deny; do
  command -v "$tool" > /dev/null || { echo "check-macos: $tool is not on PATH" >&2; exit 1; }
done

say versions
scripts/check-versions.sh
say shellcheck
shellcheck install.sh scripts/*.sh plugins/claude-code/bin/llxcode
say fmt
cargo fmt --check
say clippy
cargo clippy --locked --all-targets -- -D warnings
say test
cargo test --locked
say "bun tests"
bun test src/browser src/editor plugins/claude-code/hooks
say "React WebViews and their generated bundles"
(cd scripts/ui && bun install --frozen-lockfile && bun run typecheck && bun test && bun run build --check)
say deny
cargo deny --locked check
say "the app bundles and its signature holds (ad hoc, nothing is notarized)"
cargo build --locked
app=$(scripts/bundle-macos.sh target/debug/llxcode target/smoke)
codesign --verify --deep --strict --verbose=2 "$app"
lipo -archs "$app/Contents/MacOS/llxcode"
echo "check-macos: passed"
