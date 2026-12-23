/**
 * The import check holds the layers (`config/layers.cjs`, `.dependency-cruiser.cjs`,
 * docs/client-architecture.md): the ui reaches the daemon only by an intent, so it imports no
 * runtime, and no app imports another. Each is shown by a file put in its place for the length of
 * one run of the workspace's own check, which must refuse it by the rule that names that edge. A
 * check is trusted only once it has been seen to catch what it is for.
 */
import { expect, test } from 'bun:test'
import { rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

const ROOT = resolve(import.meta.dir, '../../..')

/** The rules the import check names for `text` placed at `at` (from the root), for one run. */
function refused(at: string, text: string): string[] {
  const path = join(ROOT, at)
  writeFileSync(path, text)
  try {
    // Through bun, as `bun run check:layers` runs it: the machine's node may be one it refuses.
    const cruise = join(ROOT, 'node_modules/.bin/depcruise')
    const ran = Bun.spawnSync(['bun', cruise, '--config', '.dependency-cruiser.cjs', at], {
      cwd: ROOT,
    })
    const out = new TextDecoder().decode(ran.stdout) + new TextDecoder().decode(ran.stderr)
    return [...new Set([...out.matchAll(/error ([\w-]+):/g)].map((match) => match[1] ?? ''))]
  } finally {
    rmSync(path, { force: true })
  }
}

test('the ui importing the runtime is refused, by name and by path', () => {
  // By name it does not even resolve: the ui's manifest does not list the runtime.
  const byName = refused(
    `packages/ui/src/layer-probe-${process.pid}.ts`,
    "export { createPageClient } from '@localix-code/runtime'\n",
  )
  expect(byName).toEqual(['not-to-unresolvable'])
  const byPath = refused(
    `packages/ui/src/layer-probe-${process.pid}.ts`,
    "export * from '../../runtime/src/index.ts'\n",
  )
  expect(byPath).toEqual(['LS-ARCH-2-ui'])
})

test('an app importing another app is refused', () => {
  const rules = refused(
    `apps/chrome/src/layer-probe-${process.pid}.ts`,
    "export * from '../../web/src/host/account-config.ts'\n",
  )
  expect(rules).toEqual(['LS-ARCH-2-chrome'])
})

test('an import the layers allow passes', () => {
  const rules = refused(
    `packages/ui/src/layer-probe-${process.pid}.ts`,
    "export type { ViewId } from '@localix-code/contracts'\n",
  )
  expect(rules).toEqual([])
})

test('a shipped page taking the fixtures is refused, its dev page is not', () => {
  const shipped = refused(
    `apps/vscode/page/src/layer-probe-${process.pid}.ts`,
    "export { story } from '@localix-code/fixtures'\n",
  )
  expect(shipped).toEqual(['TERM-119-fixtures-not-in-product'])
  const dev = refused(
    `apps/vscode/page/src/dev/layer-probe-${process.pid}.ts`,
    "export { story } from '@localix-code/fixtures'\n",
  )
  expect(dev).toEqual([])
})
