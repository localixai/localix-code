/**
 * The shape of `vscode-release.yml` (LS-SEC-6): what each job may do and what each publishes. One
 * `.vsix` is built, attested and uploaded once; the two marketplaces take that file with a token
 * the run itself obtains (OIDC) and skip a version they already hold, so a re-run finishes what is
 * left; the GitHub release is the last step; no stored token, no tool taken by `npx` at its latest.
 */
import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

interface Step {
  readonly name?: string
  readonly uses?: string
  readonly run?: string
}
interface Job {
  readonly needs?: string | readonly string[]
  readonly if?: string
  readonly environment?: string
  readonly permissions?: Record<string, string>
  readonly steps: readonly Step[]
}
interface Workflow {
  readonly on: { readonly push: { readonly tags: readonly string[] } }
  readonly permissions: Record<string, string>
  readonly jobs: Record<string, Job>
}

const extension = join(import.meta.dir, '..')
const text = readFileSync(
  join(extension, '..', '..', '..', '.github', 'workflows', 'vscode-release.yml'),
  'utf8',
)
const workflow = Bun.YAML.parse(text) as Workflow
const manifest = JSON.parse(readFileSync(join(extension, 'package.json'), 'utf8')) as {
  scripts: Record<string, string>
  devDependencies: Record<string, string>
}

function job(name: string): Job {
  const found = workflow.jobs[name]
  if (found === undefined) throw new Error(`no job ${name}`)
  return found
}

const needs = (name: string): readonly string[] => [job(name).needs ?? []].flat()
const script = (name: string): string =>
  job(name)
    .steps.map((step) => step.run ?? '')
    .join('\n')
const index = (name: string, needle: string): number =>
  job(name).steps.findIndex((step) => (step.run ?? '').includes(needle))

describe('the run', () => {
  test('starts on a vscode-v tag and reads nothing by default', () => {
    expect(workflow.on.push.tags).toEqual(['vscode-v*'])
    expect(workflow.permissions).toEqual({ contents: 'read' })
  })

  test('is four jobs: build, one publish per marketplace, the release', () => {
    expect(Object.keys(workflow.jobs)).toEqual(['build', 'marketplace', 'openvsx', 'release'])
  })

  test('every action is pinned by a full commit', () => {
    for (const [, ref] of text.matchAll(/^\s*-?\s*uses:\s*(\S+)/gm)) {
      expect(ref).toMatch(/@[0-9a-f]{40}$/)
    }
  })
})

describe('build', () => {
  test('holds the gate, then the daemon check, before it packages', () => {
    // The gate is scripts/ci-passed.sh, shared with the app's release: vscode.yml passed.
    const gate = index('build', 'scripts/ci-passed.sh vscode.yml')
    const daemon = index('build', 'daemon-released.sh')
    const pack = index('build', 'bun run package')
    expect(gate).toBeGreaterThanOrEqual(0)
    expect(daemon).toBeGreaterThan(gate)
    expect(pack).toBeGreaterThan(daemon)
  })

  test('signs the file and writes nothing: no release, no environment', () => {
    expect(job('build').environment).toBeUndefined()
    expect(job('build').permissions).toEqual({
      contents: 'read',
      actions: 'read',
      'id-token': 'write',
      attestations: 'write',
    })
  })

  test('attests the staged file and uploads it with the notes, failing if either is missing', () => {
    const uses = job('build').steps.map((step) => step.uses ?? '')
    const attest = uses.findIndex((use) => use.startsWith('actions/attest-build-provenance@'))
    const upload = uses.findIndex((use) => use.startsWith('actions/upload-artifact@'))
    expect(attest).toBeGreaterThanOrEqual(0)
    expect(upload).toBeGreaterThan(attest)
    expect(text).toContain('if-no-files-found: error')
  })
})

describe('the marketplaces', () => {
  test.each([
    ['marketplace', 'publish:marketplace'],
    ['openvsx', 'publish:openvsx'],
  ])(
    '%s publishes the built file in the publish environment with an OIDC token alone',
    (name, command) => {
      expect(needs(name)).toEqual(['build'])
      expect(job(name).environment).toBe('publish')
      expect(job(name).permissions).toEqual({ contents: 'read', 'id-token': 'write' })
      expect(script(name)).toContain(`bun run --cwd apps/vscode/extension ${command} `)
      expect(script(name)).toContain('is-listed.sh')
      expect(index(name, command)).toBeLessThan(index(name, 'is-listed.sh'))
      expect(
        job(name).steps.some((step) => step.uses?.startsWith('actions/download-artifact@')),
      ).toBe(true)
    },
  )

  test('the scripts they run take a token the run obtains and skip a version already there', () => {
    expect(manifest.scripts['publish:marketplace']).toBe(
      'vsce publish --oidc --skip-duplicate --packagePath',
    )
    expect(manifest.scripts['publish:openvsx']).toBe(
      'ovsx publish --trusted-publishing --skip-duplicate --packagePath',
    )
  })

  test('install what the lockfile pins, with no install script run beside a publishing token', () => {
    for (const name of ['marketplace', 'openvsx']) {
      expect(script(name)).toContain('bun install --frozen-lockfile --ignore-scripts')
    }
  })

  test('Open VSX runs only where the repository variable OPENVSX_ENABLED is true', () => {
    expect(job('openvsx').if).toContain("vars.OPENVSX_ENABLED == 'true'")
    expect(job('marketplace').if).toBeUndefined()
  })

  test('both CLIs are devDependencies at an exact version, run from the lockfile, never npx', () => {
    for (const tool of ['@vscode/vsce', 'ovsx']) {
      expect(manifest.devDependencies[tool]).toMatch(/^\d+\.\d+\.\d+$/)
    }
    expect(text).not.toMatch(/\bnpx\b|\bbunx\b/)
  })

  test('no stored token is read', () => {
    expect(text).not.toMatch(/VSCE_PAT|OVSX_PAT|secrets\.(?!GITHUB_TOKEN)/)
  })
})

describe('release', () => {
  test('is last, after the marketplaces, and runs when Open VSX is switched off', () => {
    expect(needs('release').toSorted()).toEqual(['build', 'marketplace', 'openvsx'])
    const when = job('release').if ?? ''
    expect(when).toContain("needs.marketplace.result == 'success'")
    expect(when).toContain("needs.openvsx.result == 'skipped'")
    expect(when).toContain("needs.openvsx.result == 'success'")
  })

  test('is the only writer, and never the latest release', () => {
    expect(job('release').permissions).toEqual({ contents: 'write' })
    expect(script('release')).toContain('--latest=false')
  })

  test('can be run again: it edits a release that exists and keeps the asset already there', () => {
    expect(script('release')).toContain('gh release view')
    expect(script('release')).toContain('gh release edit')
    expect(script('release')).toContain('gh release create')
    expect(script('release')).not.toContain('--clobber')
  })
})
