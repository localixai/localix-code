/**
 * LS-ARCH-1, LS-ARCH-2, LS-DEP-1 over the manifests: every workspace has a place in
 * `config/layers.cjs`, depends only on lower workspaces it lists in `uses`, and only on the npm
 * packages it lists in `npm`. The imports are dependency-cruiser's half (`.dependency-cruiser.cjs`).
 */
import { createRequire } from 'node:module'

import { WORKSPACE, workspaceFiles } from './files.ts'

interface Place {
  readonly dir: string
  readonly layer: number
  readonly uses: readonly string[]
  readonly npm: readonly string[] | '*'
}

interface Manifest {
  readonly name?: string
  readonly dependencies?: Record<string, string>
  readonly devDependencies?: Record<string, string>
}

const layers = createRequire(import.meta.url)('../config/layers.cjs') as Record<string, Place>
const MANIFEST = new RegExp(`${WORKSPACE.source}package\\.json$`)
const manifests = workspaceFiles().filter((file) => MANIFEST.test(file))

/** Packages of the other products in this repository, taken by `workspace:` from their folder. */
const PRODUCTS = new Set(['@localix-ai/localixd-sdk'])

const found: string[] = []
for (const file of manifests) {
  const manifest = (await Bun.file(file).json()) as Manifest
  const name = manifest.name ?? file
  const place = layers[name]
  if (!place || `${place.dir}/package.json` !== file) {
    found.push(`${file}: ${name} has no place in config/layers.cjs (LS-ARCH-1)`)
    continue
  }
  const deps = { ...manifest.dependencies, ...manifest.devDependencies }
  for (const [dep, version] of Object.entries(deps)) {
    const other = layers[dep]
    // The daemon's SDK (localixd/sdk) is another product's package in this repository: taken
    // from its folder by `workspace:`, allowed where the workspace lists it among its npm ones.
    const product = PRODUCTS.has(dep) && (place.npm === '*' || place.npm.includes(dep))
    if (version.startsWith('workspace:') && !product) {
      if (!other || !place.uses.includes(dep) || other.layer >= place.layer) {
        found.push(`${name} depends on ${dep}, not a lower workspace it uses (LS-ARCH-2)`)
      }
    } else if (place.npm !== '*' && !place.npm.includes(dep)) {
      found.push(`${name} depends on ${dep}, not in its npm list (LS-DEP-1)`)
    }
  }
}
for (const [name, place] of Object.entries(layers)) {
  if (!manifests.includes(`${place.dir}/package.json`)) {
    found.push(`config/layers.cjs lists ${name} at ${place.dir}, which has no package.json`)
  }
}

if (found.length > 0) {
  console.error(`check-layers:\n${found.join('\n')}`)
  process.exit(1)
}
console.log(`check-layers ok: ${manifests.length} workspaces, each in its layer`)
