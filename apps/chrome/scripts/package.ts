/**
 * The package the Chrome Web Store takes, made from `dist/` (`bun run build` comes first):
 * `localix-code-chrome-<version>.zip` in the folder named, or in this one. Its manifest carries no
 * `key`: that one fixes the id of the extension loaded unpacked, and the store signs with its own
 * (`src/manifest.ts`). A source map or a dist of another version stops it.
 * Usage: bun scripts/package.ts [folder]
 */
import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

import pkg from '../package.json'
import type { Manifest } from '../src/manifest.ts'

/** The manifest as the store takes it: the one built, without the unpacked extension's key. */
export function storeManifest(built: Manifest): Omit<Manifest, 'key'> {
  const { key: _key, ...rest } = built
  return rest
}

function main(folder: string): void {
  const dist = join(import.meta.dir, '../dist')
  const built = JSON.parse(readFileSync(join(dist, 'manifest.json'), 'utf8')) as Manifest
  if (built.version !== pkg.version) {
    throw new Error(`dist is ${built.version}, package.json ${pkg.version}: run the build first`)
  }
  const map = readdirSync(dist, { recursive: true, encoding: 'utf8' }).find((name) =>
    name.endsWith('.map'),
  )
  if (map !== undefined) throw new Error(`dist holds a source map: ${map}`)
  const zip = resolve(folder, `localix-code-chrome-${pkg.version}.zip`)
  const staged = mkdtempSync(join(tmpdir(), 'localix-chrome-'))
  try {
    cpSync(dist, staged, { recursive: true })
    writeFileSync(
      join(staged, 'manifest.json'),
      `${JSON.stringify(storeManifest(built), null, 2)}\n`,
    )
    rmSync(zip, { force: true })
    const made = Bun.spawnSync(['zip', '-qrX', zip, '.'], { cwd: staged })
    if (!made.success) throw new Error(`zip: ${made.stderr.toString()}`)
  } finally {
    rmSync(staged, { recursive: true, force: true })
  }
  console.log(zip)
}

if (import.meta.main) main(process.argv[2] ?? '.')
