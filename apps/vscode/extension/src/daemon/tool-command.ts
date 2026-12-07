/**
 * A program the extension runs (`npm`, `npx`, `node`, `git`) as a command line that starts with
 * literal arguments and no shell, pure but for the probe the caller passes.
 *
 * On macOS and Linux it is the first executable of that name on the search `PATH`. Windows runs
 * only a name its `PATHEXT` allows, and Node starts a `.cmd` or `.bat` only through `cmd.exe`,
 * whose quoting is not literal; so there an `.exe` (or `.com`) runs as it is, npm's own shims
 * (`npm.cmd`, `npx.cmd`) are replaced by what they do, the `node` beside them (else the one on
 * the `PATH`, as the shim itself chooses) running npm's script from that folder's
 * `node_modules\npm\bin`, and any other script is passed over.
 */
import { posix, win32 } from 'node:path'

export interface ToolCommand {
  readonly command: string
  /** What goes before the caller's own arguments: npm's script, when node runs it. */
  readonly args: readonly string[]
}

export interface ToolSearch {
  /** `process.platform`. */
  readonly platform: string
  /** The folders to look in, in order. */
  readonly dirs: readonly string[]
  /** Windows' `PATHEXT`: the extensions that make a file a program there. */
  readonly pathExt: string
  /** Whether a file is there (and, off Windows, executable). */
  readonly isFile: (path: string) => Promise<boolean>
}

/** npm's shims on Windows, and the script in `node_modules\npm\bin` each one runs. */
const NPM_SCRIPTS: Readonly<Record<string, string>> = { npm: 'npm-cli.js', npx: 'npx-cli.js' }

/** The extensions Windows runs directly, without a shell. */
const DIRECT = new Set(['.exe', '.com'])

const DEFAULT_PATHEXT = '.COM;.EXE;.BAT;.CMD'

/** The command line for `name`, or null when no runnable one is in the search's folders. */
export function resolveTool(name: string, search: ToolSearch): Promise<ToolCommand | null> {
  return search.platform === 'win32' ? onWindows(name, search) : onUnix(name, search)
}

async function onUnix(name: string, search: ToolSearch): Promise<ToolCommand | null> {
  for (const dir of search.dirs) {
    const path = posix.join(dir, name)
    if (await search.isFile(path)) return { command: path, args: [] }
  }
  return null
}

function extensions(pathExt: string): readonly string[] {
  const listed = (pathExt.length > 0 ? pathExt : DEFAULT_PATHEXT)
    .split(';')
    .map((ext) => ext.trim().toLowerCase())
  return [...new Set(listed.filter((ext) => ext.startsWith('.')))]
}

async function onWindows(name: string, search: ToolSearch): Promise<ToolCommand | null> {
  for (const dir of search.dirs) {
    for (const ext of extensions(search.pathExt)) {
      const path = win32.join(dir, `${name}${ext}`)
      if (!(await search.isFile(path))) continue
      if (DIRECT.has(ext)) return { command: path, args: [] }
      const shim = await npmShim(name, dir, search)
      if (shim !== null) return shim
    }
  }
  return null
}

/** npm's `.cmd` shim in `dir` as node running npm's script; null for any other script. */
async function npmShim(name: string, dir: string, search: ToolSearch): Promise<ToolCommand | null> {
  const script = NPM_SCRIPTS[name]
  if (script === undefined) return null
  const cli = win32.join(dir, 'node_modules', 'npm', 'bin', script)
  if (!(await search.isFile(cli))) return null
  const beside = win32.join(dir, 'node.exe')
  if (await search.isFile(beside)) return { command: beside, args: [cli] }
  const node = await onWindows('node', search)
  return node === null ? null : { command: node.command, args: [...node.args, cli] }
}
