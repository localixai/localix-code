/**
 * Packs the chat's packages for npm: `bun scripts/npm-pack.ts <version>`, into `.npm/<package>/`.
 *
 * In this workspace the packages are `@localix-code/<name>` and export their TypeScript sources;
 * on npm they are `@localix-ai/code-<name>` and export JavaScript with declarations, so another
 * of the lab's apps (Localix Studio) takes the same chat by version instead of a copy. All six
 * compile in one program (`tsconfig.npm.json`), so a package's import of another stays a package
 * import; here those names take their npm form, a declaration's relative `.ts` import becomes
 * `.js` (the compiler rewrites JavaScript's, not declarations'), and each package gets its
 * manifest: its dependencies at their pins, its siblings at this version, React as a peer.
 *
 * It ends by checking what it wrote (`verify`): no workspace name or `.ts` import left, every
 * export's file present, every package an import names declared. A failure stops the publish.
 */
import { spawnSync } from 'node:child_process'
import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { dirname, join, relative } from 'node:path'

const ROOT = join(import.meta.dir, '..')
const OUT = join(ROOT, '.npm')
const BUILD = join(OUT, 'build')

/** In the order npm takes them: each after the packages it depends on. */
const PACKAGES = ['contracts', 'patch', 'view', 'core', 'runtime', 'ui'] as const
type Name = (typeof PACKAGES)[number]

const DESCRIPTIONS: Record<Name, string> = {
  contracts:
    "Localix Code's chat: the shapes every part agrees on, the view model, the ops that change it, the bridge between a host and its page, and their decoders.",
  patch:
    "Localix Code's chat: unified diffs parsed into files, hunks and lines, and applied either way.",
  view: "Localix Code's chat: the view state's reducer, applied the same way by the core and every page.",
  core: "Localix Code's chat: the client of localixd with no I/O; a host steps it with every event it sees.",
  runtime:
    "Localix Code's chat: what every host of the core shares, the loop that carries out its effects and the connection to localixd.",
  ui: "Localix Code's chat: the React page that draws the view model and emits its intents, with its styles.",
}

/** A host renders one React; the page's copy must be the host's. */
const PEERS = new Set(['react', 'react-dom'])

const npmName = (name: string): string => `@localix-ai/code-${name}`
const WORKSPACE_NAME = new RegExp(`@localix-code/(${PACKAGES.join('|')})\\b`, 'g')
/** A relative import of a `.ts` or `.tsx` file, quoted: what a declaration keeps as written. */
const TS_IMPORT = /(['"])(\.{1,2}\/[^'"]*?)\.tsx?\1/g

interface Manifest {
  readonly name: string
  readonly exports: Readonly<Record<string, string>>
  readonly dependencies?: Readonly<Record<string, string>>
}

function walk(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name)
    return entry.isDirectory() ? walk(path) : [path]
  })
}

function readJson<T>(path: string): T {
  return JSON.parse(readFileSync(path, 'utf8')) as T
}

/** A built file's text as npm publishes it. */
function published(text: string, declaration: boolean): string {
  const renamed = text.replace(WORKSPACE_NAME, (_, name: string) => npmName(name))
  return declaration ? renamed.replace(TS_IMPORT, '$1$2.js$1') : renamed
}

