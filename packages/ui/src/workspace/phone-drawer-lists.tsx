/**
 * The phone drawer's lists: the project's sessions by day, narrowed by the foot's search; and the
 * active session's terminals (excluding terminals owned by other sessions, with unattached
 * computer terminals listed separately for remote pickup), one opening as the sheet over the chat.
 */
import type { TerminalEntry } from '@localix-code/contracts'
import { useSyncExternalStore } from 'react'

import { Icon } from '../icons/icon.tsx'
import type { PageStore } from '../page/store.ts'
import { SessionList } from '../home/session-list.tsx'
import { useSessionManage } from '../home/session-manage.tsx'
import { TerminalList } from '../terminals/terminal-list.tsx'
import type { DraftChat } from '../home/session-draft.tsx'
import type { DocsStore } from './docs-store.ts'
import type { WorkDocs } from './docs.ts'
import { terminalOf } from './docs.ts'
import { draftChat } from './draft-chat.ts'
import { useNewWork } from './new-work.ts'
import { RecentProjects } from './recent-projects.tsx'
import { sessionOf } from './route.ts'
import { usePageSnapshot } from './snapshot.ts'
import { useTabNames } from './tab-names.ts'

export interface ScopedTerminals {
  /** Terminals owned by the active session; null while the daemon's list is loading. */
  readonly own: readonly TerminalEntry[] | null
  /** Unattached terminals on this computer (not owned by any session in docs). */
  readonly computer: readonly TerminalEntry[]
}

/** Splits daemon terminals into the active session's own and unattached computer terminals,
 *  excluding terminals owned by other sessions so sessions never leak across each other. */
export function scopeDrawerTerminals(
  list: readonly TerminalEntry[] | null,
  activeDocs: WorkDocs,
  allDocs: readonly WorkDocs[],
): ScopedTerminals {
  if (list === null) return { own: null, computer: [] }
  const activeIds = new Set(
    activeDocs.docs.map(terminalOf).filter((id): id is string => id !== null),
  )
  const ownedIds = new Set<string>()
  for (const work of allDocs)
    for (const doc of work.docs) {
      const id = terminalOf(doc)
      if (id !== null) ownedIds.add(id)
    }
  return {
    own: list.filter((entry) => activeIds.has(entry.id)),
    computer: list.filter((entry) => !ownedIds.has(entry.id)),
  }
}

export function DrawerChats(props: {
  readonly store: PageStore
  readonly folder: string
  readonly query: string
  readonly close: () => void
  /** With no project open, the recent projects come first, each opened with one press. */
  readonly openProject?: ((path: string) => void) | undefined
  /** Goes to the project's new session: its row heads the list while it holds open tools/draft. */
  readonly newSession: () => void
}) {
  const { store, folder, close, openProject } = props
  const { view, route } = usePageSnapshot(store)
  const newWork = useNewWork()
  const names = useTabNames(view.terminals.list)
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
        // No project open: the sessions of every project, each with its folder's name.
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
            {
              route,
              sessions: view.sessions,
              folder,
              holds: newWork?.holds === true,
              docs: newWork?.docs,
              names,
            },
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

/** The new session on a phone: the screen itself while it is shown, so no row of its own then; a
 *  row named New Session (with its icon and tool summary) while it holds open tools or text under
 *  another session. */
const phoneDraft = (draft: DraftChat | null): DraftChat | null =>
  draft === null || draft.shown ? null : draft

export function DrawerTerminals(props: {
  readonly store: PageStore
  readonly docs: DocsStore
  readonly terminals: { readonly open: (id: string) => void; readonly add: () => void }
}) {
  const { view, route } = usePageSnapshot(props.store)
  const session = sessionOf(route)
  const allDocs = useSyncExternalStore(props.docs.subscribe, props.docs.every)
  const activeDocs = props.docs.get(session)
  const { own, computer } = scopeDrawerTerminals(view.terminals.list, activeDocs, allDocs)
  const { terminals } = props
  if (own === null || computer.length === 0) {
    return <TerminalList list={own} open={terminals.open} start={terminals.add} />
  }
  return (
    <>
      {own.length > 0 ? (
        <TerminalList list={own} open={terminals.open} start={terminals.add} />
      ) : (
        <section className="lx-sessions" aria-label="Session terminals">
          <ul className="lx-session-rows">
            <li className="lx-session-row">
              <button type="button" className="lx-session-button" onClick={terminals.add}>
                <span className="lx-row-lead">
                  <Icon name="plus" />
                </span>
                <span className="lx-row-body">
                  <span className="lx-row-title">New Terminal</span>
                </span>
              </button>
            </li>
          </ul>
        </section>
      )}
      <div className="lx-session-group">
        <h2 className="lx-group-label">On this computer</h2>
        <TerminalList list={computer} open={terminals.open} start={null} />
      </div>
    </>
  )
}
