/**
 * Open Folder… of a window: where the folders are this computer's (`onDisk`, the Mac's app on its
 * own machine) the system's own panel, its folder opened as the project and nothing when
 * cancelled; elsewhere (another machine, a phone's server, a browser) the window's own folder
 * browser, which walks the machine through its localixd. A panel that fails says why and gives
 * way to the folder browser, so Open Folder… always opens something.
 */
import type { OnDisk } from '@localix-code/ui'

/** What the panel's message says at its head. */
const MESSAGE = 'Choose a folder to open as a project'

export function openFolderWith(
  onDisk: OnDisk | undefined,
  to: {
    readonly project: (path: string) => void
    readonly walk: () => void
    readonly warn: (text: string) => void
  },
): () => void {
  if (onDisk === undefined) return to.walk
  return () =>
    void onDisk.chooseFolder(MESSAGE).then(
      (path) => {
        if (path !== null) to.project(path)
      },
      (error: unknown) => {
        to.warn(`the folder panel did not open: ${String(error)}`)
        to.walk()
      },
    )
}
