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

/**
 * A workspace's own folder: the shared packages (`packages/*`), the editor's apps
 * (`apps/vscode/*`), the phone's page (`apps/mobile`, its TypeScript; its Rust shell in
 * `src-tauri/` keeps Rust's checks) and the browser's extension (`apps/chrome`). The app's own TypeScript (`apps/desktop`: its pages, editor and plugin; `site/`)
 * is outside, under its own checks.
 */
export const WORKSPACE =
  /^(?:packages\/[^/]+|apps\/vscode\/[^/]+|apps\/mobile|apps\/chrome|apps\/web)\//

/** A workspace's tests folder. */
export const WORKSPACE_TESTS =
  /^(?:packages\/[^/]+|apps\/vscode\/[^/]+|apps\/mobile|apps\/chrome|apps\/web)\/tests\//

/** Code a generator wrote from a description (`src/generated/`): read by the compiler, not by these checks. */
const GENERATED = /\/src\/generated\//

/** The checks' own files at the root: these scripts, the configs they read. */
const ROOT_OWN = /^(?:scripts\/[^/]+\.ts|config\/.+|\.dependency-cruiser\.cjs)$/

/** The files the TypeScript workspace's checks hold: its workspaces and its own root files. */
export function workspaceFiles(): string[] {
  return repoFiles().filter(
    (file) => (WORKSPACE.test(file) && !GENERATED.test(file)) || ROOT_OWN.test(file),
  )
}

/** Source files of the workspaces, tests left out. */
export function workspaceSources(): string[] {
  return workspaceFiles().filter((file) => WORKSPACE.test(file) && /\/src\/.+\.tsx?$/.test(file))
}

/** Lines that are code: not blank, not only a comment. */
export function codeLines(text: string): string[] {
  return text.split('\n').filter((line) => {
    const t = line.trim()
    return t.length > 0 && !t.startsWith('//') && !t.startsWith('*') && !t.startsWith('/*')
  })
}
