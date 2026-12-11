/**
 * A project's workspace, as the desktop's window lays it out: the side (the project, its
 * sessions, files and Git), the centre (the work session's files, diffs and terminals) and the
 * session's chat on the right, the shared chat page drawn in the same tree. Each work session
 * keeps its own documents (`docs-store.ts`): a terminal opened from the foot joins the session in
 * front, and a file or a change opens beside the ones it has.
 *
 * The host gives what differs between pages: how the project is read (`readers`), where the
 * documents are kept, whether the project can be switched, and what the chat asks of the
 * workspace (`asks.ts`).
 */
import type { Route } from '@localix-code/contracts'
import { useMemo, useRef } from 'react'
import type { AppPage, HostPlaces } from '../slots.tsx'

import { cn } from '../kit/cn.ts'
import { Page, PageScope, placeOf } from '../page/page.tsx'
import type { PageStore } from '../page/store.ts'
import { Center } from './center.tsx'
import type { DocsStore } from './docs-store.ts'
import { useWorkDocs } from './docs-store.ts'
import { useTellChat } from './tell-chat.ts'
import type { ChatPane, LayoutStore } from './layout-store.ts'
import { useLaidOut } from './layout-store.ts'
import { frontOf, pathOf, renamed } from './docs.ts'
import { draftsOf } from '../editor/drafts.ts'
import type { Front, Work } from './front.ts'
import { useFront, useOver, useTerminals } from './front.ts'
import type { WorkspaceReaders } from './readers.ts'
import { useGitStatus, useProjectTick } from './readers.ts'
import type { SideView } from './side.tsx'
import { Side } from './side.tsx'
import { CHAT, CHAT_LEAST } from './panes.ts'
import { Splitter } from '../controls/splitter.tsx'
import type { SidePlace } from './side-frame.tsx'
import { SideFrame } from './side-frame.tsx'
import { chatOf, sessionOf } from './route.ts'
import { usePageSnapshot } from './snapshot.ts'
import { WorkspacePalette } from './workspace-palette.tsx'
import { useFind } from './workspace-acts.ts'
import { StatusBar } from './status-bar.tsx'
import type { WorkspaceAsks } from './asks.ts'
import { useWorkspaceAsks } from './asks.ts'

/** The places, one object for the page's whole life, each calling the latest of `now`. */
function useHostPlaces(now: HostPlaces): HostPlaces {
  const latest = useRef(now)
  latest.current = now
  return useMemo(
    () => ({ chats: () => latest.current.chats(), page: (page) => latest.current.page(page) }),
    [],
  )
}

export interface WorkspaceProps {
  readonly store: PageStore
  readonly readers: WorkspaceReaders
  /** The project, on localixd's machine. */
  readonly folder: string
  readonly docs: DocsStore
  /** Where the widths and the side's view are kept between visits; this visit's alone without. */
  readonly layout?: LayoutStore
  /**
   * The side over the panes where it does not fit beside them: asked by the host's rail (its
   * workspace button), shut here when the person picks in it, presses beside it or widens.
   */
  readonly over?: { readonly open: boolean; readonly set: (open: boolean) => void }
  /** Opens another project of the same localixd; the palette lists projects only with it. */
  readonly openProject?: (path: string) => void
  /** What the chat asks of the workspace: a file, a folder, a terminal, Git, a turn's changes. */
  readonly asks?: WorkspaceAsks
}

/**
 * What the agents did shows when a turn ends, and what changed on the disk as localixd tells it:
 * Git and the open files are read again then.
 */
function useChanged(
  readers: WorkspaceProps['readers'],
  sessions: readonly { readonly turn: unknown }[],
  side: SideView,
) {
  const tick = useProjectTick(readers)
  const changed = `${sessions.map((row) => row.turn).join()}|${tick}`
  return { changed, git: useGitStatus(readers, `${side}|${changed}`) }
}

/** A file or folder renamed in the tree: its open documents and its unsaved drafts follow it. */
function useRenamed(docs: WorkspaceProps['docs'], readers: WorkspaceProps['readers']) {
  return (from: string, to: string) => {
    docs.changeEvery((now) => renamed(now, from, to))
    draftsOf(readers.files).moved(from, to)
  }
}

/** The side, beside the panes or over them: the chats, the files and Git. */
function WorkSide(props: {
  readonly frame: {
    readonly place: SidePlace
    readonly width: number | null
    readonly resize: { readonly most: number; readonly set: (width: number) => void }
    readonly close: () => void
  }
  readonly parts: WorkspaceProps
  readonly side: { readonly view: SideView; readonly set: (view: SideView) => void }
  readonly find: ReturnType<typeof useFind>
  readonly front: Front
  readonly work: Work
  readonly changed: string
  readonly reveal: { readonly path: string } | null
}) {
  const { frame, parts, find, front } = props
  const { store, readers, folder } = parts
  const inFront = frontOf(props.work.docs)
  return (
    <SideFrame place={frame.place} width={frame.width} resize={frame.resize} close={frame.close}>
      <Side
        store={store}
        readers={readers}
        folder={folder}
        view={props.side.view}
        setView={props.side.set}
        openFile={(path) => front.open({ kind: 'file', path })}
        find={{ ref: find.finder, open: () => find.set(find.open ? null : 'All') }}
        sessionSearch={find.sessionSearch}
        openDiff={(path) => front.open({ kind: 'diff', path })}
        chosen={inFront === null ? null : pathOf(inFront)}
        changed={props.changed}
        renamed={useRenamed(parts.docs, readers)}
        reveal={props.reveal}
      />
    </SideFrame>
  )
}

