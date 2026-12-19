/**
 * What a chat asks of the workspace around it in a page that draws one (the web): a file opened
 * as a tab, a file or folder shown in the Files tree, a terminal brought forward, the Git view (or
 * the Git view with its branch menu open, as the branch chip asks), a turn's changes as a tab, an address in a new browser tab. The runtime reads them from the chat's
 * intents (`file.open`, `file.reveal`, `ref.show`, the `diff` and `changes` effects); the ui's
 * workspace carries them out. Paths are the project's own (`''` is the project).
 */
import type { Lines } from './context.ts'
import type { DiffFile } from './transcript.ts'

export type WorkspaceAsk =
  | { readonly kind: 'file'; readonly path: string; readonly lines: Lines | null }
  | { readonly kind: 'reveal'; readonly path: string }
  | { readonly kind: 'terminal'; readonly terminal: string }
  | { readonly kind: 'git' }
  | { readonly kind: 'branches' }
  | { readonly kind: 'compare'; readonly title: string; readonly files: readonly DiffFile[] }
  | {
      readonly kind: 'image'
      readonly mime: string
      readonly data: string
      readonly name: string | null
    }
  | { readonly kind: 'link'; readonly url: string }
