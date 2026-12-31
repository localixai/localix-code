/**
 * What the workspace's checks share. The repository's files as git sees them, tracked and new but
 * never ignored (no node_modules), so every check reads the same set by hand, in a hook and in CI;
 * the table of layers; and how a check says what it found.
 */
import { existsSync } from 'node:fs'
import { createRequire } from 'node:module'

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
 * (`apps/vscode/*`), the browser's extension (`apps/chrome`), the notes app's plugin (`apps/obsidian`), the design app's (`apps/figma`), the catalogue and the one product
 * (`apps/web`: the page, in a browser and in its shell's builds for the Mac and the phone);
 * `site/` is outside.
 */
export const WORKSPACE =
  /^(?:packages\/[^/]+|apps\/vscode\/[^/]+|apps\/chrome|apps\/embed|apps\/obsidian|apps\/figma|apps\/web|apps\/catalog)\//

/** A workspace's tests folder. */
export const WORKSPACE_TESTS = new RegExp(`${WORKSPACE.source}tests/`)

/** A workspace's place in the table: its folder, its layer, and what it may depend on. */
interface Place {
  readonly dir: string
  readonly layer: number
  readonly uses: readonly string[]
  readonly npm: readonly string[] | '*'
}

/** The table of layers, by the workspaces' names (`config/layers.cjs`). */
export const layers = createRequire(import.meta.url)('../config/layers.cjs') as Record<
  string,
  Place
>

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

/** What `file` holds; null, it has gone since the files were listed: another run's probe, an editor's own file. */
export async function textOf(file: string): Promise<string | null> {
  try {
    return await Bun.file(file).text()
  } catch (error) {
    if (existsSync(file)) throw error
    return null
  }
}

/** Lines that are code: not blank, not only a comment. */
export function codeLines(text: string): string[] {
  return text.split('\n').filter((line) => {
    const t = line.trim()
    return t.length > 0 && !t.startsWith('//') && !t.startsWith('*') && !t.startsWith('/*')
  })
}

/** Ends the check `name`: what it `found` is printed and fails it, else `ok` says what it held. */
export function report(name: string, found: readonly string[], ok: string): void {
  if (found.length > 0) {
    console.error(`${name}:\n${found.join('\n')}`)
    process.exit(1)
  }
  console.log(`${name} ok: ${ok}`)
}
