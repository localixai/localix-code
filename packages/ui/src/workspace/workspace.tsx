/**
 * A project's workspace: the side (the project, its sessions, files and Git), the centre (the work
 * session's files, diffs and terminals) and the session's chat on the right, the shared chat page
 * drawn in the same tree. Each work session keeps its own documents (`docs-store.ts`): a terminal
 * opened from the foot joins the session in front, and a file or a change opens beside the ones it
 * has.
 *
 * The host gives what differs between pages: how the project is read (`readers`), where the
 * documents are kept, whether the project can be switched, and what the chat asks of the
 * workspace (`asks.ts`).
 */
import { useMemo, useRef } from 'react'
import type { ReactNode } from 'react'

import { AccessAsks } from '../home/access-ask.tsx'
import type { Keeper } from '../home/keeper.ts'
import type { AppSettings } from '../home/settings-app.tsx'
import { useReached } from '../home/use-reached.ts'
import { usePhone } from '../lib/screen.ts'
import type { MachinesSlot } from '../machines/machine-list.ts'
import { useGlide } from '../motion/glide.ts'
import type { PageStore } from '../page/store.ts'
import type { HostPlaces } from '../slots.tsx'
import { useSaidOnce } from '../toast/said-once.ts'
import type { WorkspaceAsks } from './asks.ts'
import { useWorkspaceAsks } from './asks.ts'
import type { DocsStore } from './docs-store.ts'
import { useWorkDocs } from './docs-store.ts'
import { frontOf } from './docs.ts'
import { startsOf } from './empty-window.tsx'
import { useLeadTo } from './event-center.tsx'
import { workOf } from './events.ts'
import { useFront, useOver, useTerminals } from './front.ts'
import type { LayoutStore } from './layout-store.ts'
import { useLaidOut } from './layout-store.ts'
import { splitWays } from './pane-acts.ts'
import { Panes } from './pane-stacks.tsx'
import { behindSheet, PhoneSheet } from './phone-sheet.tsx'
import { holdsSide, phoneTitleOf, treeOrder, usePhoneWork } from './phone-work.ts'
import type { WorkspaceReaders } from './readers.ts'
import { useGitStatus, useProjectTick } from './readers.ts'
import { chatOf, sessionOf } from './route.ts'
import { ShellOffFor } from './shell-off.tsx'
import { ShutSide } from './shut-side.tsx'
import { useSideFold } from './side-fold.ts'
import { LayerMain, openSettings } from './side-stack.tsx'
import type { SideView } from './side.tsx'
import { usePageSnapshot } from './snapshot.ts'
import { StatusBar } from './status-bar.tsx'
import type { Carry } from './tear-out.ts'
import { windowWays } from './tear-way.ts'
import { WindowScope } from './new-work-scope.tsx'
import { useTellChat } from './tell-chat.ts'
import { TitleBar } from './title-bar.tsx'
import type { OnDisk } from './tree-ways.ts'
import { chatName } from './window-title.ts'
import { WorkSide } from './work-side.tsx'
import { useFind } from './workspace-acts.ts'
import { WorkspacePalette } from './workspace-palette.tsx'
import { daemonOf, offerSlots, supportOf } from './workspace-slots.ts'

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
  /** The project, on localixd's machine; empty while none is open. */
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
  /** What leads the window's bar: the host's crumbs (its machine, the project, the chat). */
  readonly lead?: ReactNode
  /** The host's rail beside the window's body, given the side's toggle and whether it shows. */
  readonly rail?: (toggle: () => void, visible: boolean) => ReactNode
  /** The machine the window is on, as a phone's title names it. */
  readonly machine?: string
  /** Open Folder…: the host's way to make a folder of the machine the project. */
  readonly openFolder?: () => void
  /** Close Project: the window back to the choice of one. */
  readonly closeProject?: () => void
  /** A new window, a tab carried into it where one is. */
  readonly newWindow?: (carry: Carry | null) => void
  /** The host's own ways with a file on the disk (its Finder, a terminal there). */
  readonly onDisk?: OnDisk
  /** What an app adds to Settings of its own (its updates, About). */
  readonly app?: AppSettings
  readonly agentsOffer?: ReactNode
  readonly keeper?: Keeper
  readonly agentWindow?: true
  /** The machines the window can reach: Settings' Machines and the crumbs' Machines…. */
  readonly machines?: MachinesSlot
  /** What a new chat shows where no machine answers. */
  readonly noDaemon?: ReactNode
  /** The page signs in itself (a browser): its account is its own, not localixd's. */
  readonly ownAccount?: boolean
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

