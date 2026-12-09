#!/usr/bin/env node
/**
 * dev-updates.mjs
 * Serves a dev build of Localix Code for Android (`LOCALIX_CODE_CHANNEL=dev`, `src-tauri/build.rs`)
 * its updates from this Mac, so an unreleased localixd reaches its servers through the app's own
 * updater: the same download, digest, signature, trial start and taking back as a release, signed
 * by a test key only a dev build trusts. Nothing here touches a prod build or the published channel.
 *
 *   node scripts/dev-updates.mjs key                  the test key, made once
 *   node scripts/dev-updates.mjs app [--host <ip>]    build the dev app, publish it, install it
 *   node scripts/dev-updates.mjs localixd [checkout]  build localixd from a checkout and publish it
 *   node scripts/dev-updates.mjs serve                serve what is published, on port 8766
 *
 * `--host` is the Mac as the device reaches it: when not given, the device's own 127.0.0.1, which
 * `adb reverse` carries to the Mac (the emulator, or a phone on adb by USB or Wi-Fi); the Mac's
 * address on the Wi-Fi for a phone without adb, which downloads `http://<host>:8766/app.apk`. The daemon is this repository's `localixd/`
 * when no checkout is given; it is built as localixd's release builds it (static aarch64 musl, cargo-zigbuild).
 */
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { homedir } from 'node:os'
import { basename, dirname, extname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { gzipSync } from 'node:zlib'

const PORT = 8766
/** What each file the server holds is, as the device is told it. */
const KINDS = {
  '.apk': 'application/vnd.android.package-archive',
  '.json': 'application/json',
  '.sig': 'application/octet-stream',
  '.gz': 'application/gzip',
}
const here = dirname(fileURLToPath(import.meta.url))
const mobile = resolve(here, '..')
const home = join(homedir(), '.localix-code-dev')
const key = join(home, 'update-key')
const site = join(home, 'site')
const state = join(site, 'state.json')
const sdk = process.env.ANDROID_HOME ?? join(homedir(), 'Library/Android/sdk')
const run = (cmd, args, opts = {}) => execFileSync(cmd, args, { stdio: 'inherit', ...opts })

const held = () => (existsSync(state) ? JSON.parse(readFileSync(state, 'utf8')) : {})
const hold = (part) => writeFileSync(state, JSON.stringify({ ...held(), ...part }, null, 2))
const digest = (file) => createHash('sha256').update(readFileSync(file)).digest('hex')

function makeKey() {
  mkdirSync(site, { recursive: true })
  if (!existsSync(key))
    run('ssh-keygen', ['-q', '-t', 'ed25519', '-N', '', '-C', 'localix-code-dev', '-f', key])
  console.log(`test key: ${key}.pub`)
}

function app(host) {
  makeKey()
  const env = {
    ...process.env,
    LOCALIX_CODE_CHANNEL: 'dev',
    LOCALIX_CODE_DEV_HOST: host,
    JAVA_HOME:
      process.env.JAVA_HOME ?? '/opt/homebrew/opt/openjdk@17/libexec/openjdk.jdk/Contents/Home',
    ANDROID_HOME: sdk,
    NDK_HOME: process.env.NDK_HOME ?? join(sdk, 'ndk/29.0.14206865'),
  }
  env.PATH = `${join(env.JAVA_HOME, 'bin')}:${env.PATH}`
  run('bun', ['run', 'tauri', 'android', 'build', '--target', 'aarch64', '--apk'], {
    cwd: mobile,
    env,
  })
  const built = join(mobile, 'src-tauri/gen/android/app/build/outputs/apk/universal/release')
  const apk = join(site, 'app.apk')
  run(
    join(sdk, 'build-tools/37.0.0/apksigner'),
    [
      'sign',
      '--ks',
      join(homedir(), '.android/debug.keystore'),
      '--ks-pass',
      'pass:android',
      '--key-pass',
      'pass:android',
      '--out',
      apk,
      join(built, 'app-universal-release-unsigned.apk'),
    ],
    { env },
  )
  const conf = JSON.parse(readFileSync(join(mobile, 'src-tauri/tauri.conf.json'), 'utf8'))
  const props = readFileSync(join(mobile, 'src-tauri/gen/android/app/tauri.properties'), 'utf8')
  const code = props.match(/versionCode=(\d+)/)?.[1] ?? '1'
  hold({ host, app: { version: conf.version, code } })
  publish()
  const adb = join(sdk, 'platform-tools/adb')
  const devices = execFileSync(adb, ['devices'])
    .toString()
    .split('\n')
    .slice(1)
    .filter((l) => l.endsWith('\tdevice'))
  if (devices.length > 0) {
    if (host === '127.0.0.1') run(adb, ['reverse', `tcp:${PORT}`, `tcp:${PORT}`])
    run(adb, ['install', '-r', apk])
  } else console.log(`no device on adb: open http://${host}:${PORT}/app.apk on it`)
}

function localixd(checkout) {
  const src = resolve(checkout ?? join(mobile, '../../localixd'))
  const target = 'aarch64-unknown-linux-musl'
  const zig = process.env.ZIG_DIR ?? join(homedir(), '.local/zig-aarch64-macos-0.17.0')
  run('cargo', ['zigbuild', '--release', '--locked', '-p', 'localixd', '--target', target], {
    cwd: src,
    env: { ...process.env, PATH: `${zig}:${process.env.PATH}` },
  })
  const cargo = readFileSync(join(src, 'Cargo.toml'), 'utf8').match(/^version = "([^"]+)"/m)?.[1]
  if (!cargo) throw new Error(`no version in ${src}/Cargo.toml`)
  // Newer than the release it was made from, older than the next one.
  const version = `${cargo}.${Math.floor(Date.now() / 1000)}`
  const file = join(site, `localixd-${version}-linux-arm64.gz`)
  writeFileSync(
    file,
    gzipSync(readFileSync(join(src, 'target', target, 'release/localixd')), { level: 9 }),
  )
  hold({
    localixd: { version, file: basename(file), sha256: digest(file), size: statSync(file).size },
  })
  publish()
}

