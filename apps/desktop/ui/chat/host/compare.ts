//! A turn's changes shown in the window, as the editor shows them in its diff view: each file's
//! text before and after made a patch here (the shared `createPatch`, the whole file as context,
//! so the page folds what did not change), and the window opens a Changes tab of them
//! (`llx: 'compare'`): one file's change, or every file of a turn, each under its path.
import { createPatch } from '@localix-code/patch'
import type { EffectPorts } from '@localix-code/runtime'

type Send = (ask: { readonly llx: string } & Readonly<Record<string, unknown>>) => void

/** One file of a comparison, as the window takes it. */
interface Compared {
  readonly path: string
  readonly patch: string
  readonly added: number
  readonly removed: number
}

function compared(path: string, before: string, after: string): Compared {
  const { patch, added, removed } = createPatch(path, before, after, Infinity)
  return { path, patch, added, removed }
}

/** The ports that show a change: the window's Changes tab, asked through `send`. */
export function comparePorts(send: Send): Required<Pick<EffectPorts, 'diff' | 'changes'>> {
  return {
    diff: async (path, title, before, after) =>
      send({ llx: 'compare', title, files: [compared(path, before, after)] }),
    changes: async (title, files) =>
      send({ llx: 'compare', title, files: files.map((file) => compared(file.path, file.before, file.after)) }),
  }
}