const pathsOf = (git: { readonly files: readonly { readonly path: string }[] }) =>
  [...new Set(git.files.map((file) => file.path))].toSorted(treeOrder)

function useWindow(props: WorkspaceProps) {
  const { store, readers, folder } = props
  const { view, route } = usePageSnapshot(store)
  const reached = useReached(view.connection.phase)
  const work = useWorkDocs(props.docs, sessionOf(route))
  const root = useRef<HTMLDivElement>(null)
  const laidOut = useLaidOut(props.layout, root, work.docs.docs.length > 0)
  const { side, setSide, laid } = laidOut
  const phone = usePhone()
  // The columns and panes glide as a layout moves them; a phone's sheet moves on its own.
  useGlide(root, phone)
  const fits = laid.side !== null && !phone
  const over = useOver(props.over, fits, sessionOf(route))
  const front = useFront(work, route, over.close, phone)
  const sideFold = useSideFold({ fits, phone, over, resize: laidOut.sideResize })
  const { toggle } = sideFold
  const { changed, git } = useChanged(readers, view.sessions, side)
  const phonePage = usePhoneWork({
    phone,
    drawer: over,
    front,
    work,
    changed: pathsOf(git),
    layer: sideFold.top !== null,
  })
  const phoneTitle = phoneTitleOf({ view, route, folder, machine: props.machine })
  const terminal = useTerminals(store, work, folder, front)
  useTellChat(store, folder, frontOf(work.docs), view.terminals.list)
  const showSide = (next: SideView) => {
    sideFold.put(false)
    setSide(next)
    if (!fits) over.set(true)
  }
  const asked = useWorkspaceAsks(props.asks, { open: front.open, showSide })
  const switches = props.openProject !== undefined
  const find = useFind({
    store,
    work,
    front,
    terminal,
    showSide,
    root,
    switches,
    toggle,
    host: props,
  })
  // The chat's panels go to the workspace's own places: its chats to the side, every page to
  // Settings on its section, as the side's layer (`side-stack.tsx`).
  const places = useHostPlaces({ chats: find.chats, page: openSettings })
  return {
    phoneTitle,
    starts: startsOf({ store, front, terminal, showSide, find, switches, host: props }),
    reached,
    chatTitle: chatName({ sessions: view.sessions, chosen: chatOf(route) }, folder),
    route,
    drawer: over,
    store,
    readers,
    folder,
    view,
    work,
    root,
    ...laidOut,
    front,
    ...sideFold,
    fits,
    changed,
    git,
    terminal,
    showSide,
    openFile: (path: string) => front.open({ kind: 'file', path }),
    asked,
    find,
    places,
    phone,
    phonePage,
  }
}
/** The window bar's parts: the host's lead, the side's place, the phone's top line. */
const titleOf = (data: ReturnType<typeof useWindow>, props: WorkspaceProps) => ({
  lead: props.lead,
  find: data.find,
  store: data.store,
  front: data.front,
  work: data.work,
  terminal: data.terminal,
  places: data.places,
  toggle: data.toggle,
  visible: data.place !== 'hidden',
  phone: data.phone ? data.phoneTitle : null,
  project: data.folder !== '',
  layer: data.top === null ? null : 'Settings',
})

/** What a tab's menu does beyond closing: a terminal in its place, the Finder, a split. */
const tabWaysOf = (data: ReturnType<typeof useWindow>, props: WorkspaceProps) => ({
  folder: data.folder,
  addIn: data.terminal.addIn,
  reveal: props.onDisk?.reveal,
  ...splitWays(data.work, data.front),
  ...windowWays(data.work, sessionOf(data.route), props.newWindow),
})

