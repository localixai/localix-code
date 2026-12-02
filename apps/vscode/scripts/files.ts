/**
 * The repository's files as git sees them, tracked and new but never ignored (no node_modules),
 * so every check reads the same set by hand, in a hook and in CI.
 */
import { existsSync } from 'node:fs'

export function repoFiles(): string[] {
  const listed = Bun.spawnSync(['git', 'ls-files', '--cached', '--others', '--exclude-standard'])
  if (listed.exitCode !== 0) {
    throw new Error(`git ls-files failed: ${listed.stderr.toString()}`)
  }
  return listed.stdout
    .toString()
    .split('\n')
    .filter((file) => file.length > 0 && existsSync(file))
    .toSorted()
}

/** Source files of the workspaces (`packages/*`, `apps/*`), tests left out. */
export function workspaceSources(): string[] {
  return repoFiles().filter((file) => /^(packages|apps)\/[^/]+\/src\/.+\.tsx?$/.test(file))
}

/** Lines that are code: not blank, not only a comment. */
export function codeLines(text: string): string[] {
  return text.split('\n').filter((line) => {
    const t = line.trim()
    return t.length > 0 && !t.startsWith('//') && !t.startsWith('*') && !t.startsWith('/*')
  })
}
