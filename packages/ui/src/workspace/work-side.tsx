/**
 * The workspace's side: beside the panes or over them (`side-frame.tsx`) with the chats, the
 * files and Git; on a phone, the drawer across the whole screen (`phone-drawer.tsx`), the host's
 * places on its top and the terminals among its pages. Both draw the same views of the project.
 */
import { draftsOf } from '../editor/drafts.ts'
import type { ProjectMoves } from '../files/project-moves.ts'
import type { AppPage } from '../slots.tsx'
import { PlacesProvider } from '../slots.tsx'
import type { AskedShows } from './asks.ts'
import { deviceOf, docKey, frontOf, opened, pathOf, renamed } from './docs.ts'
import { splitBeside } from './splits.ts'
import type { DrawerTabs } from './phone-work.ts'
import type { Front, Terminals, Work } from './front.ts'
import { startSession } from './front.ts'
import { PhoneDrawer } from './phone-drawer.tsx'
import type { SideProps } from './side.tsx'
import type { SideView } from './side-views.ts'
import { Side } from './side.tsx'
import type { SidePlace } from './side-frame.tsx'
import { SideFrame } from './side-frame.tsx'
import type { useFind } from './workspace-acts.ts'
import type { PageStore } from '../page/store.ts'
import type { DocsStore } from './docs-store.ts'
import type { WorkspaceReaders } from './readers.ts'
import type { ReactNode } from 'react'
import type { OnDisk } from './tree-ways.ts'
import { treeWays } from './tree-ways.ts'
import type { OpenProject } from './chat-project.ts'
import { useChatBringsProject } from './chat-project.ts'

/** What of the workspace's own props the side draws from. */
interface SideParts {
  readonly store: PageStore
  readonly readers: WorkspaceReaders
  readonly folder: string
  readonly docs: DocsStore
  readonly lead?: ReactNode
  readonly ownAccount?: boolean
  readonly openProject?: OpenProject | undefined
  readonly onDisk?: OnDisk | undefined
}

/** A file or folder renamed in the tree: its open documents and its unsaved drafts follow it. */
function useRenamed(docs: DocsStore, readers: WorkspaceReaders) {
  return (from: string, to: string) => {
    docs.changeEvery((now) => renamed(now, from, to))
    draftsOf(readers.files).moved(from, to)
  }
}

export interface WorkSideProps {
  readonly frame: {
    readonly place: SidePlace
    readonly width: number | null
    readonly resize: { readonly most: number; readonly set: (width: number) => void }
    readonly close: () => void
    /** Puts the side beside the panes away and back while its edge is held. */
    readonly put: (away: boolean) => void
  }
  readonly parts: SideParts
  readonly side: { readonly view: SideView; readonly set: (view: SideView) => void }
  readonly fold: () => void
  readonly find: ReturnType<typeof useFind>
  readonly front: Front
  readonly work: Work
  /** New Terminal Here's way to a shell in a folder. */
  readonly addIn: (cwd: string) => void
  /** The chat covers the documents (one pane, the chat in front): no terminal is in sight. */
  readonly covered: boolean
  readonly changed: ProjectMoves
  /** What the chat's asks leave to show: the entry in Files, the branch menu in Git. */
  readonly asked: AskedShows
  /** Opens Settings as the side's layer (sidebar footer). */
  readonly settings: () => void
  /** Shows or opens the project's terminal; null when no project is open. */
  readonly terminal: (() => void) | null
  /** On a phone the side is the drawer: shown and hidden by `drawer`. */
  readonly phone: {
    readonly drawer: { readonly open: boolean; readonly set: (open: boolean) => void }
    readonly terminal: Terminals
    readonly phoneWork: { readonly tabs: DrawerTabs }
    readonly places: { readonly page: (page: AppPage) => void }
  } | null
}

/** Device `id` beside the pane in front, in its tab; with nothing in front, a tab of its own. */
function openBeside(work: Work, front: Front, id: string): void {
  const doc = { kind: 'device', id } as const
  work.change((now) =>
    now.front === null ? opened(now, doc) : splitBeside(now, now.front, doc, { across: true }),
  )
  front.toDoc()
}

export function WorkSide(props: WorkSideProps) {
  const { frame, parts, front } = props
  const { store, readers, folder } = parts
  // The side stands in every window: a chat chosen with no project open brings its project.
  useChatBringsProject(store, folder, parts.openProject)
  const inFront = frontOf(props.work.docs)
  const shared: Omit<SideProps, 'fold' | 'sessionSearch'> = {
    store,
    readers,
    folder,
    view: props.side.view,
    setView: props.side.set,
    openFile: (path) => front.open({ kind: 'file', path }),
    account: parts.ownAccount !== true,
    openDiff: (path) => front.open({ kind: 'diff', path }),
    chosen: inFront === null ? null : pathOf(inFront),
    changed: props.changed,
    renamed: useRenamed(parts.docs, readers),
    ways: treeWays({
      store,
      files: readers.files,
      docs: props.work.docs,
      chatFront: props.covered,
      addIn: props.addIn,
      openProject: parts.openProject,
      onDisk: parts.onDisk,
    }),
    openProject: parts.openProject,
    reveal: props.asked.revealed,
    branchMenu: props.asked.branchMenu,
    newSession: () => startSession(store, front),
    devices: {
      front: inFront === null ? null : deviceOf(inFront),
      open: (id) => front.open({ kind: 'device', id }),
      beside: props.phone === null ? (id) => openBeside(props.work, front, id) : null,
    },
  }
  const { phone } = props
  if (phone !== null)
    return (
      <PhoneDrawer
        {...shared}
        docs={parts.docs}
        open={phone.drawer.open}
        set={phone.drawer.set}
        places={<PlacesProvider value={phone.places}>{parts.lead}</PlacesProvider>}
        terminals={{
          open: (id) => front.open({ kind: 'terminal', id }),
          add: phone.terminal.add,
        }}
        openPage={(id) => front.show(docKey({ kind: 'page', id, url: '' }))}
        tabs={phone.phoneWork.tabs}
        settings={() => phone.places.page('settings')}
      />
    )
  return (
    <SideFrame
      place={frame.place}
      width={frame.width}
      resize={frame.resize}
      close={frame.close}
      put={frame.put}
    >
      <Side
        {...shared}
        fold={props.fold}
        sessionSearch={props.find.sessionSearch}
        settings={props.settings}
        terminal={props.terminal}
      />
    </SideFrame>
  )
}
