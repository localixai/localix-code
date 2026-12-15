/**
 * Another computer joining the account, as localixd and the relay would tell a window at each
 * point (TERM-123): the account's devices and requests, and the machines online. The catalogue's
 * Add Another Computer story is told these (`apps/catalog/src/join-story.tsx`).
 */
import type { LocalixAccountView } from '@localix-code/contracts'
import { NO_ACCOUNT } from '@localix-code/contracts'
import type { MachineEntry } from '@localix-code/ui'

export const JOIN_HERE = { id: 'a'.repeat(32), name: 'This Mac', platform: 'macos', here: true }
const OLD = { id: 'b'.repeat(32), name: 'Build Box', platform: 'linux', here: false }
const NEW = { id: 'c'.repeat(32), name: 'Rustam’s MacBook Pro', platform: 'macos', here: false }

/** What the window has heard of the new computer, in order. */
export const HEARD = ['nothing', 'waits', 'asks', 'joined', 'online'] as const
export type Heard = (typeof HEARD)[number]

/** The account and the machines as localixd and the relay would have them at each point. */
export const JOIN_ACCOUNTS: { readonly [H in Heard]: LocalixAccountView } = {
  nothing: { ...NO_ACCOUNT, state: 'signedIn', standing: 'member', devices: [JOIN_HERE, OLD] },
  waits: {
    ...NO_ACCOUNT,
    state: 'signedIn',
    standing: 'member',
    devices: [JOIN_HERE, OLD],
    requests: [{ rid: 'r1', name: NEW.name, platform: 'macos', ready: false }],
  },
  asks: {
    ...NO_ACCOUNT,
    state: 'signedIn',
    standing: 'member',
    devices: [JOIN_HERE, OLD],
    requests: [{ rid: 'r1', name: NEW.name, platform: 'macos', ready: true }],
  },
  joined: { ...NO_ACCOUNT, state: 'signedIn', standing: 'member', devices: [JOIN_HERE, OLD, NEW] },
  online: { ...NO_ACCOUNT, state: 'signedIn', standing: 'member', devices: [JOIN_HERE, OLD, NEW] },
}

const entry = (device: typeof OLD, version: string): MachineEntry => ({
  id: device.id,
  name: device.name,
  detail: device.name,
  way: 'relay',
  version,
})

export const JOIN_LISTS: { readonly [H in Heard]: readonly MachineEntry[] } = {
  nothing: [entry(OLD, '0.9.0')],
  waits: [entry(OLD, '0.9.0')],
  asks: [entry(OLD, '0.9.0')],
  joined: [entry(OLD, '0.9.0')],
  online: [entry(OLD, '0.9.0'), entry(NEW, '0.9.0')],
}
