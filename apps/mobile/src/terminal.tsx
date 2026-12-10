/**
 * A terminal of the server shown in place of the chat, over everything but the system's own bars:
 * the ui's terminal view (`TerminalView`), with its entry in the list (where it runs, what runs). The
 * system's Back returns to the chat as the view's own Back does; the program goes on.
 */
import type { PageStore } from '@localix-code/ui'
import { TerminalView } from '@localix-code/ui'
import { useSyncExternalStore } from 'react'

import { useLayer } from './kit/shared/ui/layer-store.ts'

export function PhoneTerminal({ store }: { readonly store: PageStore }) {
  const { view } = useSyncExternalStore(store.subscribe, store.snapshot)
  const { shown, list } = view.terminals
  useLayer({ open: shown !== null, close: () => store.host.post({ type: 'term.hide' }) })
  if (shown === null) return null
  const id = 'id' in shown.state ? shown.state.id : null
  const entry = list?.find((each) => each.id === id) ?? null
  return <TerminalView shown={shown} entry={entry} post={store.host.post} />
}
