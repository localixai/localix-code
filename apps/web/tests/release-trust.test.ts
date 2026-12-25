/**
 * What the release workflows trust (LS-SEC-6): a job that holds the lab's release key or the
 * download bucket's token, a job that builds, signs, checks or publishes a file of a localixd
 * release, and a job that attests or releases a file a person installs, runs on a machine made for
 * that job alone: GitHub's, or, for the Mac jobs named here, the lab's virtual Mac, made new for one
 * job and deleted after it. The lab's Linux runners share one host and its Docker among the jobs of
 * every repository, so neither the key nor such a file ever passes through them. No package of a
 * registry runs beside the release key: what
 * signs installs nothing, and what uploads installs the one wrangler its lockfile pins, without
 * scripts.
 */
import { describe, expect, test } from 'bun:test'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

interface Step {
  readonly name?: string
  readonly uses?: string
  readonly run?: string
  readonly env?: Record<string, string>
  readonly with?: Record<string, string | number | boolean>
}
type Machine = string | readonly string[]
interface Matrix {
  readonly runner?: readonly Machine[]
  readonly include?: readonly { readonly runner?: Machine }[]
}
interface Job {
  /** Absent for a job that calls another workflow. */
  readonly 'runs-on'?: Machine
  readonly permissions?: Record<string, string>
  readonly strategy?: { readonly matrix: Matrix }
  readonly steps?: readonly Step[]
}
interface Workflow {
  readonly name?: string
  readonly on: {
    readonly push?: { readonly tags?: readonly string[] }
    readonly workflow_run?: { readonly workflows: readonly string[] }
  }
  readonly jobs: Record<string, Job>
}

const folder = join(import.meta.dir, '..', '..', '..', '.github', 'workflows')
const workflows = new Map(
  readdirSync(folder)
    .filter((file) => file.endsWith('.yml'))
    .map((file) => [file, Bun.YAML.parse(readFileSync(join(folder, file), 'utf8')) as Workflow]),
)

function jobs(file: string): Record<string, Job> {
  const found = workflows.get(file)
  if (found === undefined) throw new Error(`no workflow ${file}`)
  return found.jobs
}
function job(file: string, name: string): Job {
  const found = jobs(file)[name]
  if (found === undefined) throw new Error(`${file} has no job ${name}`)
  return found
}

/** Each job of every workflow, under the name a failure is read by. */
const everyJob = [...workflows].flatMap(([file, { jobs: named }]) =>
  Object.entries(named).map(([name, each]) => ({ at: `${file} ${name}`, job: each })),
)
/** The jobs with a step whose commands, environment or action's inputs name `needle`. */
const jobsWith = (needle: string): typeof everyJob =>
  everyJob.filter(({ job: { steps = [] } }) =>
    steps.some((step) =>
      [step.run ?? '', ...Object.values(step.env ?? {}), ...Object.values(step.with ?? {})].some(
        (text) => String(text).includes(needle),
      ),
    ),
  )

/** The jobs that write the download bucket: by the release's upload, or by wrangler itself. */
const uploaders = [...jobsWith('release-upload.sh'), ...jobsWith('r2 object put')]

/** The machines a job runs on: its own, or each its matrix names. */
function machines({ 'runs-on': on, strategy }: Job): readonly Machine[] {
  if (on !== '${{ matrix.runner }}') return on === undefined ? [] : [on]
  const { runner = [], include = [] } = strategy?.matrix ?? {}
  return [...runner, ...include.flatMap((entry) => entry.runner ?? [])]
}
/** A file of `.github/wrangler`: the wrangler the uploads run, and its lockfile. */
const wrangler = (file: string): unknown =>
  JSON.parse(readFileSync(join(folder, '..', 'wrangler', file), 'utf8'))
/** A machine of GitHub's, by its image's exact name; a lab's runner is a list of labels. */
const hosted = /^(ubuntu|macos)-\d+(\.\d+)?(-arm)?$/

/** A Mac for one job: the lab's virtual one while the variable names it, else GitHub's. */
const MAC = "${{ vars.MAC_RUNNER || 'macos-15' }}"

