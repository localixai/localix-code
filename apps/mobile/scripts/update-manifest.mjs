#!/usr/bin/env node
/**
 * update-manifest.mjs
 * Makes the update manifest a release of Localix Code for Android publishes, and signs it:
 * `manifest.json` (the app's version, version code, APK address, size and SHA-256; the pins of a
 * server's system from `src-tauri/pins.json`; the agents' versions; each layer's lowest safe
 * version `min`) and `manifest.json.sig`, an OpenSSH signature (`ssh-keygen -Y sign`) under the
 * namespace `localix-code-update` by the release key whose public half the app carries
 * (`src-tauri/src/update/trust.rs`). The app takes the manifest only when the signature checks.
 *
 *   node scripts/update-manifest.mjs --key <private key> --apk <file> --version <x.y.z>
 *     --code <versionCode> --url <where the APK is published> --out <folder>
 *     [--pins <pins.json>] [--serial <n>] [--dev true] [--agents claude=2.1.30,codex=0.9.0]
 *     [--min-app <v>] [--min-localixd <v>] [--min-node <v>] [--min-ubuntu <v>] [--min-system <v>]
 *     [--min-agent claude=2.1.0,...]
 *
 * A dev build's APK is refused unless `--dev true` (scripts/dev-updates.mjs), and a prod one with it.
 * An urgent patch is a release whose `min` is raised: servers below it show it as urgent. The
 * serial (seconds since the epoch unless given) only grows: the app refuses an older manifest.
 */
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const NAMESPACE = 'localix-code-update'
const here = dirname(fileURLToPath(import.meta.url))

function args(argv) {
  const out = {}
  for (let at = 0; at < argv.length; at += 2) {
    const name = argv[at]
    const value = argv[at + 1]
    if (!name?.startsWith('--') || value === undefined) throw new Error(`what is ${name}?`)
    out[name.slice(2)] = value
  }
  return out
}

/** `claude=2.1.30,codex=0.9.0` as a map. */
function pairs(text) {
  return Object.fromEntries(
    (text ?? '')
      .split(',')
      .filter(Boolean)
      .map((pair) => pair.split('=')),
  )
}

function need(given, name) {
  const value = given[name]
  if (value === undefined || value === '') throw new Error(`--${name} is needed`)
  return value
}

/** Whether `apk` is the dev channel's app: its manifest names the package `ai.localix.code.test`. */
const isDevBuild = (apk) =>
  execFileSync('unzip', ['-p', apk, 'AndroidManifest.xml']).includes(
    Buffer.from('ai.localix.code.test', 'utf16le'),
  )

/** A field set only when given. */
const withMin = (layer, min) => (min === undefined ? layer : { ...layer, min })

function main() {
  const given = args(process.argv.slice(2))
  const key = need(given, 'key')
  const apk = need(given, 'apk')
  const out = need(given, 'out')
  const pins = JSON.parse(
    readFileSync(given.pins ?? resolve(here, '../src-tauri/pins.json'), 'utf8'),
  )
  // A dev build (LOCALIX_CODE_CHANNEL=dev) is the app `ai.localix.code.test`, which trusts a test
  // key and reads a Mac: it is never signed into a release's manifest.
  if (isDevBuild(apk) !== (given.dev === 'true')) {
    throw new Error(given.dev === 'true' ? `${apk} is not a dev build` : `${apk} is a dev build`)
  }
  const sha256 = createHash('sha256').update(readFileSync(apk)).digest('hex')
  const code = Number(need(given, 'code'))
  if (!Number.isSafeInteger(code) || code <= 0) throw new Error('--code is a whole number')
  const agents = Object.fromEntries(
    Object.entries(pairs(given.agents)).map(([agent, version]) => [
      agent,
      withMin({ version }, pairs(given['min-agent'])[agent]),
    ]),
  )
  const manifest = {
    format: 1,
    serial: Number(given.serial ?? Math.floor(Date.now() / 1000)),
    app: withMin(
      {
        version: need(given, 'version'),
        code,
        url: need(given, 'url'),
        size: statSync(apk).size,
        sha256,
      },
      given['min-app'],
    ),
    ubuntu: withMin(pins.ubuntu, given['min-ubuntu']),
    node: withMin(pins.node, given['min-node']),
    localixd: withMin(pins.localixd, given['min-localixd']),
    system: withMin({ version: pins.system }, given['min-system']),
    agents,
  }
  mkdirSync(out, { recursive: true })
  const file = join(out, 'manifest.json')
  writeFileSync(file, `${JSON.stringify(manifest, null, 2)}\n`)
  // ssh-keygen keeps a signature already there rather than write a new one.
  rmSync(`${file}.sig`, { force: true })
  execFileSync('ssh-keygen', ['-q', '-Y', 'sign', '-f', key, '-n', NAMESPACE, file], {
    stdio: ['ignore', 'ignore', 'inherit'],
  })
  console.log(`${file} (+ .sig): app ${manifest.app.version} (${code}), sha256 ${sha256}`)
}

try {
  main()
} catch (error) {
  console.error(`update-manifest: ${error.message}`)
  process.exit(2)
}
