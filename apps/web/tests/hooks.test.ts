/**
 * What the git hooks look at (`lefthook.yml`, LS-GATE-3). No workflow checks a push, so what the
 * hooks pass over nothing checks: every workspace of the table of layers is met by the static gate
 * at a push and by the fast gates at a commit, and the scan for secrets reads all of what goes out.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

import { layers } from '../../../scripts/files.ts'

interface Job {
  readonly name: string
  readonly glob?: string
  readonly exclude?: readonly string[]
  readonly run: string
}
interface Hooks {
  readonly 'pre-commit': { readonly jobs: readonly Job[] }
  readonly 'pre-push': { readonly jobs: readonly Job[] }
}

const root = join(import.meta.dir, '../../..')
const hooks = Bun.YAML.parse(await Bun.file(join(root, 'lefthook.yml')).text()) as Hooks

function job(hook: keyof Hooks, name: string): Job {
  const found = hooks[hook].jobs.find((each) => each.name === name)
  if (found === undefined) throw new Error(`${hook} has no job ${name}`)
  return found
}
const runs = ({ glob = '**', exclude = [] }: Job, file: string): boolean =>
  new Bun.Glob(glob).match(file) && !exclude.some((each) => new Bun.Glob(each).match(file))

describe.each(Object.values(layers).map(({ dir }) => dir))('a change of %s alone', (dir) => {
  test('is met by the whole static gate at a push', () => {
    expect(runs(job('pre-push', 'check-static'), `${dir}/src/index.ts`)).toBe(true)
  })

  test.each(['format', 'lint', 'files', 'quality', 'timers', 'test-layout'])(
    'is met by %s at a commit',
    (name) => {
      expect(runs(job('pre-commit', name), `${dir}/src/index.ts`)).toBe(true)
    },
  )

  test('is met by the layers at a commit of its manifest', () => {
    expect(runs(job('pre-commit', 'layers'), `${dir}/package.json`)).toBe(true)
  })
})

test.each([
  'src/lib.rs',
  'build.rs',
  'Cargo.lock',
  'plugins/phone/Cargo.toml',
  'gen/android/app/build.gradle.kts',
])("the shell's %s starts none of the TypeScript gates", (file) => {
  const shell = `apps/web/src-tauri/${file}`
  const met = [...hooks['pre-commit'].jobs, ...hooks['pre-push'].jobs]
    .filter((each) => runs(each, shell))
    .map(({ name }) => name)
  expect(met).toEqual(['secrets'])
})

test('the scripts the shell runs in pages are met by the gates that hold them', () => {
  const script = 'apps/web/src-tauri/src/pages/scripts/find.js'
  expect(runs(job('pre-commit', 'files'), script)).toBe(true)
  expect(runs(job('pre-push', 'check-static'), script)).toBe(true)
})

test("the notes plugin's manifest, at the root, is met at a push", () => {
  expect(runs(job('pre-push', 'check-static'), 'manifest.json')).toBe(true)
})

/** Put together here, so that the scan of this file finds no token in it. */
const TOKEN = ['ghp', 'q7Zt2LmX9vRb4KsW1nYc8HdJ3fGp6TaU5eQo'].join('_')

// The scan is gitleaks'; where it is not installed the hook says so and lets the push through.
describe.skipIf(Bun.which('gitleaks') === null)('the scan for secrets', () => {
  let clone = ''
  const git = (...words: string[]): string => {
    const run = Bun.spawnSync(['git', '-C', clone, ...words], {
      env: {
        ...process.env,
        GIT_AUTHOR_NAME: 'Test',
        GIT_AUTHOR_EMAIL: 'test@example.com',
        GIT_COMMITTER_NAME: 'Test',
        GIT_COMMITTER_EMAIL: 'test@example.com',
      },
    })
    if (run.exitCode !== 0) throw new Error(run.stderr.toString())
    return run.stdout.toString().trim()
  }
  /** What the hook's job answers with one file committed and not pushed. */
  function scanned(file: string, text: string): number {
    mkdirSync(dirname(join(clone, file)), { recursive: true })
    writeFileSync(join(clone, file), text)
    git('add', '--', file)
    const commit = git('commit-tree', '-m', 'a change', git('write-tree'))
    git('update-ref', 'refs/heads/main', commit)
    const { exitCode } = Bun.spawnSync(['sh', '-c', job('pre-push', 'secrets').run], { cwd: clone })
    git('rm', '-q', '-f', '--', file)
    return exitCode
  }
  beforeAll(() => {
    clone = mkdtempSync(join(tmpdir(), 'hooks-'))
    git('init', '-q', '-b', 'main')
    mkdirSync(join(clone, 'localixd'))
    cpSync(join(root, 'localixd/.gitleaks.toml'), join(clone, 'localixd/.gitleaks.toml'))
  })
  afterAll(() => {
    rmSync(clone, { recursive: true, force: true })
  })

  test.each([
    'packages/ui/src/a.ts',
    'apps/web/src/a.ts',
    'apps/obsidian/src/a.ts',
    'server/src/a.rs',
    'site/content/a.ts',
    '.github/workflows/a.yml',
    'install.sh',
    'localixd/src/a.rs',
  ])('stops the push of a token in %s', (file) => {
    expect(scanned(file, `const token = "${TOKEN}"\n`)).toBe(1)
  })

  test('lets a push with none through', () => {
    expect(scanned('apps/web/src/a.ts', 'const token = await read()\n')).toBe(0)
  })
})
