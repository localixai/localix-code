#!/bin/bash
# Makes a localixd home for the end-to-end run's chat, in the folder given: its one agent is the
# stand-in beside this script (agent.mjs, a written turn, no model), named Claude Code, and it is
# the default (what it is told of the window's tools goes to window.log there); every agent of the registry is hidden, nothing is installed, nothing is asked of an
# agent ahead of a session. The registry kept by the person's localixd is copied in, so nothing
# is fetched but Claude Code's icon, by the address the registry gives it.
#   e2e/agent/home.sh DIR
set -euo pipefail
home=$1
here=$(cd "$(dirname "$0")" && pwd)
node=$(command -v node) || { echo "home.sh: node is not on PATH" >&2; exit 1; }
mkdir -p "$home"
cache=$HOME/.localixd/registry.cache.json
[ -f "$cache" ] && cp "$cache" "$home/"
printf '[harnesses]\nadapters = false\nlearn = false\n' > "$home/daemon.toml"

# The icon is drawn beside the agent's name; without it the agent has no mark.
icon=$home/claude.svg
url=$(grep -o 'https://[^"]*/claude-acp\.svg' "$home/registry.cache.json" 2>/dev/null | head -1 || true)
if [ -z "$url" ] || ! curl -fsS --max-time 10 -o "$icon" "$url"; then rm -f "$icon"; fi

python3 -I - "$home" "$node" "$here/agent.mjs" "$icon" <<'EOF'
import json, os, sys
home, node, agent, svg_file = sys.argv[1:5]
quote = "'" * 3
ids, icon = [], ''
cache = os.path.join(home, 'registry.cache.json')
def walk(x):
    if isinstance(x, dict):
        if 'id' in x and 'distribution' in x:
            yield x['id']
        for v in x.values():
            yield from walk(v)
    elif isinstance(x, list):
        for v in x:
            yield from walk(v)
if os.path.exists(cache):
    ids = sorted(set(walk(json.load(open(cache)))))
if os.path.exists(svg_file):
    svg = open(svg_file).read()
    if svg.lstrip().startswith('<svg') and len(svg) < 16384 and quote not in svg:
        icon = svg.replace('\n', ' ')
lines = ['default = "claude-code"', '', '[[harness]]', 'id = "claude-code"', 'name = "Claude Code"']
if icon:
    lines.append(f'icon = {quote}{icon}{quote}')
lines.append(f'argv = [{json.dumps(node)}, {json.dumps(agent)}, {json.dumps(os.path.join(home, "window.log"))}]')
for one in ids:
    lines += ['', '[[harness]]', f'id = "{one}"', 'disabled = true']
open(os.path.join(home, 'harnesses.toml'), 'w').write('\n'.join(lines) + '\n')
EOF
