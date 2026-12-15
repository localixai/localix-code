/**
 * The shape of `vscode-release.yml` (LS-SEC-6): what each job may do and what each publishes. One
 * `.vsix` is built, attested and uploaded once; the two marketplaces take that file with a token
 * the run itself obtains (OIDC) and skip a version they already hold, so a re-run finishes what is
 * left; the GitHub release needs the build and the daemon, not the marketplaces; no stored token,
 * no tool taken by `npx` at its latest. And where both release workflows (this and the app's
 * `release.yml`) ask `daemon-released.sh` for their localixd: beside the build, with a bounded
 * wait, before anything is published, so a tag can be pushed together with the daemon's.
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
  readonly 'timeout-minutes'?: number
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
const workflows = join(extension, '..', '..', '..', '.github', 'workflows')
const text = readFileSync(join(workflows, 'vscode-release.yml'), 'utf8')
const workflow = Bun.YAML.parse(text) as Workflow
const app = Bun.YAML.parse(readFileSync(join(workflows, 'release.yml'), 'utf8')) as Workflow
const manifest = JSON.parse(readFileSync(join(extension, 'package.json'), 'utf8')) as {
  scripts: Record<string, string>
  devDependencies: Record<string, string>
}

function job(name: string, of: Workflow = workflow): Job {
  const found = of.jobs[name]
  if (found === undefined) throw new Error(`no job ${name}`)
  return found
}

const needs = (name: string, of: Workflow = workflow): readonly string[] =>
  [job(name, of).needs ?? []].flat()
const script = (name: string): string =>
  job(name)
    .steps.map((step) => step.run ?? '')
    .join('\n')
const index = (name: string, needle: string, of: Workflow = workflow): number =>
  job(name, of).steps.findIndex((step) => (step.run ?? '').includes(needle))

/** The minutes a job's daemon check waits: `daemon-released.sh --wait <minutes>`. */
function daemonWait(name: string, of: Workflow): number {
  const runs = job(name, of).steps.map((step) => step.run ?? '')
  const call = runs.find((run) => run.includes('daemon-released.sh'))
  const minutes = call?.match(/daemon-released\.sh --wait (\d+) localixd\/sdk\/package\.json/)?.[1]
  if (minutes === undefined) throw new Error(`${name} has no daemon check with a wait`)
  return Number(minutes)
}

/**
 * A daemon tagged at the same moment is out in about 40 to 60 minutes; the wait covers that with
 * room for a slow runner, and the job's own limit is longer than the wait.
 */
function waitsForTheDaemon(name: string, of: Workflow = workflow): void {
  const minutes = daemonWait(name, of)
  expect(minutes).toBeGreaterThanOrEqual(75)
  expect(minutes).toBeLessThanOrEqual(120)
  expect(job(name, of)['timeout-minutes']).toBeGreaterThan(minutes)
}

describe('the run', () => {
  test('starts on a vscode-v tag and reads nothing by default', () => {
    expect(workflow.on.push.tags).toEqual(['vscode-v*'])
    expect(workflow.permissions).toEqual({ contents: 'read' })
  })

  test('is five jobs: build, the daemon, one publish per marketplace, the release', () => {
    expect(Object.keys(workflow.jobs)).toEqual([
      'build',
      'daemon',
      'marketplace',
      'openvsx',
      'release',
    ])
  })

  test('every action is pinned by a full commit', () => {
    for (const [, ref] of text.matchAll(/^\s*-?\s*uses:\s*(\S+)/gm)) {
      expect(ref).toMatch(/@[0-9a-f]{40}$/)
    }
  })
})

describe('build', () => {
  test('holds the gate before it packages, and does not wait for the daemon', () => {
    // The gate is scripts/ci-passed.sh, shared with the app's release: vscode.yml passed.
    const gate = index('build', 'scripts/ci-passed.sh vscode.yml')
    const pack = index('build', 'bun run package')
    expect(gate).toBeGreaterThanOrEqual(0)
    expect(pack).toBeGreaterThan(gate)
    expect(index('build', 'daemon-released.sh')).toBe(-1)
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

describe('daemon', () => {
  test('starts with the run, beside the build, and waits a bounded time for the daemon', () => {
    expect(needs('daemon')).toEqual([])
    waitsForTheDaemon('daemon')
  })

  test('only reads: no environment, no token beyond reading the tree', () => {
    expect(job('daemon').environment).toBeUndefined()
    expect(job('daemon').permissions).toEqual({ contents: 'read' })
  })
})

describe('the marketplaces', () => {
  test.each([
    ['marketplace', 'publish:marketplace'],
    ['openvsx', 'publish:openvsx'],
  ])(
    '%s publishes the built file in the publish environment with an OIDC token alone',
    (name, command) => {
      expect(needs(name).toSorted()).toEqual(['build', 'daemon'])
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
  test('needs the build and the daemon alone: a marketplace that refuses does not hold it', () => {
    expect(needs('release').toSorted()).toEqual(['build', 'daemon'])
    expect(job('release').if).toBeUndefined()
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

describe('the app’s release.yml', () => {
  test('its gate does not wait for the daemon, so the Mac build starts beside it', () => {
    expect(index('gate', 'daemon-released.sh', app)).toBe(-1)
    expect(index('gate', 'scripts/ci-passed.sh ci.yml', app)).toBeGreaterThanOrEqual(0)
    expect(needs('macos', app)).toEqual(['gate'])
  })

  test('the job that publishes waits for the daemon before it attests, uploads or marks Latest', () => {
    waitsForTheDaemon('release', app)
    const steps = job('release', app).steps
    const daemon = index('release', 'daemon-released.sh', app)
    const first = steps.findIndex(
      (step) =>
        step.uses?.startsWith('actions/attest-build-provenance@') === true ||
        (step.run ?? '').includes('gh release'),
    )
    expect(daemon).toBeGreaterThanOrEqual(0)
    expect(first).toBeGreaterThan(daemon)
  })
})
