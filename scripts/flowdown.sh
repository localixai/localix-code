#!/bin/sh
# Builds the chat's Markdown (src/acp/flowdown.js and flowdown.css) from the published
# @localix-ai/flowdown at the version below: its framework-free renderer and its highlighter as
# one script the chat's page runs by its hash, and its sheet. Run it to move to another version,
# then `cargo test acp::` names the page's new hash.
set -eu
version=0.10.0
cd "$(dirname "$0")/.."
out=$PWD/src/acp
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
cd "$work"
printf '{"dependencies":{"@localix-ai/flowdown":"%s"}}\n' "$version" > package.json
cat > entry.js <<'JS'
import { mount } from '@localix-ai/flowdown/dom'
import { highlight } from '@localix-ai/flowdown/highlight'
window.Flowdown = { mount, highlight }
JS
bun install --silent
bun build entry.js --format=iife --minify --outfile=flowdown.js
{ printf '/* @localix-ai/flowdown %s (MIT), built by scripts/flowdown.sh. */\n' "$version"; cat flowdown.js; } > "$out/flowdown.js"
{ printf '/* @localix-ai/flowdown %s (MIT), built by scripts/flowdown.sh. */\n' "$version"; cat node_modules/@localix-ai/flowdown/dist/styles.css; } > "$out/flowdown.css"
