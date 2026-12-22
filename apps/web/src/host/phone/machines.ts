/**
 * The phone app's machines, one list (TERM-120 stage 3): the servers this phone runs for itself,
 * and the machines of the person's Localix Account (reached through the relay). Each is listed
 * under one key that says its kind and its id (`phone:…`, `account:…`), so the machine's menu
 * switches among all of them as one, the address keeps which is open, and the window knows how to
 * reach it. Pure: the lists come in.
 */
import type { Listed } from '../machine-list.ts'

const MACHINE_KINDS = ['phone', 'account'] as const
export type MachineKind = (typeof MACHINE_KINDS)[number]

/** A machine as the window's machine menu lists it, its `id` the one key the menu and the address
 *  use (`<kind>:<own>`). */
export type ListedMachine = Listed & {
  readonly kind: MachineKind
  /** Its id within its kind: a server's, a device's. */
  readonly own: string
}

/** Where new chats start on a server of this phone: its system's home. */
const PHONE_HOME = '/root'

export const machineKey = (kind: MachineKind, own: string): string => `${kind}:${own}`

/** The kind and own id a key names; null for a key of no kind. */
export function keyOf(key: string): { readonly kind: MachineKind; readonly own: string } | null {
  const at = key.indexOf(':')
  const kind = MACHINE_KINDS.find((each) => each === key.slice(0, at))
  const own = key.slice(at + 1)
  return at > 0 && kind !== undefined && own !== '' ? { kind, own } : null
}

/** What the list is made of: each kind's own, a phone server with its state said, an account's
 *  computer as every host lists one (`machine-list.ts`, `relayEntry`). */
export interface MachineSources {
  readonly phone: readonly { readonly id: string; readonly name: string; readonly status: string }[]
  readonly account: readonly Listed[]
}

/** A machine under the key of its kind and its own id. */
const keyed = (kind: MachineKind, entry: Listed): ListedMachine => ({
  ...entry,
  id: machineKey(kind, entry.id),
  kind,
  own: entry.id,
})

/** The one list: this phone's servers first, then the account's machines. */
export function listMachines({ phone, account }: MachineSources): ListedMachine[] {
  return [
    ...phone.map(({ id, name, status }) =>
      keyed('phone', { id, name, detail: status, root: PHONE_HOME, way: 'phone' }),
    ),
    ...account.map((entry) => keyed('account', entry)),
  ]
}
