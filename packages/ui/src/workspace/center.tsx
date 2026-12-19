/**
 * The centre of a work session: its documents as tabs (files, diffs, terminals), the one in front
 * drawn below, a split tab's panes each where its tree lays it (`split-view.tsx`). Where the
 * workspace is too narrow for the chat beside them (`panes.ts`), the chat is the row's last tab,
 * as the desktop's merged pane has it. The row never wraps or narrows a tab: more than fit scroll
 * sideways, an edge with more past it fades, the tab in front is kept in view. A terminal is drawn
 * by localixd's screen through the page's store (`term.show`, fitted to its pane): a tab alone in
 * the main pane, each pane of a split in its own; one gone from localixd leaves the session with it.
 */
import { MAIN_PANE, shownIn } from '@localix-code/contracts'
import type { RefObject } from 'react'
import { useEffect, useRef, useSyncExternalStore } from 'react'

import { initialTerminalSize, keptFont as terminalFont } from '../terminals/terminal-pad.ts'
import { cn } from '../kit/cn.ts'
import type { PageStore } from '../page/store.ts'
import { draftsOf } from '../editor/drafts.ts'
import { FileActions } from '../editor/file-actions.tsx'
import { usePhone } from '../lib/screen.ts'
import type { WorkDocs } from './docs.ts'
import { docKey, fileOf, frontOf, terminalOf } from './docs.ts'
import type { ShownNow } from './shown-terminal.ts'
import { terminalAsk } from './shown-terminal.ts'
import type { WorkspaceReaders } from './readers.ts'
import { usePageSelector } from './snapshot.ts'
import { useEdges } from '../lib/use-edges.ts'
import type { DocDrag } from './doc-drag.tsx'
import { useRowDrop } from './doc-drag.tsx'
import { ChatTabButton, type ChatTab } from './chat-tab.tsx'
import type { TabWays } from './tab-menu.tsx'
import { CenterRow } from './center-row.tsx'
import { PaneBody } from './pane-body.tsx'
import { useRoom } from './panes.ts'
import { branchEqualized, dividerSet, frontSplit, splitBeside } from './splits.ts'
import { PaneDrop } from './pane-drop.tsx'
import { leavesOf } from './pane-tree.ts'
import { splitOf } from './split-keys.ts'
import { SplitView, tooSmall } from './split-view.tsx'
import type { Rect, Side } from './pane-geometry.ts'
import { useTabNames } from './tab-names.ts'

export interface CenterProps {
  readonly adding: boolean
  readonly store: PageStore
  readonly readers: WorkspaceReaders
  readonly docs: WorkDocs
  readonly show: (key: string) => void
  readonly close: (key: string) => void
  /** The session's documents changed by `how` (a split's divider, a tab closed whole). */
  readonly change: (how: (now: WorkDocs) => WorkDocs) => void
  /** Tabs dragged along the row and files dropped on it; without it the row only shows. */
  readonly drag?: DocDrag
  readonly changed: unknown
  /** Opens one of the app's pages as a tab (a page's link to another). */
  /** The chat as the row's last tab, when it shares this pane; in front, the body is hidden. */
  readonly chat?: ChatTab
  /** What a tab's menu does beyond closing (a terminal in its place, the Finder, a split). */
  readonly tabWays?: TabWays
  /** A press or the keys in the documents' body: they are in use, not the chat beside them. */
  readonly use?: (() => void) | undefined
}

