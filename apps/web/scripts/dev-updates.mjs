#!/usr/bin/env node
/**
 * dev-updates.mjs
 * Serves a dev build of Localix Code's app (`LOCALIX_CODE_CHANNEL=dev`, the update crate's
 * `build.rs`) its updates from this Mac, on Android and on macOS, so the app's own update and an
 * unreleased localixd reach it through the app's updater: the same manifest, download, digest,
 * signature, installer or restart, and servers' steps as a release, signed by a test key only a
 * dev build trusts. Nothing here touches a prod build or the published channel.
 *
 *   node scripts/dev-updates.mjs key                        the test key, made once
 *   node scripts/dev-updates.mjs app [--version <v>] [--host <ip>] [--install false]
 *                                                           build the dev APK, publish it, install it
 *   node scripts/dev-updates.mjs mac [--version <v>] [--host <ip>] [--publish false]
 *                                                           build the dev Mac app, publish it
 *   node scripts/dev-updates.mjs localixd [checkout]        build localixd from a checkout, publish it
 *   node scripts/dev-updates.mjs serve                      serve what is published, on port 8766
 *
 * Its files are in `$LOCALIX_CODE_DEV_HOME`, `~/.localix-code-dev/web` when unset. `--version`
 * builds the app as that version (newer than the one installed, to see an update offered);
 * `--install false` publishes without installing. Each Mac build is kept, signed ad hoc, in
 * `mac/<version>/Localix Code.app` there, to be put on a Mac by hand; `--publish false` keeps one
 * without offering it (the older build an update starts from). `--host` is the Mac as the device
 * reaches it: when not given, the device's own 127.0.0.1 (`adb reverse` carries a phone's to the
 * Mac). The daemon is this repository's `localixd/` when no checkout is given, built as its
 * release builds it.
 */
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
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
  '.zip': 'application/zip',
}
const here = dirname(fileURLToPath(import.meta.url))
const web = resolve(here, '..')
const home = process.env.LOCALIX_CODE_DEV_HOME ?? join(homedir(), '.localix-code-dev/web')
const key = join(home, 'update-key')
const site = join(home, 'site')
const state = join(site, 'state.json')
const sdk = process.env.ANDROID_HOME ?? join(homedir(), 'Library/Android/sdk')
const adb = join(sdk, 'platform-tools/adb')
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

/** Builds the dev app (as `version` when given), publishes it, and installs it unless told not. */
function app({ host, version, install }) {
  makeKey()
  const env = {
    ...process.env,
    LOCALIX_CODE_CHANNEL: 'dev',
    LOCALIX_CODE_DEV_HOST: host,
    LOCALIX_CODE_DEV_HOME: home,
    ANDROID_HOME: sdk,
    NDK_HOME: process.env.NDK_HOME ?? join(sdk, 'ndk/29.0.14206865'),
  }
  const args = ['run', 'tauri', 'android', 'build', '--debug', '--apk', '--target', 'aarch64']
  if (version !== undefined) {
    const overlay = join(home, 'version.conf.json')
    writeFileSync(overlay, JSON.stringify({ version }))
    args.push('--config', overlay)
  }
  run('bun', args, { cwd: web, env })
  const built = join(web, 'src-tauri/gen/android/app/build/outputs/apk/universal/debug')
  const apk = join(site, 'app.apk')
  writeFileSync(apk, readFileSync(join(built, 'app-universal-debug.apk')))
  const props = readFileSync(join(web, 'src-tauri/gen/android/app/tauri.properties'), 'utf8')
  const named = props.match(/versionName=(\S+)/)?.[1]
  const code = props.match(/versionCode=(\d+)/)?.[1] ?? '1'
  if (named === undefined) throw new Error('no versionName in tauri.properties')
  hold({ host, app: { version: named, code } })
  publish()
  if (install) {
    if (host === '127.0.0.1') run(adb, ['reverse', `tcp:${PORT}`, `tcp:${PORT}`])
    run(adb, ['install', '-r', apk])
  }
}

/** Builds the dev Mac app (as `version` when given), keeps it signed ad hoc, and publishes it
 *  unless told not. */
