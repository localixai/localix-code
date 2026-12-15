/**
 * The kit as a versioned tarball for a host outside this workspace (PLT-017: the Platform's
 * cabinet in development, before the lab's packages are published together): `src/` built to
 * JavaScript with declarations, the sheets as they are, and a manifest whose exports point at
 * them. Writes `out/localix-code-ui-kit-<version>.tgz`; nothing of it is committed.
 *
 *   bun run pack        (in packages/ui-kit)
 */
import { $ } from 'bun'
import { cpSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import manifest from '../package.json'

const root = join(import.meta.dir, '..')
const stage = join(root, 'out', 'stage')
const out = join(root, 'out')

rmSync(join(root, 'dist'), { recursive: true, force: true })
rmSync(stage, { recursive: true, force: true })
await $`bunx tsc -p ${join(root, 'tsconfig.build.json')}`
mkdirSync(stage, { recursive: true })
cpSync(join(root, 'dist'), join(stage, 'dist'), { recursive: true })
cpSync(join(root, 'src', 'styles'), join(stage, 'styles'), { recursive: true })

const packed = {
  name: manifest.name,
  version: manifest.version,
  description: manifest.description,
  license: 'MIT',
  type: 'module',
  sideEffects: ['*.css'],
  exports: {
    '.': { types: './dist/index.d.ts', default: './dist/index.js' },
    './styles.css': './styles/index.css',
    './tokens.css': './styles/tokens.css',
  },
  files: ['dist', 'styles'],
  peerDependencies: manifest.peerDependencies,
}
writeFileSync(join(stage, 'package.json'), `${JSON.stringify(packed, null, 2)}\n`)
await $`bun pm pack --destination ${out}`.cwd(stage)
rmSync(stage, { recursive: true, force: true })
