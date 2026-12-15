#!/usr/bin/env node
/**
 * update-manifest.mjs
 * Makes the one update manifest a release of Localix Code's app publishes for every system, and
 * signs it: `manifest.json` (format 2: under `apps`, the app for each platform, `android` with its
 * version code and APK, `darwin-aarch64` with its zipped `.app`, each with its address, size and
 * SHA-256; the pins of a phone server's system from `src-tauri/plugins/phone/pins.json`; the
 * agents' versions; each layer's lowest safe version `min`) and `manifest.json.sig`, an OpenSSH
 * signature (`ssh-keygen -Y sign`) under the namespace `localix-code-update` by the release key
 * whose public half every app carries (`src-tauri/update/src/trust.rs`). An app takes the
 * manifest only when the signature checks.
 *
 *   node scripts/update-manifest.mjs --key <private key> --version <x.y.z> --out <folder>
 *     [--apk <file> --code <versionCode> --url <where the APK is published>]
 *     [--mac-app <Localix Code.app> --mac-url <where its zip is published> [--mac-version <v>]]
 *     [--pins <pins.json>] [--serial <n>] [--dev true] [--agents claude=2.1.30,codex=0.9.0]
 *     [--min-app <v>] [--min-localixd <v>] [--min-node <v>] [--min-ubuntu <v>] [--min-system <v>]
 *     [--min-agent claude=2.1.0,...]
 *
 * At least one app is named. The Mac's bundle is zipped (`ditto`, the bundle kept whole) into
 * `--out` under the last part of `--mac-url`. A dev build's app (an APK signed with the debug key,
 * a bundle signed ad hoc, as `scripts/dev-updates.mjs` builds them) is refused unless
 * `--dev true`, and a release's with it.
 * An urgent patch is a release whose `min` is raised: servers below it show it as urgent. The
 * serial (seconds since the epoch unless given) only grows: the app refuses an older manifest.
 */
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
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

/** Whether `apk` is signed with a debug key, as a dev build is: its certificate says so. */
const isDevBuild = (apk) => {
  const sdk = process.env.ANDROID_HOME ?? join(homedir(), 'Library/Android/sdk')
  const tools = readdirSync(join(sdk, 'build-tools')).toSorted().at(-1)
  const certs = execFileSync(join(sdk, 'build-tools', tools, 'apksigner'), [
    'verify',
    '--print-certs',
    apk,
  ]).toString()
  return certs.includes('CN=Android Debug')
}

/** Whether the bundle `app` is signed ad hoc, as a dev build is: its signature says so (codesign
 *  tells it on its error stream). */
const isAdHoc = (app) =>
  execFileSync('/bin/sh', ['-c', '/usr/bin/codesign -dv "$1" 2>&1', 'sh', app])
    .toString()
    .includes('Signature=adhoc')

/** A field set only when given. */
const withMin = (layer, min) => (min === undefined ? layer : { ...layer, min })

function main() {
  const given = args(process.argv.slice(2))
  const key = need(given, 'key')
  const out = need(given, 'out')
  const version = need(given, 'version')
  if (given.apk === undefined && given['mac-app'] === undefined)
    throw new Error('name an app: --apk, --mac-app or both')
  const pins = JSON.parse(
    readFileSync(given.pins ?? resolve(here, '../src-tauri/plugins/phone/pins.json'), 'utf8'),
  )
  // A release's app is typed by the SDK in this repository; the daemon its servers install is the
  // pin's. They must be one version, or the phone runs a daemon older than the contract the app
  // speaks: release localixd first, then move the pin (`src-tauri/plugins/phone/pins.json`). A dev build tries an
  // unreleased daemon through `dev-updates.mjs` instead.
  const sdk = JSON.parse(readFileSync(resolve(here, '../../../localixd/sdk/package.json'), 'utf8'))
  if (given.dev !== 'true' && pins.localixd.version !== sdk.version) {
    throw new Error(
      `the app takes localixd's SDK ${sdk.version} but would install localixd ${pins.localixd.version}: release localixd ${sdk.version} and move its pin first`,
    )
  }
  mkdirSync(out, { recursive: true })
  const apps = {}
  if (given.apk !== undefined) apps.android = android(given, version)
  if (given['mac-app'] !== undefined) apps['darwin-aarch64'] = mac(given, version, out)
  const agents = Object.fromEntries(
    Object.entries(pairs(given.agents)).map(([agent, pinned]) => [
      agent,
      withMin({ version: pinned }, pairs(given['min-agent'])[agent]),
    ]),
  )
  const manifest = {
    format: 2,
    serial: Number(given.serial ?? Math.floor(Date.now() / 1000)),
    apps,
    ubuntu: withMin(pins.ubuntu, given['min-ubuntu']),
    node: withMin(pins.node, given['min-node']),
    localixd: withMin(pins.localixd, given['min-localixd']),
    system: withMin({ version: pins.system }, given['min-system']),
    agents,
  }
  const file = join(out, 'manifest.json')
  writeFileSync(file, `${JSON.stringify(manifest, null, 2)}\n`)
  // ssh-keygen keeps a signature already there rather than write a new one.
  rmSync(`${file}.sig`, { force: true })
  execFileSync('ssh-keygen', ['-q', '-Y', 'sign', '-f', key, '-n', NAMESPACE, file], {
    stdio: ['ignore', 'ignore', 'inherit'],
  })
  const said = Object.entries(apps).map(([platform, app]) => `${platform} ${app.version}`)
  console.log(`${file} (+ .sig): ${said.join(', ')}`)
}

/** A dev build (LOCALIX_CODE_CHANNEL=dev) trusts a test key and reads a Mac: it is never signed
 *  into a release's manifest, nor a release's app into a dev one. */
function sameChannel(file, dev, given) {
  if (dev !== (given.dev === 'true'))
    throw new Error(given.dev === 'true' ? `${file} is not a dev build` : `${file} is a dev build`)
}

const sha256Of = (file) => createHash('sha256').update(readFileSync(file)).digest('hex')

/** The phone's app: its APK, version code and address. */
function android(given, version) {
  const apk = given.apk
  sameChannel(apk, isDevBuild(apk), given)
  const code = Number(need(given, 'code'))
  if (!Number.isSafeInteger(code) || code <= 0) throw new Error('--code is a whole number')
  const app = { version, code, url: need(given, 'url'), size: statSync(apk).size }
  return withMin({ ...app, sha256: sha256Of(apk) }, given['min-app'])
}

/** The Mac's app: its bundle zipped whole into `out` under the name its address ends in. */
function mac(given, version, out) {
  const app = given['mac-app']
  if (basename(app) !== 'Localix Code.app') throw new Error(`${app} is not Localix Code.app`)
  sameChannel(app, isAdHoc(app), given)
  const url = need(given, 'mac-url')
  const zip = join(out, basename(new URL(url).pathname))
  rmSync(zip, { force: true })
  execFileSync('/usr/bin/ditto', ['-c', '-k', '--keepParent', app, zip])
  const entry = { version: given['mac-version'] ?? version, url, size: statSync(zip).size }
  return withMin({ ...entry, sha256: sha256Of(zip) }, given['min-app'])
}

try {
  main()
} catch (error) {
  console.error(`update-manifest: ${error.message}`)
  process.exit(2)
}
