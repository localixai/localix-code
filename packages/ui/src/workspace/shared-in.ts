/**
 * What another app shared into this one (a phone's Share): it goes into a new chat's field, words
 * as text and files as they are attached there, and is never sent: the person reads it, adds what
 * they want done with it and sends it. A file is attached through the computer, so it waits for
 * the link; one that did not go is said, with why.
 */
import type { PageStore } from '../page/store.ts'
import { showToast } from '../toast/store.ts'
import { menuFired } from './use-workspace-keys.ts'
import type { Later } from './when-linked.ts'
import { linked, until } from './when-linked.ts'
import { goTo, routeNow } from './window-router.ts'

export interface SharedIn {
  /** What the other app calls it (a page's title), where it says. */
  readonly subject: string | null
  readonly text: string | null
  /** The files, each whole, in base64. */
  readonly files: readonly { readonly name: string; readonly data: string }[]
  /** The files the shell could not take, each with why, in words a person reads. */
  readonly missed: readonly { readonly name: string; readonly why: string }[]
}

/** The words shared: a page's title over its address, once where the text has it already. */
export function sharedWords({ subject, text }: Pick<SharedIn, 'subject' | 'text'>): string {
  const [title, words] = [subject?.trim() ?? '', text?.trim() ?? '']
  return words.includes(title) ? words : `${title}\n${words}`.trim()
}

/** The new chat in front, Settings and any other page over it away, as New Session does. */
export function showNewSession(store: PageStore): void {
  if (routeNow().settings !== null) goTo({ ...routeNow(), settings: null }, 'place')
  store.host.navigate({ kind: 'home' })
  menuFired('new-work-session')
}

type Missed = SharedIn['missed'][number]

const NO_ANSWER = 'the computer did not answer'

/** One notice for all that did not go: the next would take the first's place. */
function sayMissed(missed: readonly Missed[]): void {
  const [first, ...more] = missed
  if (first === undefined) return
  const what = more.length === 0 ? `${first.name} wasn't` : `${missed.length} files weren't`
  const why = new Set(missed.map((each) => each.why))
  showToast(`${what} attached`, 'calm', { detail: `Because ${[...why].join(', ')}.` })
}

/** Puts `shared` into a new chat's field. */
export function takeShared(store: PageStore, shared: SharedIn, later?: Later): void {
  showNewSession(store)
  const text = sharedWords(shared)
  if (text !== '') store.host.signal({ type: 'insert', parts: [{ kind: 'text', text }] })
  sayMissed(shared.missed)
  if (shared.files.length === 0) return
  const attach = () => {
    if (!linked(store.snapshot().view)) return false
    for (const { name, data } of shared.files) store.host.post({ type: 'attach.file', name, data })
    return true
  }
  const late = () => sayMissed(shared.files.map(({ name }) => ({ name, why: NO_ANSWER })))
  until(store, attach, late, later)
}
