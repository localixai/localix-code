/**
 * The shape of `chrome-release.yml` (LS-SEC-6): a tag of the extension's version on main, nothing
 * sent before the build and the daemon, one job alone with the store's identity, no stored secret.
 * And the package it sends: the built manifest without the unpacked extension's key.
 */
import { expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { storeManifest } from '../scripts/package.ts'
import { manifestOf } from '../src/manifest.ts'

interface Job {
  readonly needs?: readonly string[]
  readonly environment?: string
  readonly permissions: Record<string, string>
  readonly steps: readonly { readonly uses?: string; readonly run?: string }[]
}
interface Workflow {
  readonly on: { readonly push: { readonly tags: readonly string[] } }
  readonly jobs: Record<'build' | 'daemon' | 'store', Job>
}

const file = join(import.meta.dir, '../../../.github/workflows/chrome-release.yml')
const text = readFileSync(file, 'utf8')
const { on, jobs } = Bun.YAML.parse(text) as Workflow
const script = (job: Job): string => job.steps.map((step) => step.run ?? '').join('\n')

test('a chrome-v tag starts it, on main and naming the extension’s version', () => {
  expect(on.push.tags).toEqual(['chrome-v*'])
  expect(script(jobs.build)).toContain('git merge-base --is-ancestor "$GITHUB_SHA" origin/main')
  expect(script(jobs.build)).toContain('test "chrome-v$version" = "$GITHUB_REF_NAME"')
})

test('nothing is sent before the build and the daemon, and one job alone may send', () => {
  expect(jobs.store.needs).toEqual(['build', 'daemon'])
  expect(script(jobs.daemon)).toContain('daemon-released.sh --wait 90')
  expect(jobs.store.environment).toBe('chrome-store')
  expect(jobs.build.environment).toBeUndefined()
  expect(script(jobs.store)).not.toContain('bun install')
  expect(text).not.toContain('secrets.')
})

test('every action is pinned by a full commit', () => {
  const used = Object.values(jobs).flatMap(({ steps }) => steps.flatMap(({ uses }) => uses ?? []))
  expect(used.length).toBeGreaterThan(0)
  for (const action of used) expect(action).toMatch(/@[0-9a-f]{40}$/)
})

test('the store’s manifest is the built one without its key', () => {
  const built = manifestOf('1.2.3')
  const sent = storeManifest(built)
  expect(sent).not.toHaveProperty('key')
  expect({ ...sent, key: built.key }).toEqual(built)
})
