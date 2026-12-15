/** The rig a test page is handed (`web-rig`'s ready line), and the page's store scope in it. */
import type { Scope } from '../../src/browser/store.ts'

/** Where a test's relay is and whose page this is. */
export interface Rig {
  readonly relay: string
  readonly account: string
  readonly token: string
  readonly machine: string
  /** The machine's own port for a page's stream (`ws://127.0.0.1:<port>/v1/local`). */
  readonly local: string
}

export const rigScope = (rig: Rig): Scope => [
  'http://issuer.test',
  rig.account,
  rig.relay,
  'localix-web',
]
