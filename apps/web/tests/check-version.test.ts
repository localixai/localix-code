/**
 * The app's one version, held before a tag (`apps/web/scripts/check-version.sh`, LS-GATE-1): the
 * tree as it is passes, and a lock left behind by a raise of the app or of localixd's Rust SDK is
 * named here, and not by the release's `cargo fetch --locked` once the tag is out.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

import app from '../package.json'

const root = join(import.meta.dir, '../../..')
const SCRIPT = 'apps/web/scripts/check-version.sh'
const LOCK = 'apps/web/src-tauri/Cargo.lock'
/** What the script reads of the tree. */
const READ = [
  SCRIPT,
  LOCK,
  'apps/web/package.json',
  'apps/web/src-tauri/tauri.conf.json',
  'apps/web/src-tauri/Cargo.toml',
  'localixd/sdk-rust/Cargo.toml',
]

function check(tree: string): { code: number; out: string; said: string } {
  const run = Bun.spawnSync([join(tree, SCRIPT)])
  return { code: run.exitCode, out: run.stdout.toString(), said: run.stderr.toString() }
}

test('the tree holds one version, its lock too', () => {
  expect(check(root)).toEqual({ code: 0, out: `${app.version}\n`, said: '' })
})

describe('a lock left behind', () => {
  let tree = ''
  beforeAll(() => {
    tree = mkdtempSync(join(tmpdir(), 'check-version-'))
    for (const file of READ) {
      mkdirSync(dirname(join(tree, file)), { recursive: true })
      cpSync(join(root, file), join(tree, file))
    }
  })
  afterAll(() => {
    rmSync(tree, { recursive: true, force: true })
  })

  test.each(['localix-code', 'localixd-sdk'])('of %s is refused, by its name', (name) => {
    const lock = readFileSync(join(root, LOCK), 'utf8')
    const former = lock.replace(
      new RegExp(`(name = "${name}"\nversion = ")[^"]+`),
      (_, before: string) => `${before}0.0.1`,
    )
    expect(former).not.toBe(lock)
    writeFileSync(join(tree, LOCK), former)
    const { code, said } = check(tree)
    expect(code).toBe(1)
    expect(said).toContain(`${name} 0.0.1`)
  })
})
