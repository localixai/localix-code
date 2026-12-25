/**
 * The files of every project a page opened, one port per machine and project for as long as the
 * page's windows live. The ui keeps a file's draft by its project's port (`editor/drafts.ts`), so
 * the text a person typed and did not save lives exactly as long as that port: the port stays the
 * same while the window pool (`window-pool.ts`) lets the project's readers, or the machine's whole
 * window, go and builds them again. What it holds of a project not in use is its drafts alone.
 */
import { workspaceOf } from '@localix-code/runtime'

type Readers = ReturnType<typeof workspaceOf>
type Files = Readers['files']

interface KeptPort {
  readonly port: Files
  /** The files the port reaches now. */
  readonly reach: (files: Files) => void
}

/** A port that stays the same over the files it reaches. */
function keptPort(first: Files): KeptPort {
  let now = first
  return {
    reach: (files) => {
      now = files
    },
    port: {
      get root() {
        return now.root
      },
      open: (path) => now.open(path),
      bytes: (path) => now.bytes(path),
      stamp: (path) => now.stamp(path),
      read: (path, span, heard) => now.read(path, span, heard),
      download: (path, hooks) => now.download(path, hooks),
      save: (path, text, base) => now.save(path, text, base),
      create: (path, what) => now.create(path, what),
      rename: (from, to) => now.rename(from, to),
      copy: (from, to) => now.copy(from, to),
      upload: (path, data) => now.upload(path, data),
      remove: (path) => now.remove(path),
      search: (query) => now.search(query),
    },
  }
}

/** The files of a project whose machine's window was let go: nothing of that window is held. */
const away = (root: string): Files =>
  workspaceOf(() => Promise.reject(new Error('This computer is not connected.')), root).files

export class KeptFiles {
  private readonly machines = new Map<string, Map<string, KeptPort>>()

  /** `readers` of `project` on `machine`, their files the project's one port. */
  of(machine: string, project: string, readers: Readers): Readers {
    const projects = this.machines.get(machine) ?? new Map<string, KeptPort>()
    this.machines.set(machine, projects)
    const kept = projects.get(project) ?? keptPort(readers.files)
    projects.set(project, kept)
    kept.reach(readers.files)
    return { ...readers, files: kept.port }
  }

  /** The window of `machine` was let go: its projects' ports stay, and reach nothing. */
  away(machine: string): void {
    for (const { port, reach } of this.machines.get(machine)?.values() ?? []) reach(away(port.root))
  }

  /** The page's windows end, and what was typed in them with them. */
  clear(): void {
    this.machines.clear()
  }
}
