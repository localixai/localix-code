/**
 * The shape of `obsidian-release.yml` (LS-SEC-6) and of what Obsidian's community catalogue asks:
 * the manifest at the repository's root, a tag that is its version alone, the three files in the
 * release; and that such a release waits for the daemon, writes from one job only and never takes
 * Latest from the app.
 */
import { expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import manifest from '../../../manifest.json'
import pkg from '../package.json'

interface Job {
  readonly needs?: readonly string[]
  readonly permissions: Record<string, string>
  readonly steps: readonly { readonly uses?: string; readonly run?: string }[]
}
interface Workflow {
  readonly on: { readonly push: { readonly tags: readonly string[] } }
  readonly jobs: Record<'build' | 'daemon' | 'release', Job>
}

const root = join(import.meta.dir, '..', '..', '..')
const text = readFileSync(join(root, '.github/workflows/obsidian-release.yml'), 'utf8')
const { on, jobs } = Bun.YAML.parse(text) as Workflow
const script = (job: Job): string => job.steps.map((step) => step.run ?? '').join('\n')

test('the manifest is the plugin’s, as the catalogue takes it', () => {
  expect(manifest.version).toBe(pkg.version)
  expect(manifest.version).toMatch(/^\d+\.\d+\.\d+$/)
  expect(manifest.id).not.toContain('obsidian')
  expect(manifest.isDesktopOnly).toBe(true)
  expect(manifest.description.length).toBeLessThanOrEqual(250)
  expect(manifest.description).toEndWith('.')
  const log = readFileSync(join(import.meta.dir, '../CHANGELOG.md'), 'utf8')
  expect(log).toContain(`## [${manifest.version}]`)
})

test('a bare version starts it, on main and naming the manifest’s version', () => {
  expect(on.push.tags).toEqual(['[0-9]+.[0-9]+.[0-9]+'])
  expect(script(jobs.build)).toContain('git merge-base --is-ancestor "$GITHUB_SHA" origin/main')
  expect(script(jobs.build)).toContain('test "$version" = "$GITHUB_REF_NAME"')
})

test('nothing is published before the build and the daemon, and one job alone writes', () => {
  expect(jobs.release.needs).toEqual(['build', 'daemon'])
  expect(script(jobs.daemon)).toContain('daemon-released.sh --wait 90')
  const writers = Object.entries(jobs).filter(([, job]) => job.permissions['contents'] === 'write')
  expect(writers.map(([name]) => name)).toEqual(['release'])
  expect(text).not.toContain('secrets.')
})

test('the release holds the three files and never takes Latest from the app', () => {
  const release = script(jobs.release)
  expect(release).toContain('for file in main.js manifest.json styles.css')
  expect(release.match(/gh release (create|edit)/g)).toHaveLength(2)
  expect(release.match(/--latest=false/g)).toHaveLength(2)
})

test('every action is pinned by a full commit', () => {
  const used = Object.values(jobs).flatMap(({ steps }) => steps.flatMap(({ uses }) => uses ?? []))
  expect(used.length).toBeGreaterThan(0)
  for (const action of used) expect(action).toMatch(/@[0-9a-f]{40}$/)
})
