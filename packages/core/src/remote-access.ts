/**
 * This computer's remote access (TERM-150), as localixd says it on the account's snapshot
 * (`remote`, `link` of `_ai.localix/auth/status` and `auth/changed`) and as the person turns it on
 * and off (`_ai.localix/remote/set`, which only a client on the computer itself may send). The
 * switch shows as asked at once, so the press is seen; localixd's next snapshot says how it went,
 * and a refusal is said and the snapshot read again (`accountOut`).
 */
import type { LocalixAccountView, RemoteAccessView, RemoteLink } from '@localix-code/contracts'
import { REMOTE_LINKS } from '@localix-code/contracts'

import type { Tx } from './tx.ts'
import { call, emit } from './tx.ts'
import type { Obj } from './wire.ts'
import { str } from './wire.ts'

/** localixd's words for the link that a screen words otherwise. */
const RENAMED: Readonly<Record<string, RemoteLink>> = { accountUnsupported: 'unsupported' }

const linkOf = (word: string | null): RemoteLink => {
  const named = word === null ? undefined : (RENAMED[word] ?? word)
  return REMOTE_LINKS.find((link) => link === named) ?? 'offline'
}

/** Remote access as a snapshot says it; null where it says nothing of it. A word it does not
 *  know is off, as localixd's contract asks. */
export function remoteOf(body: Obj | null): RemoteAccessView | null {
  const remote = str(body, 'remote')
  if (remote === null) return null
  return { on: remote === 'on', link: linkOf(str(body, 'link')) }
}

/** How the switch shows between the press and localixd's word. */
const ASKED: { readonly [On in 'true' | 'false']: RemoteAccessView } = {
  true: { on: true, link: 'connecting' },
  false: { on: false, link: 'offline' },
}

/** The person turned remote access on or off. */
export function onRemoteSet(tx: Tx, on: boolean): void {
  const account: LocalixAccountView = { ...tx.state.view.account, remote: ASKED[`${on}`] }
  emit(tx, { op: 'account', account })
  call(
    tx,
    '_ai.localix/remote/set',
    { on },
    { kind: 'accountOut', what: 'Remote access could not be changed' },
  )
}
