/**
 * Remote access turned on and off by the host itself (`MachineWindowDeps.remote`) rather than by
 * the machine's own connection, which its localixd refuses for a client that is no program of the
 * machine. The switch shows as asked at once, as it does everywhere (`packages/core`,
 * `remote-access.ts`); localixd then tells every client how it went, and a refusal puts it back
 * with why.
 */
import type { Intent, RemoteAccessView } from '@localix-code/contracts'
import type { PageStore } from '@localix-code/ui'

type Store = Pick<PageStore, 'snapshot' | 'receive'>

export function remoteBy(
  turn: (on: boolean) => Promise<void>,
  store: Store,
  act: (intent: Intent) => void,
): (intent: Intent) => void {
  const show = (remote: RemoteAccessView | null, problem: string | null): void => {
    const { account } = store.snapshot().view
    store.receive({
      type: 'ops',
      ops: [{ op: 'account', account: { ...account, remote, problem } }],
    })
  }
  const set = ({ on }: Extract<Intent, { type: 'remote.set' }>): void => {
    const before = store.snapshot().view.account.remote
    show({ on, link: on ? 'connecting' : 'offline' }, null)
    turn(on).catch((error: unknown) => {
      const why = error instanceof Error ? error.message : String(error)
      show(before, `Remote access could not be changed: ${why}`)
    })
  }
  const own: { readonly [T in Intent['type']]?: (intent: Extract<Intent, { type: T }>) => void } = {
    'remote.set': set,
  }
  return (intent) => {
    const taken = own[intent.type] as ((intent: Intent) => void) | undefined
    if (taken === undefined) act(intent)
    else taken(intent)
  }
}
