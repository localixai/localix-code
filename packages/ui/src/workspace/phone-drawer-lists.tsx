/**
 * The phone drawer's lists: the project's chats by day, narrowed by the foot's search; and the
 * machine's terminals, one opening as the page over the chat, New Terminal first. Going to one
 * shuts the drawer.
 */
import type { PageStore } from '../page/store.ts'
import { SessionList } from '../home/session-list.tsx'
import { useSessionManage } from '../home/session-manage.tsx'
import { TerminalList } from '../terminals/terminal-list.tsx'
import type { DraftChat } from '../home/session-draft.tsx'
import { draftChat } from './draft-chat.ts'
import { useNewWork } from './new-work.ts'
import { RecentProjects } from './recent-projects.tsx'
import { usePageSnapshot } from './snapshot.ts'

export function DrawerChats(props: {
  readonly store: PageStore
  readonly folder: string
  readonly query: string
  readonly close: () => void
  /** With no project open, the recent projects come first, each opened with one press. */
  readonly openProject?: ((path: string) => void) | undefined
  /** Goes to the project's new chat: its row heads the list while it is the one shown. */
  readonly newSession: () => void
}) {
  const { store, folder, close, openProject } = props
  const { view, route } = usePageSnapshot(store)
  const newWork = useNewWork()
  const { manage, questions } = useSessionManage(store)
  return (
    <>
      {questions}
      {folder === '' && openProject ? (
        <RecentProjects
          store={store}
          open={(path) => {
            close()
            openProject(path)
          }}
        />
      ) : null}
      <SessionList
        rows={view.sessions}
        listing={view.listing}
        harnesses={view.connection.harnesses}
        // No project open: the chats of every project, each with its folder's name.
        folders={folder === '' ? [] : [folder]}
        open={(row) => {
          close()
          store.host.navigate({ kind: 'session', session: row.id })
        }}
        start={null}
        held
        query={props.query}
        manage={manage}
        draft={phoneDraft(
          draftChat(
            { route, sessions: view.sessions, folder, holds: newWork?.holds === true },
            () => {
              close()
              props.newSession()
            },
          ),
        )}
      />
    </>
  )
}

/** The new chat on a phone: the screen itself while it is shown, so no row of its own then; a
 *  row named New chat, as the top line names it, while it holds words under another chat. */
const phoneDraft = (draft: DraftChat | null): DraftChat | null =>
  draft === null || draft.shown ? null : { ...draft, name: 'New chat' }

export function DrawerTerminals(props: {
  readonly store: PageStore
  readonly terminals: { readonly open: (id: string) => void; readonly add: () => void }
}) {
  const { view } = usePageSnapshot(props.store)
  const { terminals } = props
  return (
    // A terminal rises in its sheet over the drawer, which stays as it was under it.
    <TerminalList list={view.terminals.list} open={terminals.open} start={terminals.add} />
  )
}
