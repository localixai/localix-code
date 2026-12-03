#!/bin/sh
# What npm will serve, taken as a stranger takes it: the packages `scripts/npm-pack.ts` wrote to
# `.npm/` are packed, installed into an empty project beside React, imported by Node, and a strict
# program that uses each is type-checked against their declarations with no `skipLibCheck`, both
# as a bundler and as Node resolves them. Run after npm-pack, before publishing.
set -eu
cd "$(dirname "$0")/.."
root=$(pwd)
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

mkdir "$work/tgz" "$work/app"
for name in contracts patch view core runtime ui; do
  (cd ".npm/$name" && npm pack --silent --pack-destination "$work/tgz" > /dev/null)
done
react=$(node -p "require('./packages/ui/package.json').dependencies.react")
types=$(node -p "require('./packages/ui/package.json').devDependencies['@types/react']")
types_dom=$(node -p "require('./packages/ui/package.json').devDependencies['@types/react-dom']")

cd "$work/app"
echo '{ "name": "smoke", "private": true, "type": "module" }' > package.json
npm install --silent --no-audit --no-fund "$work"/tgz/*.tgz "react@$react" "react-dom@$react" \
  "@types/react@$types" "@types/react-dom@$types_dom"

node --input-type=module -e "
for (const name of ['contracts', 'patch', 'view', 'core', 'runtime']) {
  const module = await import('@localix-ai/code-' + name)
  if (Object.keys(module).length === 0) throw new Error(name + ' exports nothing')
}
import.meta.resolve('@localix-ai/code-ui')
import.meta.resolve('@localix-ai/code-ui/styles.css')
"

cat > use.ts << 'EOF'
import type { HostMessage, Intent } from '@localix-ai/code-contracts'
import { applyForward } from '@localix-ai/code-patch'
import { EMPTY_STATE } from '@localix-ai/code-view'
import { init } from '@localix-ai/code-core'
import * as runtime from '@localix-ai/code-runtime'
import { App } from '@localix-ai/code-ui'
export const used = [applyForward, EMPTY_STATE, init, runtime, App] as const
export type Used = HostMessage | Intent
EOF
for resolution in bundler nodenext; do
  module=$([ "$resolution" = bundler ] && echo preserve || echo nodenext)
  cat > tsconfig.json << EOF
{
  "compilerOptions": {
    "strict": true, "noEmit": true, "skipLibCheck": false, "types": [],
    "target": "esnext", "lib": ["esnext", "dom"], "jsx": "react-jsx",
    "module": "$module", "moduleResolution": "$resolution"
  },
  "files": ["use.ts"]
}
EOF
  "$root/node_modules/.bin/tsc" -p tsconfig.json
done
echo "npm-smoke: the packed packages install, import and type-check"
