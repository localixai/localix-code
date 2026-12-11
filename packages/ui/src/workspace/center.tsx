/**
 * The centre of a work session: its documents as tabs (files, diffs, terminals), the one in front
 * drawn below. Where the workspace is too narrow for the chat beside them (`panes.ts`), the chat is
 * the row's last tab, as the desktop's merged pane has it. The row never wraps or narrows a tab:
 * more than fit scroll sideways, an edge with more past it fades, the tab in front is kept in view. A terminal is drawn by localixd's screen through the page's store (`term.show`,
 * fitted to the pane), and hidden when another document comes to the front; one gone from
 * localixd leaves the session with it.
 */
import type { ReactNode, RefObject } from 'react'
import { terminalNames } from '@localix-code/view'
import { useEffect, useRef, useSyncExternalStore } from 'react'

import { fit as fitTerminal, keptFont as terminalFont } from '../terminals/terminal-pad.ts'
import { FileIcon } from '../controls/file-icon.tsx'
import { Icon } from '../icons/icon.tsx'
import type { IconName } from '../lib/icon-names.ts'
import { cn } from '../kit/cn.ts'
import { FOCUS, ICON_BUTTON, ROW } from '../kit/classes.ts'
import type { PageStore } from '../page/store.ts'
import { TerminalView } from '../terminals/terminal-view.tsx'
import { CompareDoc, DiffDoc } from './doc-view.tsx'
import { PageDoc } from './page-doc.tsx'
import { APP_PAGE_TITLE } from '../home/app-page.tsx'
import type { AppPage } from '../slots.tsx'
import { draftsOf } from '../editor/drafts.ts'
import { FileEditor } from '../editor/file-editor.tsx'
import type { Doc, WorkDocs } from './docs.ts'
import { byKind, docKey, fileOf, frontOf, pathOf, terminalOf } from './docs.ts'
import type { ShownNow } from './shown-terminal.ts'
import { terminalAsk } from './shown-terminal.ts'
import type { WorkspaceReaders } from './readers.ts'
import { usePageSnapshot } from './snapshot.ts'
import { useEdges } from '../lib/use-edges.ts'

export interface CenterProps {
  readonly store: PageStore
  readonly readers: WorkspaceReaders
  readonly docs: WorkDocs
  readonly show: (key: string) => void
  readonly close: (key: string) => void
  readonly changed: unknown
  /** Opens one of the app's pages as a tab (a page's link to another). */
  readonly openPage: (page: AppPage) => void
  /** The chat as the row's last tab, when it shares this pane; in front, the body is hidden. */
  readonly chat?: ChatTab
}

interface ChatTab {
  readonly label: string
  readonly front: boolean
  readonly show: () => void
}

/** The tab row's height: the merged chat is drawn under it. */
const TAB_ROW = 'h-10'

const PAGE_GLYPH: { readonly [P in AppPage]: IconName } = {
  usage: 'pulse',
  agents: 'sparkle',
  daemon: 'server',
}

const glyphOf = (doc: Doc): IconName =>
  byKind<IconName>(doc, {
    file: () => 'file',
    diff: () => 'diff',
    terminal: () => 'terminal',
    page: (d) => PAGE_GLYPH[d.page],
    compare: () => 'diff',
  })

/** A tab's mark: a file's own by its type, as the Files tree draws it; the kind's for the rest. */
function TabGlyph({ doc }: { readonly doc: Doc }) {
  const glyph = <Icon name={glyphOf(doc)} size={14} />
  return byKind<ReactNode>(doc, {
    file: (d) => <FileIcon path={d.path} size={14} />,
    diff: () => glyph,
    terminal: () => glyph,
    page: () => glyph,
    compare: () => glyph,
  })
}

const fileName = (path: string): string => path.split('/').at(-1) ?? path

const labelOf = (doc: Doc, programs: ReadonlyMap<string, string>): string =>
  byKind(doc, {
    file: (d) => fileName(d.path),
    diff: (d) => fileName(d.path),
    terminal: (d) => programs.get(d.id) ?? 'Terminal',
    page: (d) => APP_PAGE_TITLE[d.page],
    compare: (d) => d.title,
  })

function DocTab(props: {
  readonly doc: Doc
  readonly label: string
  readonly front: boolean
  /** Its file holds typed text not saved: a dot, the cross where it is pointed at. */
  readonly typed: boolean
  readonly show: () => void
  readonly close: () => void
}) {
  const { doc, label, front, typed } = props
  return (
    <div
      data-front={front || undefined}
      className={cn(
        ROW.base,
        ROW.hover,
        front ? ROW.chosen : 'text-muted-foreground',
        'flex h-7 max-w-[14rem] shrink-0 items-center gap-1 pr-0.5 pl-2 text-sm',
      )}
    >
      <button
        type="button"
        role="tab"
        aria-selected={front}
        title={pathOf(doc) ?? label}
        onClick={props.show}
        className={cn(FOCUS, 'flex min-w-0 items-center gap-1.5 rounded')}
      >
        <TabGlyph doc={doc} />
        <span className="truncate">{label}</span>
      </button>
      <button
        type="button"
        aria-label={typed ? `Close ${label}, not saved` : `Close ${label}`}
        onClick={props.close}
        className={cn(ICON_BUTTON.look, 'group/close size-5 [&_svg]:size-3')}
      >
        {typed ? (
          <>
            <span
              aria-hidden="true"
              className="size-2 rounded-full bg-current group-hover/close:hidden group-focus-visible/close:hidden"
            />
            <span className="hidden group-hover/close:flex group-focus-visible/close:flex">
              <Icon name="cross" />
            </span>
          </>
        ) : (
          <Icon name="cross" />
        )}
      </button>
    </div>
  )
}

