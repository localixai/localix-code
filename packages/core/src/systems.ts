/**
 * A system as a localixd release names its build (`<os>-<arch>` in Node's names, `darwin-arm64`,
 * `win32-x64`) put into words for a person: the operating system's own name, its processors after
 * it. A name not known here is shown as the release wrote it.
 */

/** Each operating system a release may name, as people call it. */
const OS_NAMES: Readonly<Record<string, string>> = {
  darwin: 'macOS',
  linux: 'Linux',
  win32: 'Windows',
}

function split(system: string): { readonly os: string; readonly arch: string } {
  const at = system.indexOf('-')
  return at < 0 ? { os: system, arch: '' } : { os: system.slice(0, at), arch: system.slice(at + 1) }
}

/** The operating system's name alone: `win32-arm64` is "Windows". */
export function osName(system: string): string {
  const { os } = split(system)
  return OS_NAMES[os] ?? os
}

/** One system in words: `win32-arm64` is "Windows (arm64)". */
export function systemWords(system: string): string {
  const { arch } = split(system)
  return arch.length > 0 ? `${osName(system)} (${arch})` : osName(system)
}

/** Several systems, each operating system once with its processors: "macOS (arm64, x64) and Linux (x64)". */
export function systemsWords(systems: readonly string[]): string {
  const byOs = new Map<string, string[]>()
  for (const system of systems) {
    const { arch } = split(system)
    const name = osName(system)
    const archs = byOs.get(name) ?? []
    if (arch.length > 0 && !archs.includes(arch)) archs.push(arch)
    byOs.set(name, archs)
  }
  const parts = [...byOs].map(([name, archs]) =>
    archs.length > 0 ? `${name} (${archs.join(', ')})` : name,
  )
  if (parts.length <= 1) return parts.join('')
  return `${parts.slice(0, -1).join(', ')} and ${parts.at(-1) ?? ''}`
}