/** Signs a manifest of what this Mac holds, with the repository's pins for the rest. */
function publish() {
  const now = held()
  if (!now.app) throw new Error('nothing to publish yet: run `app` first, a manifest names the app')
  const base = `http://${now.host}:${PORT}`
  const pins = JSON.parse(readFileSync(join(mobile, 'src-tauri/pins.json'), 'utf8'))
  if (now.localixd) {
    const { version, file, sha256, size } = now.localixd
    pins.localixd = { version, url: `${base}/${file}`, sha256, size }
  }
  const pinsFile = join(home, 'pins.json')
  writeFileSync(pinsFile, JSON.stringify(pins, null, 2))
  run('node', [
    join(here, 'update-manifest.mjs'),
    '--dev',
    'true',
    '--key',
    key,
    '--apk',
    join(site, 'app.apk'),
    '--version',
    now.app.version,
    '--code',
    now.app.code,
    '--url',
    `${base}/app.apk`,
    '--pins',
    pinsFile,
    '--out',
    site,
  ])
}

/** A number as two digits, for a time in a file's name. */
const two = (n) => String(n).padStart(2, '0')

/** An APK's name for a download: the product and the time the file was built, MMDD-HHMM. */
function downloadName(file) {
  const at = statSync(file).mtime
  const stamp = `${two(at.getMonth() + 1)}${two(at.getDate())}-${two(at.getHours())}${two(at.getMinutes())}`
  return `localix-code-${stamp}${extname(file)}`
}

function serve() {
  createServer((req, res) => {
    const file = join(site, basename(decodeURIComponent(new URL(req.url, 'http://x').pathname)))
    const found = file !== state && existsSync(file) && statSync(file).isFile()
    console.log(`${found ? 200 : 404} ${req.url}`)
    if (!found) return res.writeHead(404, { connection: 'close' }).end()
    // One answer a connection: the emulator's network does not carry a kept connection the
    // server later closes, and a device asks rarely.
    // A phone's browser keeps a file it is not told the kind of by what it holds: an APK,
    // being a zip, would be saved as one and never offered to install.
    const kind = KINDS[extname(file)] ?? 'application/octet-stream'
    // The APK is saved under the time it was built (localix-code-1209-0201.apk): a phone's
    // Downloads keeps every earlier copy, and one name for all of them opens an old build.
    res.writeHead(200, {
      'content-type': kind,
      ...(kind === KINDS['.apk']
        ? { 'content-disposition': `attachment; filename="${downloadName(file)}"` }
        : {}),
      'content-length': statSync(file).size,
      'cache-control': 'no-store',
      connection: 'close',
    })
    res.end(readFileSync(file))
  }).listen(PORT, '0.0.0.0', () => console.log(`serving ${site} on port ${PORT}`))
}

const [command, ...rest] = process.argv.slice(2)
const flag = (name) => (rest.includes(name) ? rest[rest.indexOf(name) + 1] : undefined)
try {
  if (command === 'key') makeKey()
  else if (command === 'app') app(flag('--host') ?? '127.0.0.1')
  else if (command === 'localixd') localixd(rest[0])
  else if (command === 'serve') serve()
  else {
    console.log(
      readFileSync(fileURLToPath(import.meta.url), 'utf8')
        .split('\n')
        .slice(2, 18)
        .map((l) => l.replace(/^ \* ?/, ''))
        .join('\n'),
    )
    process.exit(2)
  }
} catch (error) {
  console.error(`dev-updates: ${error.message}`)
  process.exit(1)
}
