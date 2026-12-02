/**
 * What a localixd release is, pure, exactly as the daemon's `install.sh` reads one (that script
 * is the source of truth; a test holds this copy to it): where releases are, the release key
 * whose signature `SHA256SUMS` must carry, the system name of a build, what a version is, a file's
 * hash in the sums, and which of two versions is newer.
 */

/** The release key's public half: `RELEASE_KEY` in localixd's `install.sh`. */
export const RELEASE_KEY =
  'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIK5CuI8tXq/x7kk80Jfo+zFAY5yprwcOv1uasCxYLHkt'
export const NAMESPACE = 'localixd-release'
export const RELEASES = 'https://dl.localix.ai/localixd'

/** The allowed-signers line `ssh-keygen -Y verify` reads the key from. */
export function signersLine(): string {
  return `${NAMESPACE} namespaces="${NAMESPACE}" ${RELEASE_KEY}\n`
}

const OS: Readonly<Record<string, string>> = { darwin: 'darwin', linux: 'linux' }
const ARCH: Readonly<Record<string, string>> = { arm64: 'arm64', x64: 'x64' }

export type SystemName =
  | { readonly ok: true; readonly name: string }
  | { readonly ok: false; readonly reason: string }

/**
 * This system as a release names it, `<os>-<arch>`. `translated`: the editor runs under Rosetta
 * on Apple silicon (it says x64), where the native build is taken.
 */
export function systemName(platform: string, arch: string, translated: boolean): SystemName {
  const os = OS[platform]
  if (os === undefined) {
    return {
      ok: false,
      reason: `${platform} is not supported yet: localixd runs on macOS and Linux`,
    }
  }
  const cpu = os === 'darwin' && translated ? 'arm64' : ARCH[arch]
  if (cpu === undefined) return { ok: false, reason: `${arch} is not supported: arm64 and x64 are` }
  return { ok: true, name: `${os}-${cpu}` }
}

/** The first line of `latest`, if it is a version: three numbers, so nothing else enters a path. */
export function parseVersion(text: string): string | null {
  const version = (text.split('\n')[0] ?? '').replaceAll(/\s/g, '')
  return /^\d+\.\d+\.\d+$/.test(version) ? version : null
}

/** The SHA-256 the sums give `name` (a line of exactly two fields), or null. */
export function listed(sums: string, name: string): string | null {
  for (const line of sums.split('\n')) {
    const fields = line.trim().split(/\s+/)
    if (fields.length === 2 && fields[1] === name) return fields[0] ?? null
  }
  return null
}

/** The build's file name in a release. */
export function buildFile(version: string, system: string): string {
  return `localixd-${version}-${system}.gz`
}

/** Whether `candidate` is a newer version than `current`; anything not a version is not newer. */
export function isNewer(candidate: string, current: string): boolean {
  const a = parseVersion(candidate)?.split('.').map(Number)
  const b = parseVersion(current)?.split('.').map(Number)
  if (a === undefined || b === undefined) return false
  for (let index = 0; index < 3; index += 1) {
    const diff = (a[index] ?? 0) - (b[index] ?? 0)
    if (diff !== 0) return diff > 0
  }
  return false
}
