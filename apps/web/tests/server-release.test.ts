/**
 * The shape of `server-release.yml` and of the Web's image (LS-SEC-6): a `server-v<version>` tag
 * on main, whose tree the server's CI and the workspace's CI passed, builds the relay's image and
 * the Web's for linux/amd64 and pushes each to GHCR under the version and the commit, with a
 * build provenance attestation; run by hand it builds both and pushes nothing. Only the job that
 * pushes may write packages. The Web's image serves `dist-app` as an unprivileged user on 8080.
 */
import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

interface Step {
  readonly name?: string
  readonly uses?: string
  readonly if?: string
  readonly run?: string
  readonly with?: Record<string, string | boolean>
}
interface Job {
  readonly needs?: string | readonly string[]
  readonly if?: string
  readonly 'runs-on': string | readonly string[]
  readonly permissions?: Record<string, string>
  readonly strategy?: { readonly matrix: { readonly include: readonly Record<string, string>[] } }
  readonly steps: readonly Step[]
}
interface Workflow {
  readonly on: {
    readonly push: { readonly tags?: readonly string[]; readonly paths?: readonly string[] }
    readonly workflow_dispatch?: unknown
  }
  readonly permissions: Record<string, string>
  readonly jobs: Record<string, Job>
}

const root = join(import.meta.dir, '..', '..', '..')
const read = (path: string): string => readFileSync(join(root, path), 'utf8')
const text = read('.github/workflows/server-release.yml')
const workflow = Bun.YAML.parse(text) as Workflow

function job(name: string): Job {
  const found = workflow.jobs[name]
  if (found === undefined) throw new Error(`no job ${name}`)
  return found
}
const script = (name: string): string =>
  job(name)
    .steps.map((step) => step.run ?? '')
    .join('\n')
const at = (name: string, needle: string): number =>
  job(name).steps.findIndex((step) => (step.run ?? '').includes(needle))

describe('the run', () => {
  test('starts on a server-v tag or by hand, and reads nothing by default', () => {
    expect(workflow.on.push.tags).toEqual(['server-v[0-9]*'])
    expect(workflow.on.workflow_dispatch).toBeDefined()
    expect(workflow.permissions).toEqual({ contents: 'read' })
    expect(Object.keys(workflow.jobs)).toEqual(['gate', 'images'])
  })

  test('every action is pinned by a full commit, and no checkout keeps its credentials', () => {
    for (const [, ref] of text.matchAll(/^\s*-?\s*uses:\s*(\S+)/gm)) {
      expect(ref).toMatch(/@[0-9a-f]{40}$/)
    }
    for (const steps of Object.values(workflow.jobs).map((each) => each.steps)) {
      for (const step of steps.filter((each) => each.uses?.startsWith('actions/checkout@'))) {
        expect(step.with?.['persist-credentials']).toBe(false)
      }
    }
  })
})

describe('gate', () => {
  test('runs for a tag only, and only reads', () => {
    expect(job('gate').if).toBe("github.ref_type == 'tag'")
    expect(job('gate').permissions).toEqual({ contents: 'read' })
  })

  test('the tag is on main and names the server version; no check runs in the release', () => {
    const gate = script('gate')
    expect(gate).toContain('git merge-base --is-ancestor "$GITHUB_SHA" origin/main')
    expect(gate).toContain('server/Cargo.toml')
    // The checks are the person's own before the tag: the release waits for none and runs none.
    expect(gate).not.toContain('scripts/check')
    expect(Object.keys(workflow.jobs)).toEqual(['gate', 'images'])
  })
})

