/**
 * The workspace's palette wired to it: ⌘P, ⌃⌘P (on Projects) or the side's search button opens it, and
 * what it finds does what the workspace does elsewhere: a chat is navigated to, a file opens as
 * a document, a command shows a side's view or the project's terminal, another project is the
 * host's to open. The palette itself is `palette/palette.tsx`.
 */
import type { WorkspaceKeyId } from './keys.ts'
import { keyWords, NEW_WORK_SESSION } from './keys.ts'
import type { SessionRow } from '@localix-code/contracts'
import type { RefObject } from 'react'

import { usePageSelector } from './snapshot.ts'
import { picturesOf } from '../controls/session-mark.tsx'
import type { PageStore } from '../page/store.ts'
import type { PaletteCommand, PaletteSources } from '../palette/palette-entries.ts'
import type { Scope } from '../palette/palette.tsx'
import { Palette } from '../palette/palette.tsx'
import { chatsOfProject } from './chat-project.ts'
import type { Terminals } from './front.ts'
import { callGoesOn } from '../voice/call.ts'
import type { WorkspaceReaders } from './readers.ts'
import type { SideView } from './side-views.ts'

export interface WorkspacePaletteProps {
  /** Whether it is open, on which scope, and the side's search button that opens it. */
  readonly find: {
    readonly open: boolean
    readonly scope: Scope
    readonly set: (scope: Scope | null) => void
    readonly finder: RefObject<HTMLElement | null>
  }
  readonly store: PageStore
  readonly readers: WorkspaceReaders
  readonly folder: string
  readonly openFile: (path: string) => void
  /** A view of the side, shown and brought in where it does not fit beside the panes. */
  readonly showSide: (view: SideView) => void
  /** The project's terminals: its own brought in front, or another one. */
  readonly terminal: Terminals
  readonly openProject: ((path: string) => void) | null
  /** Opens the last closed tab again (⇧⌘T, which a browser's own tab keeps for itself). */
  readonly reopen: () => void
}

/** A command with the chord in effect for `key`, where the table has one for it. */
const command = ({
  key,
  ...said
}: Omit<PaletteCommand, 'keys'> & { readonly key?: WorkspaceKeyId }): PaletteCommand => {
  const keys = key === undefined ? '' : keyWords(key)
  return keys === '' ? said : { ...said, keys }
}

/** What the palette does of the workspace's own. */
function commandsOf(props: WorkspacePaletteProps): readonly PaletteCommand[] {
  const { store, showSide, terminal, reopen } = props
  return [
    command({
      id: 'new-chat',
      title: NEW_WORK_SESSION,
      icon: 'plus',
      key: 'new-work-session',
      run: () => {
        callGoesOn()
        store.host.navigate({ kind: 'home' })
      },
    }),
    command({
      id: 'terminal',
      title: 'Show Terminal',
      icon: 'terminal',
      key: 'show-terminal',
      run: terminal.show,
    }),
    command({
      id: 'new-terminal',
      title: 'New Terminal',
      icon: 'terminal',
      key: 'new-terminal',
      run: terminal.add,
    }),
    command({
      id: 'sessions',
      title: 'Show Sessions',
      icon: 'history',
      run: () => showSide('sessions'),
    }),
    command({ id: 'files', title: 'Show Files', icon: 'file', run: () => showSide('files') }),
    command({ id: 'git', title: 'Show Git', icon: 'branch', run: () => showSide('git') }),
    command({
      id: 'reopen-tab',
      title: 'Reopen Closed Tab',
      icon: 'history',
      key: 'reopen-tab',
      run: reopen,
    }),
  ]
}

function OpenWorkspacePalette(props: WorkspacePaletteProps) {
  const { find, store, folder, openFile, openProject } = props
  const { sessions, harnesses, apps, projects } = usePageSelector(store, (snap) => ({
    sessions: snap.view.sessions,
    harnesses: snap.view.connection.harnesses,
    apps: snap.view.apps,
    projects: snap.view.projects,
  }))
  const sources: PaletteSources = {
    folder,
    sessions: chatsOfProject(sessions, folder, projects).map((row) => ({
      id: row.id,
      title: row.title,
      updatedAt: row.updatedAt,
      mark: { of: row, ...picturesOf(row, { harnesses, apps }) },
    })),
    projects,
    commands: commandsOf(props),
    openSession: (id) => store.host.navigate({ kind: 'session', session: id as SessionRow['id'] }),
    openProject,
    openFile,
  }
  return (
    <Palette
      // A new body each time it opens on another scope, so ⌃⌘P while it is open on All moves it.
      key={find.scope}
      close={() => find.set(null)}
      anchor={find.finder}
      scope={find.scope}
      sources={sources}
      search={props.readers.files.search}
    />
  )
}

export function WorkspacePalette(props: WorkspacePaletteProps) {
  if (!props.find.open) return null
  return <OpenWorkspacePalette {...props} />
}
