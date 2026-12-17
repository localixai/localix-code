/**
 * The host's own ways with a project's entries and tabs, gathered once for the tree's menu and the
 * tabs' (docs/ui.md): a folder opened as a project (where the host opens other projects), a
 * terminal there, the entry shown in the Finder or opened in its default app (where the host's
 * machine is this computer, `OnDisk`), and its path typed into the terminal in sight, greyed while
 * none is.
 */
import type { FilesPort } from '../files/files-port.ts'
import { remoteDownloader } from '../files/download-file.ts'
import type { TreeWays } from '../files/tree-manage.tsx'
import { shellQuoted } from '../drag/rules.ts'
import type { PageStore } from '../page/store.ts'
import { terminalOf } from './docs.ts'
import type { WorkDocs } from './docs.ts'
import { frontOf } from './docs.ts'

/** What the host does with a path on its own computer: the localixd it reaches runs there. */
export interface OnDisk {
  /** Shows the file or folder in the Finder, chosen. */
  readonly reveal: (path: string) => void
  /** Opens the file in the app the system opens it with. */
  readonly open: (path: string) => void
  /** The system's own panel for choosing a folder, `message` at its head: the path chosen, none
   *  when cancelled. */
  readonly chooseFolder: (message: string) => Promise<string | null>
}

export function treeWays(of: {
  readonly store: PageStore
  readonly files: FilesPort
  readonly docs: WorkDocs
  /** The chat covers the documents (one pane, the chat in front): no terminal is in sight. */
  readonly chatFront: boolean
  readonly addIn: (cwd: string) => void
  readonly openProject?: ((path: string) => void) | undefined
  readonly onDisk?: OnDisk | undefined
}): TreeWays {
  const front = frontOf(of.docs)
  const inSight = !of.chatFront && front !== null && terminalOf(front) !== null
  const download = remoteDownloader(of.files, of.onDisk)
  return {
    newTerminal: of.addIn,
    give: inSight
      ? (path) =>
          of.store.host.post({
            type: 'term.keys',
            keys: [{ type: 'paste', text: `${shellQuoted(path)} ` }],
          })
      : null,
    ...(of.openProject ? { openProject: of.openProject } : {}),
    ...(of.onDisk ? { reveal: of.onDisk.reveal, openOutside: of.onDisk.open } : {}),
    ...(download ? { download } : {}),
  }
}
