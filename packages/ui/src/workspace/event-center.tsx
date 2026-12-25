/**
 * The Event Center under the bell (docs/ui.md "Menus, suggestions and notices"): the window's one
 * menu with a section per kind of event (`events.ts`), each row a dot in its tone, what it is about
 * and what it says, its press bringing that in front. ⇧⌘E opens it as the bell does. The bell
 * says the list in one sign: the dot while something wants the person, a still ring while work
 * goes on, nothing at rest. An empty center is one quiet line. A press on a notice of the
 * system's leads as its row does (`eventFired`). Where the host's app takes its own updates, one
 * ready to restart into is a row of its own, whose press restarts the app (`update-events.ts`).
 */
import { useEffect, useMemo, useRef, useSyncExternalStore } from 'react'

import type { ListEntry } from '../controls/option-list.tsx'
import { Menu } from '../controls/menu.tsx'
import type { MenuAsk } from '../controls/menu.tsx'
import { Icon } from '../icons/icon.tsx'
import type { AppUpdateState, AppUpdates } from '../home/app-updates.ts'
import { useKeeper } from '../home/use-keeper.ts'
import type { PageStore } from '../page/store.ts'
import type { HostPlaces } from '../slots.tsx'
import { useSlots } from '../slots.tsx'
import { reviewJoins } from '../home/join-hold.ts'
import type { EventKind, EventLead, WindowEvent } from './event-kinds.ts'
import type { IconName } from '../lib/icon-names.ts'
import { bellSign, eventsOf, LOOKS } from './events.ts'
import type { Front } from './front.ts'
import { withKeys } from './keys.ts'
import { replySessionOf } from './notification-policy.ts'
import { usePageSelector } from './snapshot.ts'

/** A host that takes no updates of its own: nothing to read, nothing ever told. */
const NO_UPDATES: Pick<AppUpdates, 'subscribe' | 'snapshot'> = {
  subscribe: () => () => undefined,
  snapshot: () => null,
}

/** Where the app's own updates stand, read live; null where the host takes none. */
function useAppUpdate(): AppUpdateState | null {
  const updates = useSlots().app?.updates ?? NO_UPDATES
  return useSyncExternalStore(updates.subscribe, updates.snapshot)
}

/** Every event now, read again as the page's view, the keeper or the app's updates change. */
export function useWindowEvents(store: PageStore): readonly WindowEvent[] {
  const picked = usePageSelector(store, (snap) => ({
    sessions: snap.view.sessions,
    terminals: snap.view.terminals.list,
    account: snap.view.account,
    asks: snap.view.devices.asks,
    phase: snap.view.connection.phase,
    outdated: snap.view.connection.outdated ?? null,
  }))
  const { noDaemon } = useSlots()
  const kept = useKeeper()
  const update = useAppUpdate()
  const keeper = kept?.told ?? null
  return useMemo(
    () =>
      eventsOf({
        sessions: picked.sessions,
        terminals: picked.terminals,
        account: picked.account,
        asks: picked.asks,
        phase: noDaemon === undefined ? picked.phase : null,
        keeper,
        update,
        outdated: picked.outdated,
      }),
    [picked, noDaemon, keeper, update],
  )
}

type Ways = {
  readonly [T in EventLead['to']]: (lead: Extract<EventLead, { readonly to: T }>) => void
}

/** What brings each event's thing in front (its chat, its terminal, localixd's panel, Settings),
 *  or restarts the app into its update. */
export function useLeadTo(store: PageStore, front: Front, places: HostPlaces) {
  const updates = useSlots().app?.updates ?? null
  const ways: Ways = {
    chat: (lead) => {
      store.host.navigate({ kind: 'session', session: lead.id })
      front.showChat()
    },
    terminal: (lead) => front.open({ kind: 'terminal', id: lead.id }),
    daemon: () => places.page('daemon'),
    joins: reviewJoins,
    settings: () => places.page('settings'),
    restart: () => void updates?.updateApp(),
  }
  // Each way takes its own kind of lead; the registry is typed so, and called with that kind.
  return (lead: EventLead) => (ways[lead.to] as (lead: EventLead) => void)(lead)
}

/** The events on the screen and what leads to each, for a press outside the page (`eventFired`). */
let shown: { current: (key: string) => void } | null = null

/**
 * A press on one of the window's notices outside the page (the system's on macOS, Android, or a
 * browser): the event of that key is led to as its row in the Event Center leads, and a completed
 * reply notice (`chat:<id>:reply`) navigates straight to that chat.
 */
export function eventFired(key: string): void {
  shown?.current(key)
}

/** Keeps what `eventFired` leads by to the events now on the screen. */
export function useEventLeads(events: readonly WindowEvent[], lead: (lead: EventLead) => void) {
  const leadBy = (key: string) => {
    const event = events.find((each) => each.key === key)
    if (event) {
      lead(event.lead)
      return
    }
    const reply = replySessionOf(key)
    if (reply !== null) lead({ to: 'chat', id: reply })
  }
  const latest = useRef(leadBy)
  latest.current = leadBy
  useEffect(() => {
    shown = latest
    return () => {
      if (shown === latest) shown = null
    }
  }, [])
}

const NONE = 'none'

const KIND_ICON: { readonly [K in EventKind]: IconName } = {
  ask: 'warn',
  waiting: 'warn',
  said: 'terminal',
  failed: 'terminal',
  command: 'terminal',
  finished: 'terminal',
  update: 'download',
  unupdated: 'warn',
  working: 'tool',
}

/** One Event Center row as a menu entry: its section, its kind's icon in its tone, its title and detail. */
export const eventEntry = (event: WindowEvent): ListEntry => ({
  id: event.key,
  label: event.title,
  detail: event.detail,
  group: LOOKS[event.kind].section,
  lead: (
    <span className="lx-event-mark" data-tone={LOOKS[event.kind].tone} aria-hidden="true">
      <Icon name={KIND_ICON[event.kind]} size={14} />
    </span>
  ),
})

export function EventCenter(props: {
  readonly events: readonly WindowEvent[]
  readonly lead: (lead: EventLead) => void
  /** ⇧⌘E's ask to open it. */
  readonly openAsk: MenuAsk | null
}) {
  const { events } = props
  useEventLeads(events, props.lead)
  const sign = bellSign(events)
  const name = withKeys('Event Center', 'events')
  const entries: readonly ListEntry[] = events.length
    ? events.map(eventEntry)
    : [{ id: NONE, label: 'No new events', disabled: true }]
  return (
    <Menu
      label="Event Center"
      side="bottom"
      align="end"
      fixed
      className="lx-event-center"
      entries={entries}
      openAsk={props.openAsk}
      pick={({ id }) => {
        const event = events.find((each) => each.key === id)
        if (event) props.lead(event.lead)
      }}
      trigger={(trigger) => (
        <button
          type="button"
          className="lx-window-action"
          data-alert={sign === 'dot' || undefined}
          data-working={sign === 'ring' || undefined}
          {...trigger}
          title={name}
          aria-label={sign === 'dot' ? `${name}, something waits for you` : name}
        >
          <Icon name="bell" size={16} />
        </button>
      )}
    />
  )
}
