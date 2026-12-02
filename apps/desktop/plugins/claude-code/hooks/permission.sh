#!/bin/sh
# The PermissionRequest hook of Claude Code. In a terminal of Localix Code (`LLXCODE_BIN`
# names the folder of the app's own program) the app decides: `llxcode hook permission` reads the
# request on stdin and prints the decision, or `{}` to leave it to Claude Code's own dialog.
# Anywhere else the hook prints `{}`. It always exits 0: a failing or older app must never deny a
# call by its exit code (2 is a refusal to Claude Code), so its failure is passed over silently.
program="${LLXCODE_BIN:+$LLXCODE_BIN/llxcode}"
if [ -n "$program" ] && [ -f "$program" ] && [ -x "$program" ]; then
  "$program" hook permission || exit 0
  exit 0
fi
printf '{}\n'
exit 0
