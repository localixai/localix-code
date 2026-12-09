/**
 * Points `src-tauri/pins.json`'s localixd at the release of the SDK's version, once that release
 * is on dl.localix.ai: its address, SHA-256 (from the release's SHA256SUMS) and size. The daemon
 * is released first, then this is run, then the app (`tests/localixd-pin.test.ts` fails until it
 * is). Usage: bun apps/mobile/scripts/pin-localixd.mjs
 */
import { readFileSync, writeFileSync } from 'node:fs'

const RELEASES = 'https://dl.localix.ai/localixd'
const here = (path) => new URL(path, import.meta.url)
const { version } = JSON.parse(readFileSync(here('../../../localixd/sdk/package.json'), 'utf8'))
const name = `localixd-${version}-linux-arm64.gz`
const base = `${RELEASES}/${version}`

const sums = await fetch(`${base}/SHA256SUMS`)
if (!sums.ok) {
  console.error(`localixd ${version} is not on dl.localix.ai (${sums.status}): release it first`)
  process.exit(1)
}
const line = (await sums.text()).split('\n').find((row) => row.endsWith(`  ${name}`))
if (line === undefined) {
  console.error(`${base}/SHA256SUMS has no ${name}`)
  process.exit(1)
}
const head = await fetch(`${base}/${name}`, { method: 'HEAD' })
const size = Number(head.headers.get('content-length'))
if (!head.ok || !Number.isSafeInteger(size) || size <= 0) {
  console.error(`${base}/${name}: no size (${head.status})`)
  process.exit(1)
}

const path = here('../src-tauri/pins.json')
const pins = JSON.parse(readFileSync(path, 'utf8'))
pins.localixd = { version, url: `${base}/${name}`, sha256: line.split(' ')[0], size }
writeFileSync(path, `${JSON.stringify(pins, null, 2)}\n`)
console.log(`pins.json: localixd ${version}, ${size} bytes`)
