/**
 * The workspace's side: three views of the project the head's crumbs name (`crumbs.tsx`, where
 * the server, the project and the chat are switched), with New Chat beside them: Sessions (its
 * chats, held to it), Files (its tree) and Git (its changes, each opening its diff), and after them
 * Devices, the computer's own (`device/devices-panel.tsx`). The chosen
 * view is the page's to keep. A layer another part pushes on the side (Settings) stands in their
 * place, its Back where the views were (`side-stack.tsx`).
 */
import type { LocalixAccountView } from '@localix-code/contracts'
import { motion } from 'motion/react'
import type { ReactNode, RefObject } from 'react'
import { useEffect, useMemo, useState } from 'react'

import { IconButton } from '../controls/button.tsx'
import { keyIn } from '../lib/project-key.ts'
import { MOTION } from '../motion/transitions.ts'
import { DevicesPanel } from '../device/devices-panel.tsx'
import { useDevicesPort } from '../device/devices-port.ts'
import { withKeys } from './keys.ts'
import { SidebarViews, SideHead } from './window.tsx'
import { AccountFoot, accountRead } from '../home/account-foot.tsx'
import type { MenuAsk } from '../controls/menu.tsx'
import { GitPanel } from '../git/git-panel.tsx'
import { FileTree } from '../files/file-tree.tsx'
import type { ProjectMoves } from '../files/project-moves.ts'
import type { TreeWays } from '../files/tree-manage.tsx'
import { SessionList } from '../home/session-list.tsx'
import { useSessionManage } from '../home/session-manage.tsx'
import type { PageStore } from '../page/store.ts'
import { chatsOfProject } from './chat-project.ts'
import { draftChat } from './draft-chat.ts'
import { useNewWork } from './new-work.ts'
import { chatOf } from './route.ts'
import { usePageSelector } from './snapshot.ts'
import { useTabNames } from './tab-names.ts'
import { useReached } from '../home/use-reached.ts'
import { RecentProjects } from './recent-projects.tsx'
import { LayerSide, SIDE_IN, useSideMovedOff, useSideTop } from './side-stack.tsx'
import type { WorkspaceReaders } from './readers.ts'
import type { SideView } from './side-views.ts'
import { SmallWindowButton } from '../small-window/open-button.tsx'
import { shownView, sideViews } from './side-views.ts'

export interface SideProps {
  readonly store: PageStore
  readonly readers: WorkspaceReaders
  readonly folder: string
  readonly view: SideView
  readonly setView: (view: SideView) => void
  readonly openFile: (path: string) => void
  readonly openDiff: (path: string) => void
  /** The file or diff in front, by its path in the project. */
  readonly chosen: string | null
  /** What moved in the project: its files, its Git. */
  readonly changed: ProjectMoves
  /** Hides the side. */
  readonly fold: () => void
  readonly account: boolean
  /** The sessions' search field, which ⇧⌘A puts the keyboard in. */
  readonly sessionSearch: RefObject<HTMLInputElement | null>
  /** An entry was renamed in the tree: what is open of it follows. */
  readonly renamed: (from: string, to: string) => void
  /** An entry the Files tree is to show (`asks.ts`). */
  readonly reveal?: { readonly path: string } | null
  /** An ask to open the Git view's branch menu (the composer's branch chip). */
  readonly branchMenu?: MenuAsk | null
  /** The computer's devices: the one in front, a tab of one (or of their offer, null), and one beside
   *  the pane in front, where panes stand beside each other. */
  readonly devices: {
    readonly front: string | null
    readonly open: (id: string | null) => void
    readonly beside: ((id: string) => void) | null
  }
  /** Starts a new work session: the chat in front, its field ready to type in. */
  readonly newSession: () => void
  /** The host's own ways with an entry (its menu's Show in Finder, New Terminal Here…). */
  readonly ways?: TreeWays
  /** Opens a project of the machine: with no project open, the side lists the recent ones. */
  readonly openProject?: ((path: string) => void) | undefined
  /** Opens Settings as the side's layer (sidebar footer). */
  readonly settings?: () => void
  /** Shows or opens the project's terminal; null when no project is open. */
  readonly terminal?: (() => void) | null
}

function SideFoot(props: {
  readonly account: LocalixAccountView | null
  readonly terminal: (() => void) | null
  readonly settings: (() => void) | undefined
}) {
  const { account, terminal, settings } = props
  if (account === null && terminal === null && settings === undefined) return null
  return (
    <div className="lx-side-foot">
      {account === null ? null : <AccountFoot account={account} />}
      {terminal !== null || settings !== undefined ? (
        <div className="lx-side-foot-acts">
          <SmallWindowButton />
          {terminal === null ? null : (
            <IconButton
              icon="terminal"
              label="Show Terminal"
              title={withKeys('Show Terminal', 'show-terminal')}
              onClick={terminal}
            />
          )}
          {settings === undefined ? null : (
            <IconButton
              icon="gear"
              label="Settings"
              title={withKeys('Settings', 'settings')}
              onClick={settings}
            />
          )}
        </div>
      ) : null}
    </div>
  )
}

