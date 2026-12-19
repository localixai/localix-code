/**
 * The workspace's palette wired to it: ⌘P, ⌃⌘P (on Projects) or the side's search button opens it, and
 * what it finds does what the workspace does elsewhere: a chat is navigated to, a file opens as
 * a document, a command shows a side's view or the project's terminal, another project is the
 * host's to open. The palette itself is `palette/palette.tsx`.
 */
import { NEW_WORK_SESSION } from './keys.ts'
import type { SessionRow } from '@localix-code/contracts'
import type { RefObject } from 'react'
import { useMemo } from 'react'

import { inFolders } from '../lib/paths.ts'
import { usePageSelector } from './snapshot.ts'
import type { PageStore } from '../page/store.ts'
import type { PaletteCommand, PaletteSources } from '../palette/palette-entries.ts'
import type { Scope } from '../palette/palette.tsx'
import { Palette } from '../palette/palette.tsx'
import type { Terminals } from './front.ts'
import type { WorkspaceReaders } from './readers.ts'
import type { SideView } from './side.tsx'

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

function useCommands(props: WorkspacePaletteProps): readonly PaletteCommand[] {
  const { store, showSide, terminal, reopen } = props
  return useMemo(
    () => [
      {
        id: 'new-chat',
        title: NEW_WORK_SESSION,
        icon: 'plus',
        run: () => store.host.navigate({ kind: 'home' }),
      },
      { id: 'terminal', title: 'Show Terminal', icon: 'terminal', run: terminal.show },
      { id: 'new-terminal', title: 'New Terminal', icon: 'terminal', run: terminal.add },
      { id: 'sessions', title: 'Show Sessions', icon: 'history', run: () => showSide('sessions') },
      { id: 'files', title: 'Show Files', icon: 'file', run: () => showSide('files') },
      { id: 'git', title: 'Show Git', icon: 'branch', run: () => showSide('git') },
      { id: 'reopen-tab', title: 'Reopen Closed Tab', icon: 'history', run: reopen },
    ],
    [store, showSide, terminal, reopen],
  )
}

function OpenWorkspacePalette(props: WorkspacePaletteProps) {
  const { find, store, folder, openFile, openProject } = props
  const { sessions, projects } = usePageSelector(store, (snap) => ({
    sessions: snap.view.sessions,
    projects: snap.view.projects,
  }))
  const commands = useCommands(props)
  const sources = useMemo<PaletteSources>(
    () => ({
      folder,
      sessions: sessions
        .filter((row) => inFolders(row.cwd, [folder]))
        .map((row) => ({ id: row.id, title: row.title, updatedAt: row.updatedAt })),
      projects,
      commands,
      openSession: (id) =>
        store.host.navigate({ kind: 'session', session: id as SessionRow['id'] }),
      openProject,
      openFile,
    }),
    [folder, sessions, projects, commands, store, openProject, openFile],
  )
  return (
    <Palette
      // A new body each time it opens on another scope, so ⌃⌘P while it is open on All moves it.
      key={find.scope}
      open={find.open}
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