function mac({ host, version, publish: offer }) {
  makeKey()
  const env = {
    ...process.env,
    LOCALIX_CODE_CHANNEL: 'dev',
    LOCALIX_CODE_DEV_HOST: host,
    LOCALIX_CODE_DEV_HOME: home,
  }
  const args = ['run', 'tauri', 'build', '--debug', '--bundles', 'app']
  if (version !== undefined) {
    const overlay = join(home, 'version.conf.json')
    writeFileSync(overlay, JSON.stringify({ version }))
    args.push('--config', overlay)
  }
  run('bun', args, { cwd: web, env })
  const built = join(web, 'src-tauri/target/debug/bundle/macos/Localix Code.app')
  const named = JSON.parse(readFileSync(join(web, 'src-tauri/tauri.conf.json'), 'utf8')).version
  const as = version ?? named
  const kept = join(home, 'mac', as, 'Localix Code.app')
  rmSync(kept, { recursive: true, force: true })
  mkdirSync(dirname(kept), { recursive: true })
  cpSync(built, kept, { recursive: true, verbatimSymlinks: true })
  // A bundle signed by no one is refused by the system's notices; ad hoc is a dev build's own.
  run('/usr/bin/codesign', ['-s', '-', '--force', '--deep', kept])
  console.log(`kept: ${kept}`)
  if (offer) {
    hold({ host, mac: { version: as, app: kept } })
    publish()
  }
}

function localixd(checkout) {
  const src = resolve(checkout ?? join(web, '../../localixd'))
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
  if (!now.app && !now.mac)
    throw new Error('nothing to publish yet: run `app` or `mac` first, a manifest names an app')
  const base = `http://${now.host}:${PORT}`
  const pins = JSON.parse(readFileSync(join(web, 'src-tauri/plugins/phone/pins.json'), 'utf8'))
  if (now.localixd) {
    const { version, file, sha256, size } = now.localixd
    pins.localixd = { version, url: `${base}/${file}`, sha256, size }
  }
  const pinsFile = join(home, 'pins.json')
  writeFileSync(pinsFile, JSON.stringify(pins, null, 2))
  const android = now.app
    ? { apk: join(site, 'app.apk'), code: now.app.code, url: `${base}/app.apk` }
    : {}
  const apple = now.mac
    ? {
        'mac-app': now.mac.app,
        'mac-version': now.mac.version,
        'mac-url': `${base}/localix-code-${now.mac.version}-darwin-aarch64.zip`,
      }
    : {}
  const given = {
    dev: 'true',
    key,
    version: now.app?.version ?? now.mac.version,
    ...android,
    ...apple,
    pins: pinsFile,
    out: site,
  }
  const args = Object.entries(given).flatMap(([name, value]) => [`--${name}`, value])
  run('node', [join(here, 'update-manifest.mjs'), ...args])
}

function serve() {
  createServer((req, res) => {
    const file = join(site, basename(decodeURIComponent(new URL(req.url, 'http://x').pathname)))
    const found = file !== state && existsSync(file) && statSync(file).isFile()
    console.log(`${found ? 200 : 404} ${req.url}`)
    if (!found) {
      res.writeHead(404, { connection: 'close' }).end()
      return
    }
    // One answer a connection: the emulator's network does not carry a kept connection the
    // server later closes, and a device asks rarely.
    res.writeHead(200, {
      'content-type': KINDS[extname(file)] ?? 'application/octet-stream',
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
  else if (command === 'app')
    app({
      host: flag('--host') ?? '127.0.0.1',
      version: flag('--version'),
      install: flag('--install') !== 'false',
    })
  else if (command === 'mac')
    mac({
      host: flag('--host') ?? '127.0.0.1',
      version: flag('--version'),
      publish: flag('--publish') !== 'false',
    })
  else if (command === 'localixd') localixd(rest[0])
  else if (command === 'serve') serve()
  else {
    console.log(
      readFileSync(fileURLToPath(import.meta.url), 'utf8')
        .split('\n')
        .slice(2, 25)
        .map((l) => l.replace(/^ \* ?/, ''))
        .join('\n'),
    )
    process.exit(2)
  }
} catch (error) {
  console.error(`dev-updates: ${error.message}`)
  process.exit(1)
}
