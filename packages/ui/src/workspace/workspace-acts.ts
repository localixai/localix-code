/**
 * What each of the workspace's keys does in the web's workspace: a new chat (⌥⌘N), the chat in
 * front with the keys in its field or on its question (⇧⌘K), the next session that asks (⌃⌘A), the project's terminal (⌃`) or a new one (⌥⌘T), the
 * project's board (⇧⌘B), the palette (⌘P, ⌃⌘P on Projects), the sessions' search (⇧⌘A), and the
 * open documents by their place (⌘1…8, ⌘9 the last), next and previous (⇧⌘], ⇧⌘[), closing the one
 * in front (⌘W) and opening the last closed again (⇧⌘T); the side shown or hidden (⌃⌘S), the Event
 * Center (⇧⌘E), Settings (⌘,), and where the host has them, a folder opened (⌘O) and the project
 * closed (⌃⌘W); the Pane menu's keys and Split View (`pane-acts.ts`). The chords are the person's
 * (`shortcuts.ts`).
 */
import { openSettings } from './side-stack.tsx'
import type { RefObject } from 'react'
import { useRef, useState } from 'react'

import type { MenuAsk } from '../controls/menu.tsx'
import type { SessionRow } from '@localix-code/contracts'

import { ASKED } from '../dock/ask-focus.ts'
import type { PageStore, Snapshot } from '../page/store.ts'
import type { Scope } from '../palette/palette.tsx'
import type { Finder } from '../lib/finders.ts'
import { finderInUse } from '../lib/finders.ts'
import { onMac } from './key-table.ts'
import type { KeyAble } from './menu-off.ts'
import { useMenuOff } from './menu-off.ts'
import { paneActs, rowKeys } from './pane-acts.ts'
import type { useWorkDocs } from './docs-store.ts'
import type { Front, Terminals } from './front.ts'
import { sessionOf } from './route.ts'
import type { SideView } from './side-views.ts'
import type { KeyActs } from './use-workspace-keys.ts'
import { stepped, useWorkspaceKeys } from './use-workspace-keys.ts'

interface ActsOf {
  readonly store: PageStore
  readonly work: ReturnType<typeof useWorkDocs>
  readonly front: Front
  readonly terminal: Terminals
  readonly showSide: (view: SideView) => void
  /** The workspace's own element: the chat's field is looked for inside it. */
  readonly root: RefObject<HTMLElement | null>
  readonly sessionSearch: RefObject<HTMLInputElement | null>
  readonly find: (scope: Scope) => void
  /** Opens the Event Center under the bell. */
  readonly events: () => void
  /** Opens Tab History under the bar's ⋯. */
  readonly history: () => void
  /** Whether the host opens other projects; ⌃⌘P is the palette's Projects only then. */
  readonly switches: boolean
  /** Shows or hides the side. */
  readonly toggle: () => void
  /** The host's own acts; a key whose act the host does not give is not taken. */
  readonly host: HostActs
}

/** What only the host does: opening another folder, closing the project, another window. */
interface HostActs {
  readonly openFolder?: (() => void) | undefined
  readonly closeProject?: (() => void) | undefined
  readonly newWindow?: ((carry: null) => void) | undefined
}

/**
 * Find, Find Next and Find Previous go to what finds where the keys are (`lib/finders.ts`), on a
 * Mac; elsewhere a terminal keeps Ctrl-F for its program and finds by its own keys.
 */
const findIn = (how: (finder: Finder) => void) => () => {
  const finder = onMac() ? finderInUse() : null
  if (finder === null) return false
  return how(finder)
}
const findActs: KeyActs = {
  'find-text': findIn((finder) => finder.open()),
  'find-next': findIn((finder) => finder.step(false)),
  'find-previous': findIn((finder) => finder.step(true)),
}
const finds = () => onMac() && finderInUse() !== null
const findAble: KeyAble = { 'find-text': finds, 'find-next': finds, 'find-previous': finds }

/** After the side has drawn the view asked, the keys go to `field`. */
const focusSoon = (field: () => HTMLElement | null | undefined) =>
  requestAnimationFrame(() => field()?.focus({ preventScroll: true }))

