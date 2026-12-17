/**
 * The phone app's machines, one list (TERM-120 stage 3): the servers this phone runs for itself,
 * and the machines of the person's Localix Account (reached through the relay). Each is listed
 * under one key that says its kind and its id (`phone:…`, `account:…`), so the machine's menu
 * switches among all of them as one, the address keeps which is open, and the window knows how to
 * reach it. Pure: the lists come in.
 */
import type { Computer, ComputerPlatform, ComputerState } from '@localix-code/contracts'

import { relayEntry } from '../machine-list.ts'

const MACHINE_KINDS = ['phone', 'account'] as const
export type MachineKind = (typeof MACHINE_KINDS)[number]

/** A machine as the window's machine menu lists it. */
export interface ListedMachine {
  /** `<kind>:<id>`: the one key the menu and the address use. */
  readonly id: string
  readonly kind: MachineKind
  /** Its id within its kind: a server's, a device's. */
  readonly own: string
  readonly name: string
  readonly detail: string
  /** Where its projects start; empty where the machine says (an account's machine). */
  readonly root: string
  /** An account's computer's state (TERM-150); none for a server of this phone. */
  readonly state?: ComputerState
  readonly platform?: ComputerPlatform
  readonly version?: string
  readonly seen?: number
  readonly admission?: 'account' | 'log'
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

/** What the list is made of: each kind's own, a phone server with its state said. */
export interface MachineSources {
  readonly phone: readonly { readonly id: string; readonly name: string; readonly status: string }[]
  readonly account: readonly Computer[]
}

/** The one list: this phone's servers first, then the account's machines. */
export function listMachines({ phone, account }: MachineSources): ListedMachine[] {
  const row = (
    kind: MachineKind,
    own: string,
    rest: Omit<ListedMachine, 'id' | 'kind' | 'own'>,
  ) => ({
    id: machineKey(kind, own),
    kind,
    own,
    ...rest,
  })
  return [
    ...phone.map((each) =>
      row('phone', each.id, { name: each.name, detail: each.status, root: PHONE_HOME }),
    ),
    // The one entry of an account's computer (`machine-list.ts`): its name, where it is, its
    // folder and its state; the phone's rows say neither its version nor when it was seen.
    ...account.map((each) => {
      const entry = relayEntry(each, { joining: null, tooOld: false })
      const { name, detail, root } = entry
      return row('account', each.device, {
        name,
        detail,
        root,
        ...(entry.state ? { state: entry.state } : {}),
        ...(entry.platform !== undefined ? { platform: entry.platform } : {}),
        ...(entry.version !== undefined ? { version: entry.version } : {}),
        ...(entry.seen !== undefined ? { seen: entry.seen } : {}),
        ...(entry.admission !== undefined ? { admission: entry.admission } : {}),
      })
    }),
  ]
}
