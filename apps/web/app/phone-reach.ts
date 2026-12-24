/**
 * How the phone app reaches a computer of its account: through the relay, as every host reaches one
 * (`computerReach`: by the account with no code, by the log once this app joined it), its row as the
 * account opened onto it. Each attempt is a new transport; nothing here keeps a token.
 */
import type { ComputerList } from '../src/host/computer-list.ts'
import { computerReach } from '../src/host/computer-reach.ts'
import type { PageAccount } from '../src/host/page-account.ts'
import type { Transport } from '../src/host/platform/port.ts'

/** What the phone reaches its computers by. */
export interface Reaches {
  readonly account: PageAccount
  /** The account's computers, read again as the app comes back to the front
   *  (`phone/computers.ts`). */
  readonly computers: ComputerList
}

/** A new connection to the computer `id` at each call. A computer away is said by its entry, and
 *  reached once the list finds it on its link (its watch while the app is in front, or a read as it
 *  comes back); a connection's end has the list read again, as the browser's does. */
export const reachOf =
  (id: string, { account, computers }: Reaches): (() => Promise<Transport>) =>
  async () =>
    computerReach({
      opened: await account.gate.ready,
      row: computers.online,
      joined: account.gate.joined,
      local: null,
      ended: () => void computers.refresh(),
    })(id)()