/** The window's foot: the project's Git, localixd, its work at the moment, and Terminal. */
function WorkFoot(props: {
  readonly data: ReturnType<typeof useWindow>
  readonly app: AppSettings | undefined
}) {
  const { data, app } = props
  const leadTo = useLeadTo(data.store, data.front, data.places)
  // A terminal that would not open is said as the page's toast, once.
  useSaidOnce(data.terminal.failure)
  // With no project open there is no Git, no work and no terminal: each is a project's.
  const project = data.folder !== ''
  const item = workOf(data.view.sessions, data.view.terminals.list, data.folder)
  return (
    <>
      <ShellOffFor close={data.terminal.shellOff} view={data.view} />
      <AccessAsks devices={data.view.devices} machine={data.view.system?.name ?? 'this machine'} />
      <StatusBar
        git={project ? data.git : { ...data.git, repository: false }}
        showGit={() => data.showSide('git')}
        terminal={project ? data.terminal.show : null}
        daemon={daemonOf(data.store, data.view)}
        settings={() => data.places.page('settings')}
        support={() => supportOf(app)}
        work={project ? { item, show: leadTo } : null}
      />
    </>
  )
}

/** What the window's palette (⌘P) reaches. */
const paletteOf = (data: ReturnType<typeof useWindow>, props: WorkspaceProps) => ({
  find: data.find,
  store: data.store,
  readers: data.readers,
  folder: data.folder,
  openFile: data.openFile,
  showSide: data.showSide,
  terminal: data.terminal,
  openProject: props.openProject ?? null,
  reopen: data.work.reopen,
})

export function Workspace(props: WorkspaceProps) {
  const data = useWindow(props)
  const { store, work, front, place, toggle } = data
  // A project is required: with none open the window holds no side, only the choice of a project
  // (`no-folder.tsx`); a layer (Settings) or a phone's drawer shows it all the same.
  const project = props.folder !== ''
  return (
    <WindowScope store={store} docs={props.docs} slots={offerSlots(props)}>
      <div className="lx-ground lx-window" data-phone={data.phone || undefined}>
        <TitleBar {...titleOf(data, props)} />
        <div className="lx-window-body">
          {props.rail?.(toggle, place !== 'hidden')}
          <div className="lx-window-page">
            <div ref={data.root} className="lx-work-row">
              {project && place === 'hidden' && props.rail === undefined && !data.phone ? (
                <ShutSide
                  open={toggle}
                  docs={work.docs}
                  front={front}
                  chatTitle={data.chatTitle}
                  pull={data.pull}
                  account={props.ownAccount === true || !data.reached ? null : data.view.account}
                />
              ) : null}
              {holdsSide(project, data.top !== null, data.phone) ? (
                <WorkSide
                  fold={toggle}
                  frame={{
                    place,
                    width: data.laid.side,
                    resize: data.sideResize,
                    close: data.drawer.close,
                    put: data.put,
                  }}
                  parts={props}
                  side={{ view: data.side, set: data.setSide }}
                  find={data.find}
                  front={front}
                  work={work}
                  addIn={data.terminal.addIn}
                  covered={data.laid.merged && front.chatFront}
                  changed={data.changed}
                  asked={data.asked}
                  phone={data.phone ? data : null}
                />
              ) : null}

              <Panes
                adding={data.terminal.adding}
                places={data.places}
                store={store}
                readers={data.readers}
                {...behindSheet(data.phone, work, front)}
                merged={data.laid.merged}
                chat={data.chat}
                changed={data.changed}
                title={data.chatTitle}
                starts={data.starts}
                tabWays={tabWaysOf(data, props)}
                project={project}
                away={data.top !== null}
              />
              <LayerMain layer={data.top} store={store} nav={!data.fits} />
            </div>
            {data.phone ? null : <WorkFoot data={data} app={props.app} />}
          </div>
        </div>
        {data.phone ? (
          <PhoneSheet
            page={data.phonePage}
            store={store}
            readers={data.readers}
            changed={data.changed}
          />
        ) : null}
        <WorkspacePalette {...paletteOf(data, props)} />
      </div>
    </WindowScope>
  )
}