export function Workspace(props: WorkspaceProps) {
  const { store, readers, folder } = props
  const { view, route } = usePageSnapshot(store)
  const work = useWorkDocs(props.docs, sessionOf(route))
  const root = useRef<HTMLDivElement>(null)
  const laidOut = useLaidOut(props.layout, root, work.docs.docs.length > 0)
  const { side, setSide, laid, sideResize, chat } = laidOut
  const fits = laid.side !== null
  const over = useOver(props.over, fits, sessionOf(route))
  const front = useFront(work, sessionOf(route), over.close)
  const place: SidePlace = fits ? 'beside' : over.open ? 'over' : 'hidden'
  const { changed, git } = useChanged(readers, view.sessions, side)
  const terminal = useTerminals(store, work, folder, front)
  useTellChat(store, folder, frontOf(work.docs), view.terminals.list)
  const showSide = (next: SideView) => {
    setSide(next)
    if (!fits) over.set(true)
  }
  const openFile = (path: string) => front.open({ kind: 'file', path })
  const reveal = useWorkspaceAsks(props.asks, { open: front.open, showSide })
  const find = useFind({
    store,
    work,
    front,
    terminal,
    showSide,
    root,
    switches: props.openProject !== undefined,
  })
  // The chat's panels go to the workspace's own places: its chats to the side, its pages to tabs.
  const places = useHostPlaces({
    chats: find.chats,
    page: (page: AppPage) => front.open({ kind: 'page', page }),
  })
  return (
    <PageScope store={store}>
      <div ref={root} className="lx-ground relative flex min-h-0 min-w-0 flex-1">
        <WorkSide
          frame={{ place, width: laid.side, resize: sideResize, close: over.close }}
          parts={props}
          side={{ view: side, set: setSide }}
          find={find}
          front={front}
          work={work}
          changed={changed}
          reveal={reveal}
        />
        <div className="flex min-w-0 flex-1 flex-col">
          <Panes
            places={places}
            store={store}
            readers={readers}
            work={work}
            front={front}
            merged={laid.merged}
            chat={chat}
            changed={changed}
            title={chatTitle(route, view.sessions)}
          />
          <StatusBar
            git={git}
            showGit={() => showSide('git')}
            terminal={terminal.show}
            account={view.account}
          />
        </div>
        <WorkspacePalette
          find={find}
          store={store}
          readers={readers}
          folder={folder}
          openFile={openFile}
          showSide={showSide}
          terminal={terminal}
          openProject={props.openProject ?? null}
          reopen={work.reopen}
        />
      </div>
    </PageScope>
  )
}

/**
 * The documents and the chat: side by side, the chat alone without documents, or one pane whose
 * row of tabs ends with the chat. The chat is drawn in one place for all three, so it never loses
 * what it holds as the width changes.
 */
function Panes(props: {
  readonly store: PageStore
  readonly readers: WorkspaceReaders
  readonly work: ReturnType<typeof useWorkDocs>
  readonly front: Front
  readonly merged: boolean
  readonly chat: ChatPane
  readonly changed: unknown
  readonly title: string
  readonly places: HostPlaces
}) {
  const { store, work, front, merged } = props
  const slots = useMemo(() => ({ places: props.places, pickerOverComposer: true }), [props.places])
  const hasDocs = work.docs.docs.length > 0
  const chatTab = { label: props.title, front: front.chatFront, show: front.showChat }
  const beside = hasDocs && !merged
  return (
    <div className="relative flex min-h-0 flex-1">
      <div className={cn('min-w-0 flex-1 flex-col', hasDocs ? 'flex' : 'hidden')}>
        <Center
          store={store}
          readers={props.readers}
          docs={work.docs}
          show={front.show}
          close={work.close}
          changed={props.changed}
          openPage={props.places.page}
          {...(merged ? { chat: chatTab } : {})}
        />
      </div>
      <div
        style={beside ? { width: props.chat.width } : undefined}
        className={cn(
          'min-w-0',
          !hasDocs && 'relative flex-1',
          beside && 'relative shrink-0 border-l border-border',
          // Under the merged row's tabs (`TAB_ROW`, 40px).
          merged && cn('absolute inset-x-0 top-10 bottom-0', !front.chatFront && 'hidden'),
        )}
      >
        <div className="absolute inset-0">
          <Page store={store} place={placeOf(document.documentElement)} slots={slots} />
        </div>
        {beside ? (
          <Splitter
            label="Chat width"
            value={props.chat.width}
            min={CHAT_LEAST}
            max={props.chat.most}
            reset={CHAT}
            grows="left"
            set={props.chat.set}
            className="left-0"
          />
        ) : null}
      </div>
    </div>
  )
}

/** The chat's name as its tab in one pane: its title, or New Chat before it has one. */
function chatTitle(
  route: Route,
  sessions: readonly { readonly id: string; readonly title: string }[],
): string {
  const chat = chatOf(route)
  if (chat === null) return 'New chat'
  return sessions.find((row) => row.id === chat)?.title || 'Untitled chat'
}
