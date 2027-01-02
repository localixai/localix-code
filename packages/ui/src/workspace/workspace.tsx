/**
 * A project's workspace: the side (the project, its sessions, files and Git, with Terminal and
 * Settings in its foot), the centre (the work session's files, diffs and terminals) and the
 * session's chat on the right, the shared chat page drawn in the same tree. Each work session
 * keeps its own documents (`docs-store.ts`): a terminal joins the session in front, and a file or
 * a change opens beside the ones it has.
 *
 * The host gives what differs between pages: how the project is read (`readers`), where the
 * documents are kept, whether the project can be switched, and what the chat asks of the
 * workspace (`asks.ts`).
 */
import { useCallback, useMemo, useRef } from 'react'
import type { ReactNode } from 'react'

import { remoteDownloader } from '../files/download-file.ts'
import type { Keeper } from '../home/keeper.ts'
import type { AppSettings } from '../home/settings-app.tsx'
import { useDevicesPort } from '../device/devices-port.ts'
import { useReached } from '../home/use-reached.ts'
import { usePhone } from '../lib/screen.ts'
import type { MachinesSlot } from '../machines/machine-list.ts'
import { useGlide } from '../motion/glide.ts'
import type { PageStore } from '../page/store.ts'
import type { HostPlaces } from '../slots.tsx'
import { useSaidOnce } from '../toast/said-once.ts'
import { type WorkspaceAsks, useWorkspaceAsks } from './asks.ts'
import { type DocsStore, useWorkDocs } from './docs-store.ts'
import { frontOf } from './docs.ts'
import { startsOf } from './empty-window.tsx'
import type { OpenProject } from './chat-project.ts'
import { ChatFrontContext } from '../lib/message-ways.ts'
import { useFront, useOver, useTerminals } from './front.ts'
import type { LayoutStore } from './layout-store.ts'
import { useLaidOut } from './layout-store.ts'
import { splitWays } from './pane-acts.ts'
import { Panes } from './pane-stacks.tsx'
import { behindSheet, PhoneSheet } from './phone-sheet.tsx'
import { usePhoneWork } from './phone-work.ts'
import type { WorkspaceReaders } from './readers.ts'
import { useGitStatus, useProjectMoves } from './readers.ts'
import { chatOf, sessionOf } from './route.ts'
import { agentNeed } from '../first-run/agent-need.ts'
import { WindowAsks } from './window-asks.tsx'
import { FirstSteps } from '../first-run/first-steps.tsx'
import { ShutSide } from './shut-side.tsx'
import { useSideFold } from './side-fold.ts'
import { LayerMain, openSettings } from './side-stack.tsx'
import { sideViews, type SideView } from './side-views.ts'
import { type PageSnapshot, usePageSelector } from './snapshot.ts'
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
import { offerSlots } from './workspace-slots.ts'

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
  /** Opens another project of localixd's, with a chat there where given (palette: projects). */
  readonly openProject?: OpenProject
  /** What the chat asks of the workspace: a file, a folder, a terminal, Git, a turn's changes. */
  readonly asks?: WorkspaceAsks
  /** What leads the window's bar: the host's crumbs (its machine, the project, the chat). */
  readonly lead?: ReactNode
  /** The host's rail beside the window's body, given the side's toggle and whether it shows. */
  readonly rail?: (toggle: () => void, visible: boolean) => ReactNode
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
  readonly keeper?: Keeper
  /** That localixd is the one of the computer the window is on (`Slots.keepsThis`). */
  readonly keepsThis?: true
  readonly agentWindow?: true
  /** The page is in a browser's tab: Settings asks its permission for alerts. */
  readonly browserAlerts?: true
  /** The machines the window can reach: Settings' Machines and the crumbs' Machines…. */
  readonly machines?: MachinesSlot
  /** What a new chat shows where no machine answers. */
  readonly noDaemon?: ReactNode
  /** The page signs in itself (a browser): its account is its own, not localixd's. */
  readonly ownAccount?: boolean
}

/** Fields the workspace chrome reads: excludes `view.open` so streaming never re-renders it. */
const selectWindow = (snap: PageSnapshot) => ({
  route: snap.route,
  connection: snap.view.connection,
  sessions: snap.view.sessions,
  terminals: snap.view.terminals.list,
  projects: snap.view.projects,
  account: snap.view.account,
  devices: snap.view.devices,
  system: snap.view.system,
  // The first start asks one thing at a time: what else a window asks waits for its agent.
  settled: agentNeed(snap.view) === 'none',
})

