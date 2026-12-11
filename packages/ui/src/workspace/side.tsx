/**
 * The workspace's side: three views of the project the head's crumbs name (`crumbs.tsx`, where
 * the server, the project and the chat are switched), with New Chat beside them: Sessions (its
 * chats, held to it), Files (its tree) and Git (its changes, each opening its diff). The chosen
 * view is the page's to keep.
 */
import type { RefObject } from 'react'

import { IconButton } from '../controls/button.tsx'
import { Segmented } from '../controls/segmented.tsx'
import { GitPanel } from '../git/git-panel.tsx'
import { FileTree } from '../files/file-tree.tsx'
import { SessionList } from '../home/session-list.tsx'
import { useSessionManage } from '../home/session-manage.tsx'
import type { PageStore } from '../page/store.ts'
import { usePageSnapshot } from './snapshot.ts'
import type { WorkspaceReaders } from './readers.ts'

export const SIDE_VIEWS = ['sessions', 'files', 'git'] as const
export type SideView = (typeof SIDE_VIEWS)[number]

const VIEW_LABELS: readonly { readonly value: SideView; readonly label: string }[] = [
  { value: 'sessions', label: 'Sessions' },
  { value: 'files', label: 'Files' },
  { value: 'git', label: 'Git' },
]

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
  /** The palette's button: its element, and what a press does. */
  readonly find: { readonly ref: RefObject<HTMLButtonElement | null>; readonly open: () => void }
  /** The sessions' search field, which ⇧⌘A puts the keyboard in. */
  readonly sessionSearch: RefObject<HTMLInputElement | null>
  /** An entry was renamed in the tree: what is open of it follows. */
  readonly renamed: (from: string, to: string) => void
  /** An entry the Files tree is to show (`asks.ts`). */
  readonly reveal?: { readonly path: string } | null
}

function Sessions(props: {
  readonly store: PageStore
  readonly folder: string
  readonly search: RefObject<HTMLInputElement | null>
}) {
  const { store, folder } = props
  const { view } = usePageSnapshot(store)
  const { manage, questions } = useSessionManage(store)
  return (
    <>
      {questions}
      <SessionList
        rows={view.sessions}
        listing={view.listing}
        harnesses={view.connection.harnesses}
        folders={[folder]}
        open={(row) => store.host.navigate({ kind: 'session', session: row.id })}
        start={null}
        held
        manage={manage}
        searchRef={props.search}
      />
    </>
  )
}

export function Side(props: SideProps) {
  const { store, readers, folder, view, setView, chosen } = props
  return (
    <aside className="flex min-w-0 flex-1 flex-col" aria-label="Project">
      <div className="flex flex-col gap-1 px-2 pt-2">
        <div className="flex items-center gap-1">
          <div className="min-w-0 flex-1">
            <Segmented
              label="Side"
              role="tablist"
              stretch
              choices={VIEW_LABELS}
              value={view}
              pick={setView}
            />
          </div>
          <IconButton
            ref={props.find.ref}
            icon="search"
            label="Search (⌘P)"
            onClick={props.find.open}
          />
          <IconButton
            icon="plus"
            label="New chat"
            onClick={() => store.host.navigate({ kind: 'home' })}
          />
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-2 pt-2" role="tabpanel">
        {view === 'sessions' ? (
          <Sessions store={store} folder={folder} search={props.sessionSearch} />
        ) : null}
        {view === 'files' ? (
          <FileTree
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
            }}
          />
        ) : null}
        {view === 'git' ? (
          <GitPanel
            git={readers.git}
            tick={props.changed}
            openDiff={props.openDiff}
            openFile={props.openFile}
          />
        ) : null}
      </div>
    </aside>
  )
}
