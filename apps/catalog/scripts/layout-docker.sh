#!/bin/sh
# The layout tests as CI runs them (TERM-119): in Playwright's image pinned by digest, the one
# `.github/workflows/vscode.yml` uses, so the browser and fonts are CI's and a picture compares
# with its baseline. The working tree goes in as git sees it (tracked and new, never ignored: no
# node_modules, no target), so what is not committed yet is tested too. Arguments go to
# Playwright (`--update-snapshots` writes baselines; review them before committing).
#
#   apps/catalog/scripts/layout-docker.sh [playwright arguments]
set -eu
image=mcr.microsoft.com/playwright@sha256:34fd38488e4367bb217f88795119f8f07eb2822ee8684d7f24d3430945319bbe
root=$(git -C "$(dirname "$0")" rev-parse --show-toplevel)
bun=$(sed -n 's/.*"packageManager": "bun@\([^"]*\)".*/\1/p' "$root/package.json")
out="$root/apps/catalog/test-results"
rm -rf "$out" && mkdir -p "$out"
cd "$root"
# The daemon's Rust stays out; its SDK, a member of the workspace, goes in.
{
  git ls-files -z --cached --others --exclude-standard -- . ':!localixd' ':!target'
  git ls-files -z --cached --others --exclude-standard -- localixd/sdk ':!localixd/sdk/node_modules'
} | COPYFILE_DISABLE=1 xargs -0 tar --no-xattrs --no-mac-metadata -cf - |
  docker run --rm -i --platform linux/amd64 --ipc=host -e CI=true \
    -v localix-code-layout-bun:/root/.bun-global \
    -v "$root/apps/catalog/tests:/snapshots" \
    -v "$out:/out" \
    "$image" bash -c "
      set -e
      mkdir -p /work && cd /work && tar -xf - 2>/dev/null
      # The root's prepare step installs the git hooks, so the copy must be a repository.
      git init -q .
      # Bun at the workspace's version, from npm (the image has Node and no unzip), kept in a
      # volume between runs.
      export PATH=/root/.bun-global/bin:\$PATH
      [ \"\$(bun --version 2>/dev/null)\" = '$bun' ] ||
        npm install -g --allow-scripts=bun --prefix /root/.bun-global bun@$bun >/dev/null 2>&1
      bun install --frozen-lockfile >/dev/null
      status=0
      (cd apps/catalog && bunx playwright test $*) || status=\$?
      cp -a apps/catalog/test-results/. /out/ 2>/dev/null || true
      find apps/catalog/tests -name '*-snapshots' -type d -exec cp -a {} /snapshots/ \; 2>/dev/null || true
      exit \$status
    "
