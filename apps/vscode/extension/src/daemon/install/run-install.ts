/**
 * The install, step by step, pure over its ports so every refusal is tested: the version (given,
 * or `latest`), the signed sums checked against the release key, the build's hash, the unpacked
 * executable run once (it must print its version), and only then the placement. Any failure is an
 * `InstallError` saying why, and nothing is placed; a release with no build for this system is a
 * `NoBuild`, which names the systems it has (read from the signed sums). Placed, the program is
 * run with `browsers`, as localixd's install.sh ends, so the Chromium browsers may start it for
 * Localix Code for Chrome; that step never fails the install.
 */
import { buildFile, builtSystems, listed, parseVersion, RELEASES } from './release.ts'

export class InstallError extends Error {}

/** The release has no build for this system: which it is, and the systems the release has. */
export class NoBuild extends InstallError {
  constructor(
    readonly version: string,
    readonly system: string,
    readonly systems: readonly string[],
  ) {
    super(`localixd ${version} has no build for ${system}: nothing was installed`)
  }
}

const MAX_BUILD_BYTES = 200 * 1024 * 1024
const MAX_TEXT_BYTES = 1024 * 1024

export interface InstallPorts {
  /** `<os>-<arch>`, as a release names a build; the sums say whether it has one. */
  system(): Promise<string>
  /** `onFraction`: how far the body is (0 to 1), where the server says its length. */
  fetch(url: string, maxBytes: number, onFraction?: (fraction: number) => void): Promise<Uint8Array>
  /** Whether the sums carry the release key's signature. */
  verify(sums: Uint8Array, signature: Uint8Array): Promise<boolean>
  sha256(bytes: Uint8Array): string
  gunzip(bytes: Uint8Array): Promise<Uint8Array>
  /** Writes the executable to the work folder (0755); its path. */
  stage(bytes: Uint8Array): Promise<string>
  /** What `<path> --version` prints, run with a home of its own in the work folder. */
  runVersion(path: string): Promise<string>
  /** Places the checked executable; the link's path. */
  place(staged: string, version: string): Promise<string>
  /** Runs `<path> browsers`; rejects with why it failed. */
  browsers(path: string): Promise<void>
  /** What the install is doing, and how far it is (0 to 100). */
  progress(text: string, share: number): void
}

export interface Installed {
  readonly version: string
  readonly path: string
  /**
   * Why the browsers cannot start it (`browsers` failed: a release older than that command does
   * not know it), for the log; null when they can.
   */
  readonly browsers: string | null
}

/** Where each step starts on the progress bar (0 to 100); the download fills up to the check. */
const STEPS = { find: 0, sign: 5, download: 15, check: 85, place: 93 } as const

const text = (bytes: Uint8Array): string => new TextDecoder().decode(bytes)

async function versionOf(ports: InstallPorts, wanted: string | null): Promise<string> {
  const raw = wanted ?? text(await ports.fetch(`${RELEASES}/latest`, MAX_TEXT_BYTES))
  const version = parseVersion(raw)
  if (version === null) throw new InstallError(`${raw.trim()} is not a version`)
  return version
}

export async function runInstall(
  ports: InstallPorts,
  wanted: string | null = null,
): Promise<Installed> {
  ports.progress('Finding the latest version', STEPS.find)
  const version = await versionOf(ports, wanted)
  const system = await ports.system()
  const base = `${RELEASES}/${version}`
  ports.progress(`Checking the signature of localixd ${version}`, STEPS.sign)
  const sums = await ports.fetch(`${base}/SHA256SUMS`, MAX_TEXT_BYTES)
  const signature = await ports.fetch(`${base}/SHA256SUMS.sig`, MAX_TEXT_BYTES)
  if (!(await ports.verify(sums, signature))) {
    throw new InstallError(
      "the release's signature is not the release key's: nothing was installed",
    )
  }
  const file = buildFile(version, system)
  const expected = listed(text(sums), file)
  if (expected === null) throw new NoBuild(version, system, builtSystems(text(sums), version))
  ports.progress(`Downloading localixd ${version}`, STEPS.download)
  const packed = await ports.fetch(`${base}/${file}`, MAX_BUILD_BYTES, (fraction) =>
    ports.progress(
      `Downloading localixd ${version}`,
      STEPS.download + fraction * (STEPS.check - STEPS.download),
    ),
  )
  if (ports.sha256(packed) !== expected) {
    throw new InstallError(`${file} is not the file that was signed: nothing was installed`)
  }
  const staged = await ports.stage(await ports.gunzip(packed))
  ports.progress(`Checking that localixd ${version} runs here`, STEPS.check)
  if ((await ports.runVersion(staged)).trim() !== version) {
    throw new InstallError(`localixd ${version} does not run here: nothing was installed`)
  }
  ports.progress(`Installing localixd ${version}`, STEPS.place)
  const path = await ports.place(staged, version)
  const browsers = await ports.browsers(path).then(
    () => null,
    (error: unknown) => (error instanceof Error ? error.message : String(error)),
  )
  return { version, path, browsers }
}