/** `./src/x.ts` is the workspace's; npm's is `./dist/x.js` with `./dist/x.d.ts` beside it. */
function exportTarget(target: string): string | { types: string; default: string } {
  const dist = target.replace(/^\.\/src\//, './dist/')
  if (!/\.tsx?$/.test(dist)) return dist
  const base = dist.replace(/\.tsx?$/, '')
  return { types: `${base}.d.ts`, default: `${base}.js` }
}

function manifestFor(name: Name, source: Manifest, version: string): Record<string, unknown> {
  const dependencies: Record<string, string> = {}
  const peerDependencies: Record<string, string> = {}
  for (const [dependency, pin] of Object.entries(source.dependencies ?? {})) {
    const own = dependency.match(/^@localix-code\/(.+)$/)
    if (own?.[1] !== undefined) dependencies[npmName(own[1])] = version
    else if (PEERS.has(dependency)) peerDependencies[dependency] = `^${pin}`
    else dependencies[dependency] = pin
  }
  const hasStyles = Object.values(source.exports).some((target) => target.endsWith('.css'))
  return {
    name: npmName(name),
    version,
    description: DESCRIPTIONS[name],
    license: 'MIT',
    type: 'module',
    repository: {
      type: 'git',
      url: 'git+https://github.com/localixai/localix-code.git',
      directory: `packages/${name}`,
    },
    homepage: 'https://github.com/localixai/localix-code',
    sideEffects: hasStyles ? ['*.css'] : false,
    exports: Object.fromEntries(
      Object.entries(source.exports).map(([key, target]) => [key, exportTarget(target)]),
    ),
    files: ['dist', 'README.md', 'LICENSE', ...(name === 'ui' ? ['NOTICE.md'] : [])],
    ...(Object.keys(dependencies).length > 0 ? { dependencies } : {}),
    ...(Object.keys(peerDependencies).length > 0 ? { peerDependencies } : {}),
  }
}

function readme(name: Name, version: string): string {
  return `# ${npmName(name)}

${DESCRIPTIONS[name]}

One of the packages of the chat that [Localix Code](https://github.com/localixai/localix-code)
draws, published so the lab's other apps (Localix Studio) take the same chat by version. They
follow the chat and change with it: take every \`@localix-ai/code-*\` package at one exact
version, here ${version}. MIT.
`
}

function build(): void {
  rmSync(OUT, { recursive: true, force: true })
  const tsc = join(ROOT, 'node_modules', '.bin', 'tsc')
  const run = spawnSync(tsc, ['-p', join(ROOT, 'tsconfig.npm.json')], { stdio: 'inherit' })
  if (run.status !== 0) throw new Error('npm-pack: the packages did not compile')
}

function pack(name: Name, version: string): void {
  const from = join(ROOT, 'packages', name)
  const to = join(OUT, name)
  const built = join(BUILD, name, 'src')
  for (const file of walk(built)) {
    const target = join(to, 'dist', relative(built, file))
    mkdirSync(dirname(target), { recursive: true })
    writeFileSync(target, published(readFileSync(file, 'utf8'), file.endsWith('.d.ts')))
  }
  // What the compiler does not emit (the stylesheets and what they load) is copied as it is.
  for (const file of walk(join(from, 'src')).filter((path) => !/\.tsx?$/.test(path))) {
    const target = join(to, 'dist', relative(join(from, 'src'), file))
    mkdirSync(dirname(target), { recursive: true })
    cpSync(file, target)
  }
  const source = readJson<Manifest>(join(from, 'package.json'))
  writeFileSync(
    join(to, 'package.json'),
    `${JSON.stringify(manifestFor(name, source, version), null, 2)}\n`,
  )
  writeFileSync(join(to, 'README.md'), readme(name, version))
  cpSync(join(ROOT, 'LICENSE'), join(to, 'LICENSE'))
  if (name === 'ui') cpSync(join(from, 'NOTICE.md'), join(to, 'NOTICE.md'))
}

/** The package a bare import names: `react/jsx-runtime` is `react`, `@scope/x/y` is `@scope/x`. */
function packageOf(specifier: string): string {
  const parts = specifier.split('/')
  return specifier.startsWith('@') ? parts.slice(0, 2).join('/') : (parts[0] ?? specifier)
}

const CSS_IMPORT = /@import\s+(['"])([^'"]+)\1/g
const scanner = new Bun.Transpiler({ loader: 'ts' })

/** A declaration's import or re-export statement, or a type's `import('…')`. */
const DECLARATION_IMPORT =
  /^\s*(?:import|export)\b[^;]*?\bfrom\s*(['"])([^'"]+)\1|\bimport\(\s*(['"])([^'"]+)\3\s*\)/gm
const SPECIFIER = /^(?:\.{1,2}\/|node:|(?:@[\w.-]+\/)?[\w.-]+(?:\/[\w./-]+)?$)/

/**
 * What a file imports. JavaScript is parsed, as a pattern would take a string that says "from"
 * for an import; the parser drops type-only imports, which are most of a declaration's, so a
 * declaration is read by its statements.
 */
function importsOf(file: string, text: string): string[] {
  if (file.endsWith('.css')) return [...text.matchAll(CSS_IMPORT)].map((match) => match[2] ?? '')
  if (file.endsWith('.d.ts')) {
    return [...text.matchAll(DECLARATION_IMPORT)]
      .map((match) => match[2] ?? match[4] ?? '')
      .filter((specifier) => SPECIFIER.test(specifier))
  }
  if (!file.endsWith('.js')) return []
  return scanner.scanImports(text).map((entry) => entry.path)
}

function verify(name: Name): string[] {
  const dir = join(OUT, name)
  const manifest = readJson<{
    exports: Record<string, string | { types: string; default: string }>
    dependencies?: Record<string, string>
    peerDependencies?: Record<string, string>
  }>(join(dir, 'package.json'))
  const declared = new Set([
    ...Object.keys(manifest.dependencies ?? {}),
    ...Object.keys(manifest.peerDependencies ?? {}),
  ])
  const found: string[] = []
  for (const target of Object.values(manifest.exports).flatMap((value) =>
    typeof value === 'string' ? [value] : [value.types, value.default],
  )) {
    if (!existsSync(join(dir, target))) found.push(`${name}: exports ${target}, which is not there`)
  }
  for (const file of walk(join(dir, 'dist'))) {
    const text = readFileSync(file, 'utf8')
    const at = relative(OUT, file)
    if (text.includes('@localix-code/')) found.push(`${at}: names a workspace package`)
    if (/\.(?:js|ts)$/.test(file) && TS_IMPORT.test(text)) found.push(`${at}: imports a .ts file`)
    TS_IMPORT.lastIndex = 0
    for (const specifier of importsOf(file, text)) {
      if (specifier.startsWith('.') || specifier.startsWith('node:')) continue
      if (!declared.has(packageOf(specifier))) found.push(`${at}: imports ${specifier}, undeclared`)
    }
  }
  return found
}

const version = process.argv[2] ?? ''
if (!/^\d+\.\d+\.\d+(?:-[\w.]+)?$/.test(version)) {
  console.error('usage: bun scripts/npm-pack.ts <version>, e.g. 0.1.0')
  process.exit(1)
}
build()
for (const name of PACKAGES) pack(name, version)
rmSync(BUILD, { recursive: true, force: true })
const problems = PACKAGES.flatMap(verify)
if (problems.length > 0) {
  console.error(`npm-pack: what was packed is not what npm should get:\n${problems.join('\n')}`)
  process.exit(1)
}
console.log(`npm-pack: ${PACKAGES.map(npmName).join(', ')} ${version} in .npm/`)
