/**
 * The workspace's side: three views of the project the head's crumbs name (`crumbs.tsx`, where
 * the server, the project and the chat are switched), with New Chat beside them: Sessions (its
 * chats, held to it), Files (its tree) and Git (its changes, each opening its diff). The chosen
 * view is the page's to keep. A layer another part pushes on the side (Settings) stands in their
 * place, its Back where the views were (`side-stack.tsx`).
 */
import type { LocalixAccountView } from '@localix-code/contracts'
import { motion } from 'motion/react'
import type { RefObject } from 'react'
import { useEffect, useMemo, useState } from 'react'

import { IconButton } from '../controls/button.tsx'
import { MOTION } from '../motion/transitions.ts'
import type { WorkspaceKeyId } from './key-table.ts'
import { keyWords } from './keys.ts'
import { SidebarViews, SideHead } from './window.tsx'
import { AccountFoot, accountRead } from '../home/account-foot.tsx'
import type { MenuAsk } from '../controls/menu.tsx'
import { GitPanel } from '../git/git-panel.tsx'
import { FileTree } from '../files/file-tree.tsx'
import type { TreeWays } from '../files/tree-manage.tsx'
import { SessionList } from '../home/session-list.tsx'
import { useSessionManage } from '../home/session-manage.tsx'
import type { PageStore } from '../page/store.ts'
import { draftChat } from './draft-chat.ts'
import { useNewWork } from './new-work.ts'
import { chatOf } from './route.ts'
import { usePageSelector } from './snapshot.ts'
import { useTabNames } from './tab-names.ts'
import { useReached } from '../home/use-reached.ts'
import { RecentProjects } from './recent-projects.tsx'
import { LayerSide, SIDE_IN, useSideMovedOff, useSideTop } from './side-stack.tsx'
import type { WorkspaceReaders } from './readers.ts'

export const SIDE_VIEWS = ['sessions', 'files', 'git'] as const
export type SideView = (typeof SIDE_VIEWS)[number]

/**
 * The views the side offers for `folder`: Sessions always; Files only with a project open; Git
 * only for a project that is a repository (its row in the machine's projects says so; one not
 * listed yet is taken as one, and its view says plainly when it is not). A view with nothing to
 * show is not offered at all, so nothing fails where there was nothing to read.
 */
export function sideViews(
  folder: string,
  projects: readonly { readonly path: string; readonly repo: boolean }[],
): readonly SideView[] {
  if (folder === '') return ['sessions']
  const row = projects.find((project) => project.path === folder)
  return row === undefined || row.repo ? SIDE_VIEWS : ['sessions', 'files']
}

/** The view to show: the chosen one while it is offered, else Sessions. */
export function shownView(view: SideView, offered: readonly SideView[]): SideView {
  return offered.includes(view) ? view : 'sessions'
}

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
  /** Anything whose change means the files may have changed. */
  readonly changed: unknown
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

const footTitle = (label: string, id: WorkspaceKeyId): string => {
  const shortcut = keyWords(id)
  return shortcut === '' ? label : `${label} (${shortcut})`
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
          {terminal === null ? null : (
            <IconButton
              icon="terminal"
              label="Show Terminal"
              title={footTitle('Show Terminal', 'show-terminal')}
              onClick={terminal}
            />
          )}
          {settings === undefined ? null : (
            <IconButton
              icon="gear"
              label="Settings"
              title={footTitle('Settings', 'settings')}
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
  const { route, sessions, listing, harnesses, terminals } = usePageSelector(store, (snap) => ({
    route: snap.route,
    sessions: snap.view.sessions,
    listing: snap.view.listing,
    harnesses: snap.view.connection.harnesses,
    terminals: snap.view.terminals.list,
  }))
  const newWork = useNewWork()
  const names = useTabNames(terminals)
  const { manage, questions } = useSessionManage(store)
  // No project open: the sessions of every project, each with its folder's name.
  const folders = useMemo(() => (folder === '' ? [] : [folder]), [folder])
  return (
    <>
      {questions}
      {folder === '' && openProject ? <RecentProjects store={store} open={openProject} /> : null}
      <SessionList
        rows={sessions}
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

/** The side's Files and Git views, drawn by the side and by the phone's drawer alike. */
export function SidePages(props: Omit<SideProps, 'fold' | 'sessionSearch' | 'setView' | 'view'>) {
  const { store, readers, folder, chosen } = props
  const name = folder.split('/').filter(Boolean).at(-1) ?? folder
  return {
    files: (
      <FileTree
        project={name}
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
        folder={name}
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

export function Side(props: SideProps) {
  const { store, folder, setView } = props
  const { projects, phase, account } = usePageSelector(store, (snap) => ({
    projects: snap.view.projects,
    phase: snap.view.connection.phase,
    account: snap.view.account,
  }))
  const offered = sideViews(folder, projects)
  const view = shownView(props.view, offered)
  const reached = useReached(phase)
  const visited = useVisitedViews(folder, view)
  // A layer on top of the side (Settings) draws in its place, in the same frame (`side-stack.tsx`).
  const top = useSideTop()
  const back = useSideMovedOff()
  const pages = SidePages(props)
  const showFiles = offered.includes('files') && (view === 'files' || visited.has('files'))
  const showGit = offered.includes('git') && (view === 'git' || visited.has('git'))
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
        <div
          className="lx-side-content"
          id="session-view"
          aria-labelledby="ss"
          role="tabpanel"
          hidden={view !== 'sessions'}
        >
          <Sessions
            store={store}
            folder={folder}
            search={props.sessionSearch}
            add={props.newSession}
            openProject={props.openProject}
          />
        </div>
        {showFiles ? (
          <div
            className="lx-side-content"
            id="files-view"
            aria-labelledby="sf"
            role="tabpanel"
            hidden={view !== 'files'}
          >
            {pages.files}
          </div>
        ) : null}
        {showGit ? (
          <div
            className="lx-side-content"
            id="git-view"
            aria-labelledby="sv-git"
            role="tabpanel"
            hidden={view !== 'git'}
          >
            {pages.git}
          </div>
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
