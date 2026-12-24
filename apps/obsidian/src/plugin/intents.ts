/**
 * What Obsidian answers its own way over the shared page intents (the runtime's `pageIntents`):
 * files and notes open in its tabs, a `[[link]]` is found as Obsidian finds it, code goes into the
 * note the person is in, and a file is attached with the system's own chooser. The rest (the `@`
 * list's folders, a prompt's chips) is every page's.
 */
import type { ContextRef, HostMessage, Lines, Route, ViewId } from '@localix-code/contracts'
import type { ContextReaders, HostIntents, Log, PageActions } from '@localix-code/runtime'
import { attachAnswers, linkHits, logFailure, pageIntents } from '@localix-code/runtime'
import type { PageIntentDeps } from '@localix-code/runtime'
import { pickFiles } from '@localix-code/ui/pick-files'
import { clipboard } from 'electron'
import type { App } from 'obsidian'
import { MarkdownView } from 'obsidian'

import type { NoteTracker } from './note-tracker.ts'
import type { Notes } from './notes.ts'
import type { Reveal } from './reveal.ts'

export interface ObsidianParts {
  readonly app: App
  readonly tracker: NoteTracker
  readonly notes: Notes
  readonly reveal: Reveal
  readonly log: Log
  /** The problem's buttons this host does. */
  readonly actions: PageActions
}

/** The lines of a note as the person has them in the editor, saved or not, else as on disk. */
export const noteReaders = ({
  tracker,
  reveal,
  app,
}: ObsidianParts): Omit<ContextReaders, 'log'> => ({
  lines: async (path: string, lines: Lines) => {
    const open = tracker.editorOf(path)?.getValue() ?? null
    const file = open === null ? reveal.find(path) : null
    const text = open ?? (file === null ? null : await app.vault.adapter.read(file.path))
    return (
      text
        ?.split('\n')
        .slice(lines.start - 1, lines.end)
        .join('\n') ?? null
    )
  },
})

/** The path a chip points at, with its lines; null for one that is no file. */
function placeOf(ref: ContextRef): { readonly path: string; readonly lines: Lines | null } | null {
  if (!('path' in ref) || ref.path === null) return null
  return { path: ref.path, lines: 'lines' in ref ? ref.lines : null }
}

export function obsidianIntents(
  deps: Omit<PageIntentDeps, 'readers' | 'own' | 'copy' | 'log' | 'actions' | 'rows'>,
  parts: ObsidianParts,
  page: {
    readonly view: ViewId
    readonly route: () => Route | null
    /** The page is up and was given its state. */
    readonly up: () => void
  },
): HostIntents {
  const { reveal, notes, tracker, log } = parts
  const post = (message: HostMessage): void => deps.post(message)
  const open = (path: string, lines: Lines | null, beside: boolean): void =>
    void reveal.file(path, lines, { beside, focus: true }).catch(logFailure(log, `opening ${path}`))
  return pageIntents(
    {
      ...deps,
      log,
      actions: parts.actions,
      readers: noteReaders(parts),
      rows: notes.rows,
      copy: async (text) => clipboard.writeText(text),
      own: () => ({
        ready: () => {
          deps.feed({ kind: 'view.opened', view: page.view, route: page.route() })
          post({ type: 'editor', editor: tracker.now() })
          page.up()
        },
        links: (_view, { base, candidates }) => {
          const found = candidates.map((text) => notes.link(text))
          const paths = candidates.filter((_, at) => found[at] === null)
          const answered = found.filter((hit) => hit !== null)
          if (answered.length > 0) post({ type: 'links', base, hits: answered })
          const folder = base ?? deps.folder()
          if (paths.length === 0 || folder === null) return
          void linkHits(deps.request, folder, paths)
            .then((hits) => post({ type: 'links', base, hits }))
            .catch(logFailure(log, 'resolving links'))
        },
        'file.open': (_view, { path, lines, side }) => open(path, lines, side),
        'file.reveal': (_view, { path }) => reveal.place(path),
        'ref.show': (_view, { ref }) => {
          const place = placeOf(ref)
          if (place === null) return
          if ('lines' in ref) open(place.path, place.lines, false)
          else reveal.place(place.path)
        },
        'code.insert': (_view, { text }) => {
          const view = tracker.leaf()?.view
          if (view instanceof MarkdownView) view.editor.replaceSelection(text)
          else post({ type: 'said', text: 'Open a note to insert into.' })
        },
        ...attachAnswers({
          request: deps.request,
          post,
          log,
          pick: pickFiles,
          said: (text) => post({ type: 'said', text }),
        }),
      }),
    },
    page.view,
  )
}
