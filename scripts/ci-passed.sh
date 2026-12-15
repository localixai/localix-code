#!/usr/bin/env bash
# Whether a workflow of this repository passed on the tree a release is built from: its run on the
# last commit up to <commit> that changed one of the workflow's `paths` (read from the workflow
# itself), so a tag on a commit that changed none of them takes the result of the commit before.
# A run still going is waited for. The gate of the release workflows (release.yml,
# vscode-release.yml), which never run a check twice.
# Usage: scripts/ci-passed.sh <workflow file> <commit>, from the repository's root, with the whole
# history checked out and GH_TOKEN and GH_REPO set for gh.
set -euo pipefail

workflow="${1:?usage: ci-passed.sh <workflow.yml> <commit>}"
commit="${2:?usage: ci-passed.sh <workflow.yml> <commit>}"

# The entries under `on.push.paths`, as glob pathspecs; comments between them are skipped.
paths=$(awk '/^    paths:/ { on = 1; next } on && /^      - / { sub(/^      - /, ""); print ":(glob)" $0; next } on && !/^      #/ { on = 0 }' ".github/workflows/$workflow" | tr -d "'")
[ -n "$paths" ] || { echo "no paths read from $workflow" >&2; exit 1; }
# shellcheck disable=SC2086 # the glob pathspecs are meant to split
checked=$(git log -1 --format=%H "$commit" -- $paths)
[ -n "$checked" ] || { echo "no commit up to $commit changed a path of $workflow" >&2; exit 1; }
echo "$workflow checks the tree as of $checked"
run_id=$(gh run list --workflow "$workflow" --commit "$checked" --event push --limit 1 --json databaseId --jq '.[0].databaseId // empty')
[ -n "$run_id" ] || { echo "$workflow never ran on $checked: push it to main first" >&2; exit 1; }
gh run watch "$run_id" --exit-status >/dev/null || { echo "$workflow failed on $checked" >&2; exit 1; }
echo "$workflow passed on $checked"
