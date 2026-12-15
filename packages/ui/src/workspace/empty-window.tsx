/**
 * The workspace with nothing open, as the app's window says it: a short column of what to start,
 * each its words and its key, in the middle of the pane. New Work Session, New Terminal, Chat,
 * Changes, and Open Folder… where the host opens folders: its own folder picker (⌘O) where it
 * gives one, else the palette's Projects (⌃⌘P). Each shows the chord in effect, none where the
 * person removed it. No picture and no frame.
 */
import { StartList } from '../controls/start-list.tsx'
import type { PageStore } from '../page/store.ts'
import type { Front } from './front.ts'
import type { WorkspaceKeyId } from './keys.ts'
import { keyWords, NEW_WORK_SESSION } from './keys.ts'
import { useShortcuts } from './shortcuts.ts'
import type { SideView } from './side.tsx'

export interface EmptyActs {
  readonly newSession: () => void
  readonly newTerminal: () => void
  readonly chat: () => void
  readonly changes: () => void
  /** Opens another folder, and the shortcut that does the same; absent where the host has none. */
  readonly openFolder?: { readonly run: () => void; readonly key: WorkspaceKeyId } | undefined
}

export function EmptyWindow({ acts }: { readonly acts: EmptyActs }) {
  // Drawn again when the person changes a chord in Settings, so each start shows the one in effect.
  useShortcuts()
  return (
    <div className="lx-empty-work">
      <StartList
        label="Start"
        starts={[
          {
            id: 'session',
            label: NEW_WORK_SESSION,
            chord: keyWords('new-work-session'),
            run: acts.newSession,
          },
          {
            id: 'terminal',
            label: 'New Terminal',
            chord: keyWords('new-terminal'),
            run: acts.newTerminal,
          },
          { id: 'chat', label: 'Chat', chord: keyWords('chat'), run: acts.chat },
          { id: 'changes', label: 'Changes', run: acts.changes },
          ...(acts.openFolder
            ? [
                {
                  id: 'folder',
                  label: 'Open Folder…',
                  chord: keyWords(acts.openFolder.key),
                  run: acts.openFolder.run,
                },
              ]
            : []),
        ]}
      />
    </div>
  )
}

/** What the empty pane offers, each as its key would do it. */
export function startsOf(of: {
  readonly store: PageStore
  readonly front: Front
  readonly terminal: { readonly add: () => void }
  readonly showSide: (view: SideView) => void
  readonly find: { readonly set: (scope: 'Projects') => void }
  readonly switches: boolean
  /** The host's own folder picker (⌘O), when it gives one. */
  readonly host: { readonly openFolder?: (() => void) | undefined }
}): EmptyActs {
  const { store, front } = of
  return {
    newSession: () => {
      store.host.navigate({ kind: 'home' })
      front.showChat()
      store.receive({ type: 'focus' })
    },
    newTerminal: of.terminal.add,
    chat: front.showChat,
    changes: () => of.showSide('git'),
    ...folderOf(of),
  }
}

/** Open Folder…: the host's folder picker where it gives one, else the Projects palette. */
function folderOf(of: Parameters<typeof startsOf>[0]): Pick<EmptyActs, 'openFolder'> {
  const picker = of.host.openFolder
  if (picker) return { openFolder: { run: picker, key: 'open-folder' } }
  if (!of.switches) return {}
  return { openFolder: { run: () => of.find.set('Projects'), key: 'switch-project' } }
}
