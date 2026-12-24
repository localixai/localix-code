/**
 * What a localixd release is, pure, as the daemon's `install.sh` reads one (that script is the
 * source of truth; a test holds the key to it): where releases are, the release key whose
 * signature `SHA256SUMS` must carry, the system name of a build, what a version is, a file's hash
 * in the sums, which systems the sums list a build for, and which of two versions is newer.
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

/**
 * This system as a release names its build, `<os>-<arch>` in Node's names (`darwin-arm64`,
 * `linux-x64`, `win32-arm64`), as npm's platform packages are named too. `translated`: the editor
 * runs under Rosetta on Apple silicon (it says x64), where the native build is taken. Whether a
 * release has a build for it is the release's sums to say (`builtSystems`), never a table here.
 */
export function systemName(platform: string, arch: string, translated: boolean): string {
  const cpu = platform === 'darwin' && translated ? 'arm64' : arch
  return `${platform}-${cpu}`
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

/** A build's system name, `<os>-<arch>`: nothing else is taken from the sums into a message. */
const SYSTEM = /^[a-z0-9]+-[a-z0-9]+$/

/** The systems the sums of release `version` list a build for, in their order. */
export function builtSystems(sums: string, version: string): readonly string[] {
  const prefix = `localixd-${version}-`
  const systems: string[] = []
  for (const line of sums.split('\n')) {
    const fields = line.trim().split(/\s+/)
    const name = fields.length === 2 ? (fields[1] ?? '') : ''
    if (!name.startsWith(prefix) || !name.endsWith('.gz')) continue
    const system = name.slice(prefix.length, -'.gz'.length)
    if (SYSTEM.test(system)) systems.push(system)
  }
  return systems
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
