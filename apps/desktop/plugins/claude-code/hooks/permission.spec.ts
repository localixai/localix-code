//! The PermissionRequest hook (`permission.sh`) and its place in `hooks.json`: in a terminal of
//! the app its program decides, anywhere else the hook says nothing and Claude Code asks as it
//! always does. Run by `bun test`, on the machine's own `sh`.

import { expect, test } from 'bun:test'
import { chmodSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const HOOK = join(import.meta.dir, 'permission.sh')

/** The hook run as Claude Code runs it, with `vars` as its whole environment and `input` on
 * stdin: what it printed and how it exited. */
function permission(vars: Record<string, string>, input = '{"tool_name":"Bash"}') {
  const ran = Bun.spawnSync(['sh', HOOK], { env: { PATH: '/usr/bin:/bin', ...vars }, stdin: Buffer.from(input) })
  return { stdout: ran.stdout.toString(), exitCode: ran.exitCode }
}

/** A folder holding a stand-in `llxcode` whose body is `script`. */
function app(script: string) {
  const bin = mkdtempSync(join(tmpdir(), 'llxcode-hook-'))
  writeFileSync(join(bin, 'llxcode'), `#!/bin/sh\n${script}\n`)
  chmodSync(join(bin, 'llxcode'), 0o755)
  return bin
}

test('outside a terminal of the app the hook decides nothing', () => {
  expect(permission({})).toEqual({ stdout: '{}\n', exitCode: 0 })
  // A folder without the program, or with one that cannot run, is the same.
  const bin = mkdtempSync(join(tmpdir(), 'llxcode-hook-'))
  expect(permission({ LLXCODE_BIN: bin })).toEqual({ stdout: '{}\n', exitCode: 0 })
  writeFileSync(join(bin, 'llxcode'), 'not a program')
  expect(permission({ LLXCODE_BIN: bin })).toEqual({ stdout: '{}\n', exitCode: 0 })
})

test("in a terminal of the app its program is handed the request and its answer is the hook's", () => {
  const bin = app('printf \'%s|\' "$@"; cat')
  expect(permission({ LLXCODE_BIN: bin }, '{"tool_name":"Edit"}')).toEqual({
    stdout: 'hook|permission|{"tool_name":"Edit"}',
    exitCode: 0,
  })
})

test('an app that fails or is too old for the hook never denies the call by its exit code', () => {
  // An older app answers an unknown command with 3; 2 would be a refusal to Claude Code.
  for (const code of [2, 3]) {
    expect(permission({ LLXCODE_BIN: app(`echo "no command" >&2; exit ${code}`) })).toEqual({ stdout: '', exitCode: 0 })
  }
})

test('hooks.json runs the hook beside the module, for as long as the person takes to answer', () => {
  const hooks = JSON.parse(readFileSync(join(import.meta.dir, 'hooks.json'), 'utf8'))
  expect(hooks.modules).toEqual(['./register.tsx'])
  expect(hooks.hooks.PermissionRequest).toEqual([
    { hooks: [{ type: 'command', command: 'sh "${CLAUDE_PLUGIN_ROOT}/hooks/permission.sh"', timeout: 600 }] },
  ])
})
