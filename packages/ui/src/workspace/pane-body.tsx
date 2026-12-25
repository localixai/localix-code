/**
 * What a pane draws of its document: a file's editor, a picture, film or sound, a diff, a web page, a turn's
 * changes, the project's board, a device's screen, or a terminal once localixd shows it there. The tab in front of a session of one
 * document draws it in the main pane (`MAIN_PANE`, shown by the centre); a pane of a split names
 * its own by its document's key, asks localixd to show its terminal there sized to it as it comes
 * and lets it go as it leaves, and sends its own pane with every terminal intent, so each pane has
 * its own size, history and find.
 */
import type { Intent } from '@localix-code/contracts'
import { MAIN_PANE, shownId, shownIn } from '@localix-code/contracts'
import type { ReactNode } from 'react'
import { useCallback, useEffect, useRef } from 'react'

import { BoardDoc } from '../board/board-view.tsx'
import { PartBoundary } from '../controls/part-boundary.tsx'
import { FileEditor } from '../editor/file-editor.tsx'
import { played } from '../files/media.ts'
import { MediaView } from '../files/media-view.tsx'
import type { PageStore } from '../page/store.ts'
import { initialTerminalSize, keptFont as terminalFont } from '../terminals/terminal-pad.ts'
import { TerminalView } from '../terminals/terminal-view.tsx'
import { TerminalDrop } from './doc-drag.tsx'
import { CompareDoc, DiffDoc, ImageDoc } from './doc-view.tsx'
import type { Doc, WorkDocs } from './docs.ts'
import { byKind, deviceChosen } from './docs.ts'
import type { WorkspaceReaders } from './readers.ts'
import { usePageSelector } from './snapshot.ts'
import { DeviceDoc } from '../device/device-doc.tsx'
import { OlderService } from '../device/older-service.tsx'
import { WebDoc } from '../web/web-doc.tsx'

/** The terminal intents a pane names itself in; the rest are the terminal's own. */
const PANED: ReadonlySet<string> = new Set([
  'term.keys',
  'term.size',
  'term.scroll',
  'term.find',
  'term.hide',
])

/** `post` with each terminal intent of the pane named `pane`. */
const panePost =
  (post: (intent: Intent) => void, pane: string) =>
  (intent: Intent): void =>
    post(PANED.has(intent.type) ? ({ ...intent, pane } as Intent) : intent)

export interface PaneBodyProps {
  readonly doc: Doc
  /** The pane it is drawn in: `MAIN_PANE` for a tab alone, its document's key in a split. */
  readonly pane: string
  readonly store: PageStore
  readonly readers: WorkspaceReaders
  readonly changed: unknown
  /** The session's documents changed from within one (a device chosen in its tab). */
  readonly change: (how: (now: WorkDocs) => WorkDocs) => void
}

/** Terminal `id` in the split's pane `pane`: shown there as it comes, let go of as it leaves. */
function PaneTerminal(props: {
  readonly id: string
  readonly pane: string
  readonly store: PageStore
}) {
  const { id, pane, store } = props
  const { terminals, ready } = usePageSelector(store, ({ view }) => ({
    terminals: view.terminals,
    ready: view.connection.phase === 'ready',
  }))
  const shown = shownIn(terminals, pane)
  const showing = shownId(shown) === id
  const box = useRef<HTMLDivElement>(null)
  const post = useCallback(
    (intent: Intent) => panePost(store.host.post, pane)(intent),
    [store, pane],
  )
  // Detach only when the pane unmounts or switches terminal id — never on a transient disconnect,
  // so `terminalsConnected` keeps the last screen drawn while recovering instead of a blank screen.
  useEffect(() => () => store.host.post({ type: 'term.hide', pane }), [store, pane, id])
  useEffect(() => {
    // Asked of localixd only once it answers: a call before is dropped, and the pane stays blank.
    if (!ready || showing) return
    const size = initialTerminalSize(terminalFont(), box.current?.getBoundingClientRect())
    store.host.post({ type: 'term.show', pane, id, ...size })
  }, [ready, showing, store, pane, id])
  const entry = terminals.list?.find((each) => each.id === id) ?? null
  return (
    <div ref={box} className="absolute inset-0">
      {shown !== null && shownId(shown) === id ? (
        <TerminalDrop post={post}>
          <TerminalView key={id} shown={shown} entry={entry} post={post} frame="pane" />
        </TerminalDrop>
      ) : null}
    </div>
  )
}

/** Terminal `id` in the main pane, once the centre has had localixd show it there. */
function MainTerminal(props: { readonly id: string; readonly store: PageStore }) {
  const terminals = usePageSelector(props.store, ({ view }) => view.terminals)
  const shown = shownIn(terminals, MAIN_PANE)
  if (shown === null || shownId(shown) !== props.id) return null
  const entry = terminals.list?.find((each) => each.id === props.id) ?? null
  const { post } = props.store.host
  return (
    <TerminalDrop post={post}>
      <TerminalView key={props.id} shown={shown} entry={entry} post={post} frame="pane" />
    </TerminalDrop>
  )
}

export function PaneBody(props: PaneBodyProps) {
  const { doc, pane, store, readers, changed } = props
  const terminal = (id: string) =>
    pane === MAIN_PANE ? (
      <MainTerminal id={id} store={store} />
    ) : (
      <PaneTerminal id={id} pane={pane} store={store} />
    )
  return (
    <PartBoundary resetKey={pane} label="This pane could not be drawn.">
      {byKind<ReactNode>(doc, {
        file: (d) =>
          played(d.path) ? (
            <MediaView files={readers.files} path={d.path} changed={changed} />
          ) : (
            <FileEditor files={readers.files} path={d.path} changed={changed} />
          ),
        diff: (d) => <DiffDoc readers={readers} path={d.path} changed={changed} />,
        terminal: (d) => terminal(d.id),
        compare: (d) => <CompareDoc id={d.id} />,
        image: (d) => <ImageDoc id={d.id} />,
        board: () => <BoardDoc store={store} />,
        page: (d) => <WebDoc id={d.id} url={d.url} />,
        device: (d) => (
          <DeviceDoc
            id={d.id}
            choose={(id) => props.change((now) => deviceChosen(now, id))}
            older={<OlderService store={store} />}
          />
        ),
      })}
    </PartBoundary>
  )
}