function useWindow(props: WorkspaceProps) {
  const { store, readers, folder } = props
  const picked = usePageSelector(store, selectWindow)
  const { route } = picked
  const reached = useReached(picked.connection.phase)
  // A terminal's shell ends with its tab: closed on the daemon once no session has it open.
  const endShell = useCallback((id: string) => store.host.post({ type: 'term.close', id }), [store])
  const work = useWorkDocs(props.docs, sessionOf(route), endShell)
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
  const changed = useProjectMoves(readers, picked.sessions, folder)
  // Only a phone's steps through a diff ask for the changed files here: the Git view reads its own.
  const git = useGitStatus(phone ? readers : null, `${side}|${changed.at}`)
  const phoneWork = usePhoneWork({
    phone,
    drawer: over,
    front,
    work,
    changed: git.files,
    layer: sideFold.top !== null,
    chat: chatOf(route) !== null,
  })
  // The phone's top line names no chat; it only knows whether the one shown is new.
  const phoneTitle = { fresh: chatOf(route) === null }
  const terminal = useTerminals(store, work, folder, front)
  // On a phone nothing sits beside the chat: a sheet is in front of it or gone, so the composer
  // is offered nothing of its own and what goes with a message is what the person attached.
  useTellChat(store, folder, phone ? null : frontOf(work.docs), picked.terminals)
  const showSide = (next: SideView) => {
    sideFold.put(false)
    setSide(next)
    if (!fits) over.set(true)
  }
  const { open } = front
  const own = { open, tabAt: work.pageAt, showSide }
  const asked = useWorkspaceAsks(props.asks, { ...own, root: folder, files: readers.files })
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
    chatTitle: chatName({ sessions: picked.sessions, chosen: chatOf(route) }, folder),
    route,
    drawer: over,
    store,
    readers,
    folder,
    picked,
    work,
    root,
    ...laidOut,
    front,
    ...sideFold,
    fits,
    changed,
    terminal,
    showSide,
    openFile: (path: string) => front.open({ kind: 'file', path }),
    asked,
    find,
    places,
    phone,
    phoneWork,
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

/** What a tab's menu does beyond closing: a terminal in its place, download, the Finder, a split. */
const tabWaysOf = (data: ReturnType<typeof useWindow>, props: WorkspaceProps) => ({
  folder: data.folder,
  addIn: data.terminal.addIn,
  download: remoteDownloader(props.readers.files, props.onDisk),
  reveal: props.onDisk?.reveal,
  ...splitWays(data.work, data.front),
  ...windowWays(data.work, sessionOf(data.route), props.newWindow),
})

/** What the collapsed left rail (`ShutSide`) renders beside the panes. */
const shutOf = (data: ReturnType<typeof useWindow>, props: WorkspaceProps, devices: boolean) => ({
  open: data.toggle,
  offered: sideViews(props.folder, data.picked.projects, devices),
  view: data.side,
  showSide: data.showSide,
  terminal: props.folder === '' ? null : data.terminal.show,
  settings: () => data.places.page('settings'),
  layer: data.top,
  pull: data.pull,
  account: props.ownAccount === true || !data.reached ? null : data.picked.account,
})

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
  const devices = useDevicesPort() !== null
  const { store, work, front, place, toggle, readers, changed } = data
  // A terminal that would not open is said as the page's toast, once.
  useSaidOnce(data.terminal.failure)
  // The window always holds its side, a project open or not (docs/windows.md, The side).
  const project = props.folder !== ''
  return (
    <WindowScope store={store} docs={props.docs} slots={offerSlots(props, data.phoneWork.useLayer)}>
      <div className="lx-ground lx-window" data-phone={data.phone || undefined}>
        <TitleBar {...titleOf(data, props)} />
        <div className="lx-window-body">
          {props.rail?.(toggle, place !== 'hidden')}
          <div className="lx-window-page">
            <div ref={data.root} className="lx-work-row">
              {place === 'hidden' && props.rail === undefined && !data.phone ? (
                <ShutSide {...shutOf(data, props, devices)} />
              ) : null}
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
                settings={() => data.places.page('settings')}
                terminal={project ? data.terminal.show : null}
                phone={data.phone ? data : null}
              />

              <ChatFrontContext.Provider value={front.showChat}>
                <Panes
                  adding={data.terminal.adding}
                  places={data.places}
                  store={store}
                  readers={readers}
                  {...behindSheet(data.phone, work, front)}
                  merged={data.laid.merged}
                  chat={data.chat}
                  changed={changed}
                  title={data.chatTitle}
                  starts={data.starts}
                  tabWays={tabWaysOf(data, props)}
                  project={project}
                  away={data.top !== null}
                />
              </ChatFrontContext.Provider>
              <LayerMain layer={data.top} store={store} nav={!data.fits} />
            </div>
            {data.phone ? (
              data.picked.settled && <FirstSteps here="mobile" />
            ) : (
              <WindowAsks view={data.picked} shellOff={data.terminal.shellOff} />
            )}
          </div>
        </div>
        {data.phone ? (
          <PhoneSheet
            key={sessionOf(data.route)}
            page={data.phoneWork.page}
            tabs={data.phoneWork.tabs}
            change={data.work.change}
            canDownload={props.onDisk === undefined}
            {...{ store, readers, changed }}
          />
        ) : null}
        <WorkspacePalette {...paletteOf(data, props)} />
      </div>
    </WindowScope>
  )
}