const TAB_ROW = 'lx-work-tabs'
/** The row's tab in front kept in view as it changes, without scrolling the page. */
function useFrontInView(row: RefObject<HTMLDivElement | null>, front: string): void {
  useEffect(() => {
    const tab = row.current?.querySelector<HTMLElement>('[data-front]')
    tab?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [row, front])
}

/** Shows the terminal `wanted` in the main pane (sized to it), or hides it (`terminalAsk`). */
function useShownTerminal(
  store: PageStore,
  wanted: string | null,
  shown: ShownNow & { readonly ready: boolean },
  pane: RefObject<HTMLDivElement | null>,
): void {
  const { ready, id: shownId, opening, adding = false } = shown
  useEffect(() => {
    // Asked of localixd only once it answers: a call before is dropped, and the tab stays blank.
    const asked = ready ? terminalAsk(wanted, { id: shownId, opening, adding }) : null
    if (asked === 'hide') store.host.post({ type: 'term.hide' })
    if (asked !== 'show' || wanted === null) return
    const box = pane.current?.getBoundingClientRect()
    const size = initialTerminalSize(terminalFont(), box)
    store.host.post({ type: 'term.show', id: wanted, ...size })
  }, [ready, opening, adding, wanted, shownId, store, pane])
}

/** The main pane shows the terminal of the tab in front when it is one alone. */
function useMainTerminal(
  props: CenterProps,
  terminal: {
    readonly ready: boolean
    readonly shownId: string | null
    readonly opening: boolean
  },
  chatFront: boolean,
  pane: RefObject<HTMLDivElement | null>,
) {
  const { store, docs } = props
  const front = frontOf(docs)
  const alone = frontSplit(docs) === null && !chatFront
  const wanted = front === null || !alone ? null : terminalOf(front)
  useShownTerminal(
    store,
    wanted,
    {
      id: terminal.shownId,
      adding: props.adding,
      opening: terminal.opening,
      ready: terminal.ready,
    },
    pane,
  )
}

/** Stable string key of dirty file paths so typing in an already-dirty file does not re-render Center. */
function dirtyKey(drafts: ReturnType<typeof draftsOf>): string {
  const paths: string[] = []
  for (const path of drafts.all().keys()) {
    if (drafts.dirty(path)) paths.push(path)
  }
  paths.sort()
  return paths.join('\0')
}

/** What closes a document (its draft let go) and a tab (a split with every pane). */
function closers(
  docs: WorkDocs,
  close: (key: string) => void,
  drafts: ReturnType<typeof draftsOf>,
) {
  const doc = (key: string) => {
    const one = docs.docs.find((each) => docKey(each) === key)
    const typed = one === undefined ? null : fileOf(one)
    if (typed !== null) drafts.closed(typed)
    close(key)
  }
  const tab = (key: string) => {
    const whole = splitOf(docs.splits, key)
    for (const each of whole === null ? [key] : leavesOf(whole.tree)) doc(each)
  }
  return { doc, tab }
}

/** Tab `tab` let go on `side` of pane `pane`: beside it there, in front with the keys. */
function landed(now: WorkDocs, tab: string, pane: string, side: Side): WorkDocs {
  const doc = now.docs.find((each) => docKey(each) === tab)
  if (doc === undefined) return now
  const across = side === 'left' || side === 'right'
  return splitBeside(now, pane, doc, { across, ahead: side === 'left' || side === 'up' })
}

/** The body under the row: the tab in front, a split's panes, or the line of what would be. */
function CenterBody(
  props: CenterProps & {
    readonly room: Rect | null
    readonly narrow: boolean
    readonly phone: boolean
  },
) {
  const { docs, store, readers, room, change } = props
  const split = frontSplit(docs)
  const front = frontOf(docs)
  const byKey = new Map(docs.docs.map((doc) => [docKey(doc), doc]))
  const body = (key: string, pane: string) => {
    const doc = byKey.get(key)
    if (doc === undefined) return null
    const { changed } = props
    return (
      <PaneDrop pane={key} land={(tab, side) => change((now) => landed(now, tab, key, side))}>
        <PaneBody {...{ doc, store, readers, changed, pane }} />
      </PaneDrop>
    )
  }
  if (split !== null) {
    if (room === null) return null
    return (
      <SplitView
        split={split}
        room={room}
        whole={split.zoomed !== true && !props.narrow}
        body={(key) => body(key, key)}
        focus={props.show}
        resize={(at, share) => change((now) => dividerSet(now, split.focus, { ...at, share }))}
        even={(at) => change((now) => branchEqualized(now, split.focus, at.path))}
      />
    )
  }
  if (front !== null) return body(docKey(front), MAIN_PANE)
  // A phone has no side beside the panes and no bar below them: its menu holds them.
  return (
    <p className="px-6 py-4 text-sm text-muted-foreground">
      {props.phone
        ? 'Open a file, a change or a terminal from the menu.'
        : 'Open a file or a change from the side, or a terminal from the bar below.'}
    </p>
  )
}

export function Center(props: CenterProps) {
  const { store, readers, docs } = props
  const { ready, terminals, shownId, opening } = usePageSelector(store, (snap) => {
    const shown = shownIn(snap.view.terminals, MAIN_PANE)
    return {
      ready: snap.view.connection.phase === 'ready',
      terminals: snap.view.terminals.list,
      shownId: shown !== null && 'id' in shown.state ? shown.state.id : null,
      opening: shown?.state.at === 'opening',
    }
  })
  const drafts = draftsOf(readers.files)
  // Subscribe only to the set of dirty paths so typing in an already-dirty file skips Center re-renders.
  useSyncExternalStore(drafts.subscribe, () => dirtyKey(drafts))
  const pane = useRef<HTMLDivElement>(null)
  const room = useRoom(pane)
  const phone = usePhone()
  const split = frontSplit(docs)
  const narrow = split !== null && (phone || (room !== null && tooSmall(split, room)))
  // The chat is told a terminal by the name its tab has.
  const programs = useTabNames(terminals)
  const chat = props.chat
  const chatFront = chat?.front === true
  useMainTerminal(props, { ready, shownId, opening }, chatFront, pane)
  const row = useRef<HTMLDivElement>(null)
  const edges = useEdges(row)
  const rowDrop = useRowDrop(props.drag)
  useFrontInView(row, chatFront ? 'chat' : (docs.front ?? ''))
  const close = closers(docs, props.close, drafts)
  const front = frontOf(docs)
  const frontFile = chatFront || front === null ? null : fileOf(front)
  return (
    <section className="flex min-w-0 flex-1 flex-col" aria-label="Session">
      <div className={cn('shrink-0 border-b border-border px-2', TAB_ROW)}>
        <div
          ref={row}
          role="tablist"
          aria-label="Open"
          data-fade-start={edges.start || undefined}
          data-fade-end={edges.end || undefined}
          className="lx-across lx-work-tablist gap-1"
          {...rowDrop}
        >
          <CenterRow
            docs={docs}
            chatFront={chatFront}
            narrow={narrow}
            programs={programs}
            typed={drafts.dirty}
            show={props.show}
            closeDoc={close.doc}
            closeTab={close.tab}
            drag={props.drag}
            ways={props.tabWays}
          />
          {chat === undefined ? null : <ChatTabButton tab={chat} />}
        </div>
        {frontFile === null ? null : (
          <FileActions
            files={readers.files}
            path={frontFile}
            canDownload={props.tabWays?.download !== undefined}
          />
        )}
      </div>
      <div
        ref={pane}
        data-pane-room
        className={cn('relative min-h-0 flex-1', chatFront && 'invisible')}
        onPointerDownCapture={props.use}
        onFocusCapture={props.use}
      >
        <CenterBody {...props} room={room} narrow={narrow} phone={phone} />
      </div>
    </section>
  )
}
