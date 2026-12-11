/**
 * What each of the workspace's keys does in the web's workspace, as the desktop's do in its
 * window: a new chat (⌥⌘N), the chat in front with the keys in its field (⇧⌘K), the project's
 * terminal (⌃`) or a new one (⌥⌘T), the palette (⌘P, ⌃⌘P on Projects), the sessions' search
 * (⇧⌘A), and the open documents by their place (⌘1…8, ⌘9 the last), next and previous (⇧⌘],
 * ⇧⌘[), closing the one in front (⌘W) and opening the last closed again (⇧⌘T).
 */
import type { RefObject } from 'react'
import { useRef, useState } from 'react'

import type { PageStore } from '../page/store.ts'
import type { Scope } from '../palette/palette.tsx'
import { docKey } from './docs.ts'
import type { useWorkDocs } from './docs-store.ts'
import type { Front, Terminals } from './front.ts'
import type { SideView } from './side.tsx'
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
  /** Whether the host opens other projects; ⌃⌘P is the palette's Projects only then. */
  readonly switches: boolean
}

/** After the side has drawn the view asked, the keys go to `field`. */
const focusSoon = (field: () => HTMLElement | null | undefined) =>
  requestAnimationFrame(() => field()?.focus({ preventScroll: true }))

function keyActs(of: ActsOf): KeyActs {
  const { store, work, front, root } = of
  const keys = work.docs.docs.map(docKey)
  const show = (key: string | null | undefined) => (key ? front.show(key) : undefined)
  const shownKey = front.chatFront ? null : work.docs.front
  return {
    'new-work-session': () => store.host.navigate({ kind: 'home' }),
    chat: () => {
      front.showChat()
      focusSoon(() => root.current?.querySelector<HTMLElement>('.lx-composer-input'))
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
    'close-tab': () => (shownKey === null ? undefined : work.close(shownKey)),
    'reopen-tab': work.reopen,
  }
}

/**
 * The palette's state, the elements the keys reach (the side's search button, the sessions'
 * field), and the keys themselves, for the workspace.
 */
export function useFind(of: Omit<ActsOf, 'sessionSearch' | 'find'>) {
  const [scope, set] = useState<Scope | null>(null)
  const finder = useRef<HTMLButtonElement>(null)
  const sessionSearch = useRef<HTMLInputElement>(null)
  useWorkspaceKeys(
    keyActs({ ...of, sessionSearch, find: (asked) => set(scope === asked ? null : asked) }),
  )
  // The chats are the side's: the chat's History shows them there, the keys in their search.
  const chats = () => {
    of.showSide('sessions')
    focusSoon(() => sessionSearch.current)
  }
  return { open: scope !== null, scope: scope ?? 'All', set, finder, sessionSearch, chats }
}