/** Runs on machines of GitHub's, or on that Mac. */
function expectOwn(at: string, each: Job): void {
  const others = machines(each).filter((machine) => machine !== MAC)
  for (const machine of others) expect(String(machine), at).toMatch(hosted)
  expect(machines(each), at).not.toBeEmpty()
}

function expectHosted(at: string, each: Job): void {
  const on = machines(each)
  expect(on, at).not.toBeEmpty()
  for (const machine of on) expect(String(machine), at).toMatch(hosted)
}

describe('the machines a release passes through', () => {
  test("a job with the release key has a machine of its own, one with the bucket's token GitHub's", () => {
    // Whatever the token is used for: the site's deploy is given the one the uploads write with.
    const keys = jobsWith('secrets.LOCALIXD_RELEASE_KEY')
    const tokens = jobsWith('secrets.CLOUDFLARE_API_TOKEN')
    expect(keys.length).toBeGreaterThanOrEqual(2)
    expect(tokens).toEqual(expect.arrayContaining(uploaders))
    for (const { at, job: each } of keys) expectOwn(at, each)
    for (const { at, job: each } of tokens) expectHosted(at, each)
  })

  test("a job that attests a file or writes the GitHub release runs on GitHub's", () => {
    // The .vsix, the notes app's plugin and the design app's carry no signature a client checks:
    // what the attestation names must be what that job alone made, or was given.
    const makes = everyJob.filter(
      ({ job: { permissions = {}, steps = [] } }) =>
        permissions['contents'] === 'write' ||
        steps.some((step) => step.uses?.startsWith('actions/attest-build-provenance@')),
    )
    expect(makes.map(({ at }) => at)).toEqual(
      expect.arrayContaining(
        ['vscode', 'obsidian', 'figma'].flatMap((name) => [
          `${name}-release.yml build`,
          `${name}-release.yml release`,
        ]),
      ),
    )
    for (const { at, job: each } of makes) expectHosted(at, each)
  })

  test("a tag's release whose job no machine of GitHub's took is run again", () => {
    const waiting = [...workflows.values()].filter(
      ({ on, jobs: named }) =>
        on.push?.tags !== undefined &&
        Object.values(named).some((each) =>
          machines(each).some((name) => hosted.test(String(name))),
        ),
    )
    expect(waiting.length).toBeGreaterThanOrEqual(4)
    const watched = workflows.get('rerun-runnerless.yml')?.on.workflow_run?.workflows
    expect(new Set(watched)).toEqual(new Set(waiting.map(({ name }) => name ?? '')))
  })

  test.each([
    ['localixd-release.yml', ['check', 'sign', 'publish', 'attest', 'github']],
    ['localixd-npm.yml', ['pack', 'smoke', 'publish']],
    ['localixd-ghostty.yml', ['publish', 'attest']],
  ])("every job of %s that handles the release's files runs on GitHub's", (file, names) => {
    for (const name of names) expectHosted(`${file} ${name}`, job(file, name))
  })

  test('the Mac that signs the update, and the one that tries an install, is made for the job', () => {
    expect(machines(job('release.yml', 'update'))).toEqual([MAC])
    expect(machines(job('localixd-release.yml', 'install'))).toEqual([
      MAC,
      'ubuntu-24.04',
      'ubuntu-24.04-arm',
    ])
  })

  test.each([
    ['localixd-release.yml', 'linux'],
    ['localixd-ghostty.yml', 'build'],
  ])(
    "each Linux build of %s starts on GitHub's machine, with nothing another job left",
    (file, name) => {
      const entries = job(file, name).strategy?.matrix.include ?? []
      expect(entries.map(({ runner }) => runner)).toEqual(['ubuntu-24.04', 'ubuntu-24.04'])
    },
  )
})

