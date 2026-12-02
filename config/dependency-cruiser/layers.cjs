/**
 * Import rules generated from the layer map (`config/layers.cjs`, LS-ARCH-2): a workspace's
 * source may import another workspace only when the map lets it `use` that one, and a workspace
 * of layer below 2 imports no runtime built-in (`node:*`, `bun`), so the core does no I/O
 * (LS-CORE-1). Manifests are checked by `scripts/check-layers.ts`.
 */
const layers = require('../layers.cjs')

const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

const imports = Object.entries(layers).map(([name, place]) => {
  const allowed = [place.dir, ...place.uses.map((use) => layers[use].dir)]
  const others = Object.values(layers)
    .map((other) => other.dir)
    .filter((dir) => !allowed.includes(dir))
  return {
    name: `LS-ARCH-2-${name.replace('@localix-code/', '')}`,
    comment: `${name} imports only ${place.uses.join(', ') || 'itself'} (config/layers.cjs).`,
    severity: 'error',
    from: { path: `^${escape(place.dir)}/` },
    to: { path: others.length ? `^(${others.map(escape).join('|')})/` : '^$' },
  }
})

const pure = Object.values(layers)
  .filter((place) => place.layer < 2)
  .map((place) => escape(place.dir))

const noRuntime = {
  name: 'LS-CORE-1-no-runtime',
  comment: 'contracts and the core import no runtime built-in: effects are the apps’ job.',
  severity: 'error',
  from: { path: `^(${pure.join('|')})/src/` },
  to: { dependencyTypes: ['core'] },
}

module.exports = [...imports, noRuntime]
