/**
 * The shape of `figma-release.yml` (LS-SEC-6): its own tag, on main and naming the version; one
 * archive, attested; one job alone writes, and Latest stays the app's. And the version is one
 * wherever a person meets it: the package, the CHANGELOG, the links of the docs.
 */
import { expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import pkg from '../package.json'

interface Job {
  readonly needs?: readonly string[]
  readonly permissions: Record<string, string>
  readonly steps: readonly { readonly uses?: string; readonly run?: string }[]
}
interface Workflow {
  readonly on: { readonly push: { readonly tags: readonly string[] } }
  readonly jobs: Record<'build' | 'release', Job>
}

const root = join(import.meta.dir, '..', '..', '..')
const file = (path: string): string => readFileSync(join(root, path), 'utf8')
const text = file('.github/workflows/figma-release.yml')
const { on, jobs } = Bun.YAML.parse(text) as Workflow
const script = (job: Job): string => job.steps.map((step) => step.run ?? '').join('\n')

test('its own tag starts it, on main and naming the version', () => {
  expect(on.push.tags).toEqual(['figma-v[0-9]+.[0-9]+.[0-9]+'])
  expect(script(jobs.build)).toContain('git merge-base --is-ancestor "$GITHUB_SHA" origin/main')
  expect(script(jobs.build)).toContain('test "figma-v$version" = "$GITHUB_REF_NAME"')
})

test('one job alone writes, once the build is done, and Latest stays the app’s', () => {
  expect(jobs.release.needs).toEqual(['build'])
  const writers = Object.entries(jobs).filter(([, job]) => job.permissions['contents'] === 'write')
  expect(writers.map(([name]) => name)).toEqual(['release'])
  expect(script(jobs.release).match(/--latest=false/g)).toHaveLength(2)
  expect(text).not.toContain('secrets.')
})

test('every action is pinned by a full commit', () => {
  const used = Object.values(jobs).flatMap(({ steps }) => steps.flatMap(({ uses }) => uses ?? []))
  expect(used.length).toBeGreaterThan(0)
  for (const action of used) expect(action).toMatch(/@[0-9a-f]{40}$/)
})

test('the docs lead to this version’s archive, and the CHANGELOG has its section', () => {
  const release = `https://github.com/localixai/localix-code/releases`
  const page = file('site/content/docs/figma.md')
  expect(page).toContain(`${release}/download/figma-v${pkg.version}/localix-code-figma.zip`)
  expect(page).toContain(`${release}/tag/figma-v${pkg.version}`)
  expect(page.match(/figma-v\d+\.\d+\.\d+/g)?.every((tag) => tag === `figma-v${pkg.version}`)).toBe(
    true,
  )
  expect(file('apps/figma/CHANGELOG.md')).toContain(`## [${pkg.version}]`)
})