/** The keys go to the question that stands in the message's place, else to its field. */
const toMessage = ({ current }: ActsOf['root']): void => {
  const find = (what: string) => current?.querySelector<HTMLElement>(what)
  focusSoon(() => find(ASKED) ?? find('.lx-composer-input'))
}

/** The session that waits for the person after the one shown, going round; null, none waits. */
export function nextAsking({ view, route }: Pick<Snapshot, 'view' | 'route'>): SessionRow | null {
  const waits = view.sessions.filter(({ turn }) => turn === 'waiting')
  const at = waits.findIndex(({ id }) => id === sessionOf(route))
  return waits[(at + 1) % waits.length] ?? null
}

function keyActs(of: ActsOf, panes: KeyActs): KeyActs {
  const { store, work, front, root } = of
  // The row's tabs: a split is one, by its pane in use.
  const keys = rowKeys(work.docs)
  const show = (key: string | null | undefined) => (key ? front.show(key) : undefined)
  const shownKey = front.chatFront ? null : work.docs.front
  return {
    'new-work-session': () => {
      store.host.navigate({ kind: 'home' })
      front.showChat()
      focusSoon(() => root.current?.querySelector<HTMLElement>('.lx-composer-input'))
    },
    chat: () => {
      front.showChat()
      toMessage(root)
    },
    'next-question': () => {
      const next = nextAsking(store.snapshot())
      if (next === null) return
      if (next.id !== sessionOf(store.snapshot().route)) {
        store.host.navigate({ kind: 'session', session: next.id })
      }
      front.showChat()
      toMessage(root)
    },
    'new-terminal': of.terminal.add,
    'show-terminal': of.terminal.show,
    search: () => of.find('All'),
    ...(of.switches ? { 'switch-project': () => of.find('Projects') } : {}),
    'find-tab': () => {
      of.showSide('sessions')
      focusSoon(() => of.sessionSearch.current)
    },
    'tab-place': ({ place }) => show(keys[place]),
    'tab-last': () => show(keys.at(-1)),
    'tab-next': () => show(stepped(keys, shownKey, 1)),
    'tab-previous': () => show(stepped(keys, shownKey, -1)),
    'close-tab': () => (shownKey === null ? front.closeChat() : work.close(shownKey)),
    'reopen-tab': work.reopen,
    sidebar: of.toggle,
    events: of.events,
    history: of.history,
    settings: () => openSettings('settings'),
    machines: () => openSettings('machines'),
    board: () => front.open({ kind: 'board' }),
    ...(of.host.openFolder ? { 'open-folder': of.host.openFolder } : {}),
    ...(of.host.closeProject ? { 'close-project': of.host.closeProject } : {}),
    ...(of.host.newWindow ? { 'new-window': () => of.host.newWindow?.(null) } : {}),
    ...panes,
    ...findActs,
  }
}

/**
 * The palette's state, the elements the keys reach (the side's search button, the sessions'
 * field), and the keys themselves, for the workspace.
 */
export function useFind(of: Omit<ActsOf, 'sessionSearch' | 'find' | 'events' | 'history'>) {
  const [scope, set] = useState<Scope | null>(null)
  const [eventsAsk, askEvents] = useState<MenuAsk | null>(null)
  const [historyAsk, askHistory] = useState<MenuAsk | null>(null)
  const history = () => askHistory({ asked: () => askHistory(null) })
  const finder = useRef<HTMLButtonElement>(null)
  const sessionSearch = useRef<HTMLInputElement>(null)
  const panes = paneActs({ work: of.work, front: of.front, terminal: of.terminal, root: of.root })
  const acts = keyActs(
    {
      ...of,
      sessionSearch,
      find: (asked) => set(scope === asked ? null : asked),
      events: () => askEvents({ asked: () => askEvents(null) }),
      history,
    },
    panes.acts,
  )
  useWorkspaceKeys(acts)
  useMenuOff(acts, { ...panes.able, ...findAble })
  // The chats are the side's: the chat's History shows them there, the keys in their search.
  const chats = () => {
    of.showSide('sessions')
    focusSoon(() => sessionSearch.current)
  }
  return {
    open: scope !== null,
    scope: scope ?? 'All',
    set,
    finder,
    sessionSearch,
    chats,
    eventsAsk,
    history,
    historyAsk,
  }
}