function Sessions(props: {
  readonly store: PageStore
  readonly folder: string
  readonly search: RefObject<HTMLInputElement | null>
  readonly add: () => void
  readonly openProject: ((path: string) => void) | undefined
}) {
  const { store, folder, openProject } = props
  const { route, sessions, projects, listing, harnesses, terminals } = usePageSelector(
    store,
    (snap) => ({
      route: snap.route,
      sessions: snap.view.sessions,
      projects: snap.view.projects,
      listing: snap.view.listing,
      harnesses: snap.view.connection.harnesses,
      terminals: snap.view.terminals.list,
    }),
  )
  const newWork = useNewWork()
  const names = useTabNames(terminals)
  const { manage, questions } = useSessionManage(store)
  // No project open: the sessions of every project, each with its folder's name.
  const folders = useMemo(() => (folder === '' ? [] : [folder]), [folder])
  const mine = useMemo(
    () => (folder === '' ? sessions : chatsOfProject(sessions, folder, projects)),
    [sessions, folder, projects],
  )
  return (
    <>
      {questions}
      {folder === '' && openProject ? <RecentProjects store={store} open={openProject} /> : null}
      <SessionList
        rows={mine}
        listing={listing}
        harnesses={harnesses}
        folders={folders}
        open={(row) => store.host.navigate({ kind: 'session', session: row.id })}
        start={null}
        held
        manage={manage}
        searchRef={props.search}
        work={{ add: props.add, chosen: chatOf(route) }}
        draft={draftChat(
          {
            route,
            sessions,
            folder,
            holds: newWork?.holds === true,
            docs: newWork?.docs,
            names,
          },
          props.add,
        )}
      />
    </>
  )
}

/** The side's Files and Git views, drawn by the side and by the phone's drawer alike. Each is its
 *  project's own: with another one the view starts anew, nothing of the first left in it. */
export function SidePages(
  props: Omit<SideProps, 'devices' | 'fold' | 'sessionSearch' | 'setView' | 'view'>,
) {
  const { store, readers, folder, chosen } = props
  const name = folder.split('/').filter(Boolean).at(-1) ?? folder
  return {
    files: (
      <FileTree
        key={folder}
        project={name}
        memory={keyIn(readers.files, '')}
        list={readers.list}
        changes={readers.changes}
        pick={props.openFile}
        chosen={chosen}
        changed={props.changed}
        reveal={props.reveal ?? null}
        manage={{
          files: readers.files,
          copy: (text) => store.host.post({ type: 'copy', text }),
          renamed: props.renamed,
          ...(props.ways ? { ways: props.ways } : {}),
        }}
      />
    ),
    git: (
      <GitPanel
        key={folder}
        root={readers.files.root}
        git={readers.git}
        tick={props.changed}
        openDiff={props.openDiff}
        openFile={props.openFile}
        branchMenu={props.branchMenu ?? null}
      />
    ),
  }
}

/** Remembers visited sidebar tabs per project so switching tabs never unmounts Files or Git. */
function useVisitedViews(folder: string, view: SideView): ReadonlySet<SideView> {
  const [seen, setSeen] = useState<{
    readonly folder: string
    readonly views: ReadonlySet<SideView>
  }>(() => ({ folder, views: new Set<SideView>(['sessions', view]) }))
  useEffect(() => {
    setSeen((prev) => {
      if (prev.folder !== folder) return { folder, views: new Set<SideView>(['sessions', view]) }
      if (prev.views.has(view)) return prev
      const next = new Set(prev.views)
      next.add(view)
      return { folder, views: next }
    })
  }, [folder, view])
  return seen.folder === folder ? seen.views : new Set<SideView>(['sessions', view])
}

/** One view's place in the side, named by its tab. */
function Pane(props: {
  readonly id: string
  readonly by: string
  readonly shown: boolean
  readonly children: ReactNode
}) {
  return (
    <div
      className="lx-side-content"
      id={props.id}
      aria-labelledby={props.by}
      role="tabpanel"
      hidden={!props.shown}
    >
      {props.children}
    </div>
  )
}

export function Side(props: SideProps) {
  const { store, folder, setView } = props
  const { projects, phase, account } = usePageSelector(store, (snap) => ({
    projects: snap.view.projects,
    phase: snap.view.connection.phase,
    account: snap.view.account,
  }))
  const port = useDevicesPort()
  const offered = sideViews(folder, projects, port !== null)
  const view = shownView(props.view, offered)
  const reached = useReached(phase)
  const visited = useVisitedViews(folder, view)
  // A layer on top of the side (Settings) draws in its place, in the same frame (`side-stack.tsx`).
  const top = useSideTop()
  const back = useSideMovedOff()
  const pages = SidePages(props)
  // Files and Git once seen stay as they were left; the devices are followed only while shown.
  const kept = (each: SideView) => offered.includes(each) && (view === each || visited.has(each))
  const footAccount =
    props.account && (reached || accountRead(account) || phase === 'starting') ? account : null
  return (
    <>
      {top !== null ? <LayerSide layer={top} fold={props.fold} /> : null}
      <motion.aside
        className="lx-work-side"
        aria-label="Project"
        hidden={top !== null}
        initial={back ? SIDE_IN.views : false}
        animate={SIDE_IN.shown}
        transition={MOTION.item}
      >
        <SideHead
          views={<SidebarViews offered={offered} active={view} choose={setView} />}
          fold={<IconButton icon="sidebar" label="Hide the sidebar" onClick={props.fold} />}
        />
        <Pane id="session-view" by="ss" shown={view === 'sessions'}>
          <Sessions
            store={store}
            folder={folder}
            search={props.sessionSearch}
            add={props.newSession}
            openProject={props.openProject}
          />
        </Pane>
        {kept('files') ? (
          <Pane id="files-view" by="sf" shown={view === 'files'}>
            {pages.files}
          </Pane>
        ) : null}
        {kept('git') ? (
          <Pane id="git-view" by="sv-git" shown={view === 'git'}>
            {pages.git}
          </Pane>
        ) : null}
        {port !== null && view === 'devices' ? (
          <Pane id="devices-view" by="sv-devices" shown>
            <DevicesPanel port={port} front={props.devices.front} ways={props.devices} />
          </Pane>
        ) : null}
        <SideFoot
          account={footAccount}
          terminal={props.terminal ?? null}
          settings={props.settings}
        />
      </motion.aside>
    </>
  )
}