describe("the Mac's signed builds", () => {
  test.each([
    ['release.yml', 'macos'],
    ['localixd-release.yml', 'darwin'],
  ])('%s runs no dependency once an Apple secret is there', (file, name) => {
    const { steps = [] } = job(file, name)
    const first = steps.findIndex((step) =>
      Object.values(step.env ?? {}).some((value) => value.includes('secrets.APPLE_')),
    )
    expect(first).toBeGreaterThan(0)
    // What builds, or installs, runs code of the packages it takes: `tauri build` the page's too.
    const builds = /\btauri build\b|\bbuild:app\b|\bbun install\b|\bcargo \w*(build|fetch)\b/
    expect(steps.slice(0, first).some((step) => builds.test(step.run ?? ''))).toBe(true)
    const after = steps.slice(first).filter((step) => builds.test(step.run ?? ''))
    expect(after.map((step) => step.name)).toEqual([])
  })
})

describe("the phone's signed build", () => {
  const { steps = [] } = job('release.yml', 'android')
  const signs = steps.findIndex((step) =>
    Object.values(step.env ?? {}).some((value) => value.includes('secrets.ANDROID_')),
  )

  test("runs on GitHub's, and its key is there only once everything is built", () => {
    expectHosted('release.yml android', job('release.yml', 'android'))
    const builds = steps.findLastIndex((step) =>
      /\btauri android\b|\bbun install\b|\bcargo\b|\bsdkmanager\b/.test(step.run ?? ''),
    )
    expect(builds).toBeGreaterThan(0)
    expect(signs).toBeGreaterThan(builds)
    // The key is one step's: no other step, and no other job, is given it.
    expect(jobsWith('secrets.ANDROID_').map(({ at }) => at)).toEqual(['release.yml android'])
    expect(steps.slice(signs + 1).every((step) => !JSON.stringify(step).includes('secrets.'))).toBe(
      true,
    )
  })

  test("the store's bundle is built by the store's channel, and never published", () => {
    const run = steps.map((step) => step.run ?? '').join('\n')
    expect(run).toContain('LOCALIX_CODE_CHANNEL=play bun run tauri android build --aab')
    expect(run).toContain('bun run tauri android build --apk')
    for (const name of ['release', 'update', 'upload'])
      expect(JSON.stringify(job('release.yml', name)), name).not.toMatch(/google-play|\.aab/)
  })
})

describe('the packages a release runs', () => {
  test('a job with the release key installs none', () => {
    const signers = jobsWith('secrets.LOCALIXD_RELEASE_KEY')
    expect(signers.length).toBeGreaterThanOrEqual(2)
    for (const { at, job: each } of signers) {
      const script = (each.steps ?? []).map((step) => step.run ?? '').join('\n')
      expect(script, at).not.toMatch(/\b(npm (install|i|ci)|npx|bun (install|add)|bunx)\b/)
    }
  })

  test("a job that writes the bucket takes wrangler from its lockfile, before the bucket's token", () => {
    expect(uploaders.length).toBeGreaterThanOrEqual(3)
    for (const { at, job: each } of uploaders) {
      const steps = each.steps ?? []
      const installs = steps.filter((step) => /\bnpm\b|\bnpx\b/.test(step.run ?? ''))
      expect(
        installs.map((step) => step.run),
        at,
      ).toEqual(['npm ci --prefix .github/wrangler --ignore-scripts --no-audit --no-fund'])
      const token = steps.findIndex((step) => step.env?.['CLOUDFLARE_API_TOKEN'] !== undefined)
      expect(steps.indexOf(installs[0] as Step), at).toBeLessThan(token)
    }
  })

  test('that lockfile names each package by its version and its hash', () => {
    const { dependencies } = wrangler('package.json') as { dependencies: Record<string, string> }
    const { packages } = wrangler('package-lock.json') as {
      packages: Record<string, { version?: string; resolved?: string; integrity?: string }>
    }
    const { '': _root, ...pinned } = packages
    expect(Object.keys(dependencies)).toEqual(['wrangler'])
    expect(pinned['node_modules/wrangler']?.version).toBe(dependencies['wrangler'])
    for (const [name, each] of Object.entries(pinned)) {
      expect(each.resolved, name).toStartWith('https://registry.npmjs.org/')
      expect(each.integrity, name).toStartWith('sha512-')
    }
  })
})