function ChatTabButton(props: { readonly tab: ChatTab }) {
  const { tab } = props
  return (
    <button
      type="button"
      role="tab"
      aria-selected={tab.front}
      data-front={tab.front || undefined}
      onClick={tab.show}
      className={cn(
        ROW.base,
        ROW.hover,
        FOCUS,
        tab.front ? ROW.chosen : 'text-muted-foreground',
        'flex h-7 max-w-[14rem] shrink-0 items-center gap-1.5 px-2 text-sm',
      )}
    >
      <Icon name="sparkle" size={14} />
      <span className="truncate">{tab.label}</span>
    </button>
  )
}

/** The row's tab in front kept in view as it changes, without scrolling the page. */
function useFrontInView(row: RefObject<HTMLDivElement | null>, front: string): void {
  useEffect(() => {
    const tab = row.current?.querySelector<HTMLElement>('[data-front]')
    tab?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [row, front])
}

/** Shows the terminal `wanted` in `pane` (sized to it), or hides it (`terminalAsk`). */
function useShownTerminal(
  store: PageStore,
  wanted: string | null,
  shown: ShownNow,
  pane: RefObject<HTMLDivElement | null>,
): void {
  const ready = usePageSnapshot(store).view.connection.phase === 'ready'
  const { id: shownId, opening } = shown
  useEffect(() => {
    // Asked of localixd only once it answers: a call before is dropped, and the tab stays blank.
    const asked = ready ? terminalAsk(wanted, { id: shownId, opening }) : null
    if (asked === 'hide') store.host.post({ type: 'term.hide' })
    if (asked !== 'show' || wanted === null) return
    const box = pane.current?.getBoundingClientRect()
    const size = fitTerminal(box?.width ?? 800, box?.height ?? 480, terminalFont())
    store.host.post({ type: 'term.show', id: wanted, ...size })
  }, [ready, opening, wanted, shownId, store, pane])
}

/** The front document's body: a file, a diff, or the terminal once the daemon shows it. */
function DocBody(props: {
  readonly front: Doc | null
  readonly store: PageStore
  readonly readers: WorkspaceReaders
  readonly changed: unknown
  readonly openPage: (page: AppPage) => void
}) {
  const { front, store, readers, changed } = props
  const { shown, list } = usePageSnapshot(store).view.terminals
  const shownId = shown !== null && 'id' in shown.state ? shown.state.id : null
  if (front === null) {
    return (
      <p className="px-6 py-4 text-sm text-muted-foreground">
        Open a file or a change from the side, or a terminal from the bar below.
      </p>
    )
  }
  const terminal = (id: string) => {
    if (shown === null || shownId !== id) return null
    const entry = list?.find((each) => each.id === shownId) ?? null
    return (
      <div className="absolute inset-0">
        <TerminalView shown={shown} entry={entry} post={store.host.post} frame="pane" />
      </div>
    )
  }
  return byKind<ReactNode>(front, {
    file: (d) => <FileEditor files={readers.files} path={d.path} changed={changed} />,
    diff: (d) => <DiffDoc readers={readers} path={d.path} changed={changed} />,
    terminal: (d) => terminal(d.id),
    page: (d) => <PageDoc store={store} page={d.page} open={props.openPage} />,
    compare: (d) => <CompareDoc id={d.id} />,
  })
}

export function Center(props: CenterProps) {
  const { store, readers, docs, show, close } = props
  const { view } = usePageSnapshot(store)
  const drafts = draftsOf(readers.files)
  // Every draft, so a tab's dot follows what is typed in any file.
  useSyncExternalStore(drafts.subscribe, drafts.all)
  const pane = useRef<HTMLDivElement>(null)
  const front = frontOf(docs)
  const { shown, list } = view.terminals
  const shownId = shown !== null && 'id' in shown.state ? shown.state.id : null
  // A terminal's tab is named by what runs in it, as the app's are, not by its shell's title;
  // the chat is told it by the same name.
  const programs = terminalNames(list ?? [])
  const chat = props.chat
  const chatFront = chat?.front === true
  const wanted = front === null || chatFront ? null : terminalOf(front)
  useShownTerminal(store, wanted, { id: shownId, opening: shown?.state.at === 'opening' }, pane)
  const row = useRef<HTMLDivElement>(null)
  const edges = useEdges(row)
  useFrontInView(row, chatFront ? 'chat' : (docs.front ?? ''))
  return (
    <section className="flex min-w-0 flex-1 flex-col" aria-label="Session">
      <div
        ref={row}
        role="tablist"
        aria-label="Open"
        data-fade-start={edges.start || undefined}
        data-fade-end={edges.end || undefined}
        className={cn('lx-across shrink-0 gap-1 border-b border-border px-2', TAB_ROW)}
      >
        {docs.docs.map((doc) => {
          const key = docKey(doc)
          const file = fileOf(doc)
          return (
            <DocTab
              key={key}
              doc={doc}
              label={labelOf(doc, programs)}
              front={key === docs.front && !chatFront}
              typed={file !== null && drafts.dirty(file)}
              show={() => show(key)}
              close={() => {
                if (file !== null) drafts.closed(file)
                close(key)
              }}
            />
          )
        })}
        {chat === undefined ? null : <ChatTabButton tab={chat} />}
      </div>
      <div ref={pane} className={cn('relative min-h-0 flex-1', chatFront && 'invisible')}>
        <DocBody
          front={front}
          store={store}
          readers={readers}
          changed={props.changed}
          openPage={props.openPage}
        />
      </div>
    </section>
  )
}