describe('images', () => {
  test('waits for the gate, which a run by hand skips', () => {
    expect(job('images').needs).toBe('gate')
    expect(job('images').if).toContain("needs.gate.result != 'failure'")
  })

  test("builds on GitHub's machine, whose Docker and layers no other job has touched", () => {
    expect(job('images')['runs-on']).toBe('ubuntu-24.04')
  })

  test('alone may write packages, and signs what it pushed', () => {
    expect(job('images').permissions).toEqual({
      contents: 'read',
      packages: 'write',
      'id-token': 'write',
      attestations: 'write',
    })
  })

  test('builds the unified code-server, and the Web as their GHCR images, for linux/amd64', () => {
    const images = job('images').strategy?.matrix.include.map((each) => each['image'])
    expect(images).toEqual([
      'ghcr.io/localixai/localix-code-server',
      'ghcr.io/localixai/localix-code-web',
    ])
    expect(script('images')).toContain('--platform linux/amd64')
  })

  test('builds the Web from the lockfile with the pinned Bun, no cache, before its image', () => {
    expect(at('images', 'bun install --frozen-lockfile')).toBeLessThan(at('images', 'build:app'))
    expect(at('images', 'build:app')).toBeLessThan(at('images', 'docker build'))
    const bun = job('images').steps.find((step) => step.uses?.startsWith('oven-sh/setup-bun@'))
    expect(bun?.with?.['bun-version-file']).toBe('package.json')
    expect(bun?.with?.['no-cache']).toBe(true)
  })

  test('pushes the version and the commit for a tag only, then attests that digest', () => {
    const push = job('images').steps.find((step) => (step.run ?? '').includes('docker push'))
    expect(push?.if).toBe("github.ref_type == 'tag'")
    expect(push?.run).toContain(':$VERSION')
    expect(push?.run).toContain(':$GITHUB_SHA')
    expect(push?.run).toContain('GITHUB_STEP_SUMMARY')
    const steps = job('images').steps
    const attest = steps.findIndex((step) =>
      step.uses?.startsWith('actions/attest-build-provenance@'),
    )
    expect(attest).toBeGreaterThan(steps.indexOf(push as Step))
    expect(steps[attest]?.if).toBe("github.ref_type == 'tag'")
  })

  test('never replaces a version already published', () => {
    expect(at('images', 'already published')).toBeLessThan(at('images', 'docker push'))
  })
})

describe("the Web's image", () => {
  const dockerfile = read('apps/web/Dockerfile')
  const nginx = read('apps/web/nginx.conf')

  test('is a base image pinned by digest, serving dist-app on 8080 as an unprivileged user', () => {
    expect(dockerfile).toMatch(/^FROM \S+@sha256:[0-9a-f]{64}$/m)
    expect(dockerfile).toContain('nginx-unprivileged')
    expect(dockerfile).toMatch(/^COPY dist-app\/ /m)
    expect(dockerfile).toMatch(/^EXPOSE 8080$/m)
    expect(nginx).toContain('listen 8080;')
  })

  test('falls back to the page, revalidates every file, and keeps its headers', () => {
    expect(nginx).toContain('try_files $uri @page;')
    expect(nginx).toContain('"no-cache"')
    expect(nginx).toContain('X-Content-Type-Options "nosniff"')
    expect(nginx).toContain("frame-ancestors 'none'")
    expect(nginx).toContain('Referrer-Policy')
  })

  test("packs the page's script and the icons' font, whose type nginx does not know", () => {
    expect(nginx).toContain('gzip_comp_level 6;')
    expect(/gzip_types ([^;]+);/.exec(nginx)?.[1]?.split(' ')).toContain('font/ttf')
    const font = String.raw`location ~ \.ttf$ {`
    expect(nginx).toContain(font)
    expect(nginx.slice(nginx.indexOf(font))).toMatch(/^[^}]*default_type font\/ttf;/)
    // The first expression that matches is taken, so it stands before the one for every file.
    expect(nginx.indexOf(font)).toBeLessThan(nginx.indexOf('location ~ \\.[A-Za-z0-9]+$'))
  })

  test('says what the page may load and run: its own scripts alone, nothing inline or evaluated', () => {
    const policy = /Content-Security-Policy "([^"]+)"/.exec(nginx)?.[1] ?? ''
    const directives = Object.fromEntries(
      policy.split(';').map((part) => {
        const [name = '', ...values] = part.trim().split(/\s+/)
        return [name, values]
      }),
    )
    expect(directives['default-src']).toEqual(["'self'"])
    // No inline script, no eval, no other origin: a script injected into the page does not run.
    expect(directives['script-src']).toEqual(["'self'"])
    expect(directives['object-src']).toEqual(["'none'"])
    expect(directives['base-uri']).toEqual(["'self'"])
    expect(directives['form-action']).toEqual(["'self'"])
    expect(directives['frame-ancestors']).toEqual(["'none'"])
    // Requests go to this origin (the session service, the relay — `'self'` covers same-origin wss: in CSP3) and to this computer's daemon.
    expect(directives['connect-src']).toEqual([
      "'self'",
      'ws://127.0.0.1:*',
      'ws://localhost:*',
      // The page's errors (`app/.env.production` names the project; `page-errors.test.ts`).
      'https://o4512579280371712.ingest.de.sentry.io',
    ])
  })
})
