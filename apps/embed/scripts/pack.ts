/**
 * The built page as a versioned tarball for an app outside this workspace, as the kit is packed
 * (`packages/ui-kit/scripts/pack.ts`): `dist/` as it is and the protocol's types. Writes
 * `out/localix-code-embed-<version>.tgz`; nothing of it is committed here.
 *
 *   bun run pack        (in apps/embed)
 */
import { $ } from 'bun'
import { cpSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import manifest from '../package.json'

const root = join(import.meta.dir, '..')
const out = join(root, 'out')
const stage = join(out, 'stage')

rmSync(stage, { recursive: true, force: true })
await $`bun run build`.cwd(root)
mkdirSync(stage, { recursive: true })
cpSync(join(root, 'dist'), join(stage, 'dist'), { recursive: true })
cpSync(join(root, 'src', 'protocol.ts'), join(stage, 'protocol.ts'))
const packed = {
  name: manifest.name,
  version: manifest.version,
  description: manifest.description,
  license: 'MIT',
  type: 'module',
  exports: { './protocol': './protocol.ts', './dist/*': './dist/*' },
  files: ['dist', 'protocol.ts'],
}
writeFileSync(join(stage, 'package.json'), `${JSON.stringify(packed, null, 2)}\n`)
await $`bun pm pack --destination ${out}`.cwd(stage)
rmSync(stage, { recursive: true, force: true })
