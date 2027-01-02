/**
 * The phone drawer's lists: the project's sessions by day, narrowed by the foot's search; and the
 * active session's open tabs, web pages, devices and terminals, one opening as the sheet over the chat.
 */
import type { TerminalEntry } from '@localix-code/contracts'
import { useMemo, useSyncExternalStore } from 'react'

import { useDevicesPort } from '../device/devices-port.ts'
import type { PageStore } from '../page/store.ts'
import { SessionList } from '../home/session-list.tsx'
import { useSessionManage } from '../home/session-manage.tsx'
import { usePageTitles } from '../web/page-keeper.tsx'
import type { DraftChat } from '../home/session-draft.tsx'
import { chatsOfProject } from './chat-project.ts'
import type { DocsStore } from './docs-store.ts'
import type { WorkDocs } from './docs.ts'
import { closed, deviceOf, docKey, pageOf, terminalOf } from './docs.ts'
import { draftChat } from './draft-chat.ts'
import { useNewWork } from './new-work.ts'
import { afterBack } from './phone-back.ts'
import { RecentProjects } from './recent-projects.tsx'
import { sessionOf } from './route.ts'
import { usePageSelector } from './snapshot.ts'
import { TabList } from './tab-list.tsx'
import { useTabNames } from './tab-names.ts'

/** Filters daemon terminals to the active session's own terminals only, matching desktop tabs. */
export function scopeDrawerTerminals(
  list: readonly TerminalEntry[] | null,
  activeDocs: WorkDocs,
): readonly TerminalEntry[] | null {
  if (list === null) return null
  const activeIds = new Set(
    activeDocs.docs.map(terminalOf).filter((id): id is string => id !== null),
  )
  return list.filter((entry) => activeIds.has(entry.id))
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
  // The lists' own slices, as the side beside the panes reads them (`side.tsx`): a streamed word
  // changes none of them, so the drawer's lists stay as they are while a chat writes.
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
  const mine = useMemo(
    () => (folder === '' ? sessions : chatsOfProject(sessions, folder, projects)),
    [sessions, folder, projects],
  )
  return (
    <>
      {questions}
      {folder === '' && openProject ? (
        <RecentProjects
          store={store}
          open={(path) => {
            close()
            afterBack(() => openProject(path))
          }}
        />
      ) : null}
      <SessionList
        rows={mine}
        listing={listing}
        harnesses={harnesses}
        // No project open: the sessions of every project, each with its folder's name.
        folders={folder === '' ? [] : [folder]}
        open={(row) => {
          store.host.navigate({ kind: 'session', session: row.id })
          close()
        }}
        start={null}
        held
        query={props.query}
        manage={manage}
        draft={phoneDraft(
          draftChat(
            {
              route,
              sessions,
              folder,
              holds: newWork?.holds === true,
              docs: newWork?.docs,
              names,
            },
            () => {
              close()
              afterBack(() => props.newSession())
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

/** The active chat's open tabs: its web pages, its devices, then its terminals. */
export function DrawerTabList(props: {
  readonly store: PageStore
  readonly docs: DocsStore
  readonly terminals: { readonly open: (id: string) => void; readonly add: () => void }
  readonly openPage: (id: string) => void
  readonly openDevice: (id: string | null) => void
}) {
  const { session, list } = usePageSelector(props.store, (snap) => ({
    session: sessionOf(snap.route),
    list: snap.view.terminals.list,
  }))
  const activeDocs = useSyncExternalStore(props.docs.subscribe, () => props.docs.get(session))
  const titles = usePageTitles()
  const port = useDevicesPort()
  const pages = activeDocs.docs.map(pageOf).filter((page) => page !== null)
  const closePages = (ids: readonly string[]) =>
    props.docs.change(session, (now) =>
      ids.reduce((left, id) => closed(left, docKey({ kind: 'page', id, url: '' })), now),
    )
  return (
    <TabList
      pages={pages.map(({ id, url }) => ({ id, url, title: titles.get(id) ?? null }))}
      openPage={props.openPage}
      devices={activeDocs.docs.map(deviceOf).filter((id) => id !== null)}
      openDevice={port === null ? null : props.openDevice}
      closeDevice={(id) =>
        props.docs.change(session, (now) => closed(now, docKey({ kind: 'device', id })))
      }
      closePages={closePages}
      list={scopeDrawerTerminals(list, activeDocs)}
      open={props.terminals.open}
      start={props.terminals.add}
      close={(id) => props.store.host.post({ type: 'term.close', id })}
    />
  )
}
