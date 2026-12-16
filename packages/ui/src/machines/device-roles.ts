/**
 * The words for what a device may do on a machine: the three roles a person gives (localixd's
 * profiles `viewer`, `work` and `owner`), each with the sentence that says what it means, and a
 * terminal's three rules. One table, so the dialog that lets a device in and the machine's
 * devices page say the same. And a device as that page shows it (`AccessDevice`), with what a
 * person does to one (`DeviceAct`).
 */
import type { DeviceRole } from '@localix-code/contracts'
import { DEVICE_ROLES } from '@localix-code/contracts'

import type { Choice } from '../controls/choice-field.tsx'
import { ago } from '../home/app-updates.ts'

/** The roles as a choice. Work is what a new device is offered: enough to work from another
 *  device, and nothing that runs the machine. */
export const ROLES: readonly Choice<DeviceRole>[] = [
  { value: 'viewer', label: 'View', said: 'See chats, files and usage. Change nothing.' },
  {
    value: 'work',
    label: 'Work',
    said: 'Chat with agents, change files and git. A terminal asks you first.',
  },
  {
    value: 'owner',
    label: 'Manage',
    said: 'Everything in Work, and this machine’s devices, account and updates.',
  },
]

/** Whether `profile` is one of the three roles a person gives here. */
export const isRole = (profile: string | null): profile is DeviceRole =>
  (DEVICE_ROLES as readonly string[]).includes(profile ?? '')

/** What a terminal does for a device: asks the machine's owner, opens, or never opens. */
export type ShellRule = 'ask' | 'allow' | 'deny'

export const SHELLS: readonly Choice<ShellRule>[] = [
  { value: 'ask', label: 'Ask', said: 'Each terminal asks you on this machine first.' },
  {
    value: 'allow',
    label: 'Always',
    said: 'Opens a terminal without asking. It runs any command here, as you.',
  },
  { value: 'deny', label: 'Never', said: 'Cannot open a terminal on this machine.' },
]

/** A profile that is no role, in a row's words: let in by nobody yet, removed, or a profile of
 *  the person's own file, said as the file names it. */
const OTHER: Readonly<Record<string, string>> = { revoked: 'Removed' }

/** A device's role as its row says it. */
export function roleSaid(profile: string | null): string {
  if (profile === null) return 'Not allowed yet'
  return ROLES.find((role) => role.value === profile)?.label ?? OTHER[profile] ?? profile
}

/** One device as the machine's page shows it. */
export interface AccessDevice {
  readonly id: string
  readonly name: string
  /** The machine's own device: the person at it, who may do everything and is never changed. */
  readonly local: boolean
  /** The device this page is drawn on. */
  readonly here: boolean
  /** Its profile on this machine: a role, `revoked`, a profile of the person's own file, or null
   *  for a device of the account this machine gave nothing yet. */
  readonly role: string | null
  readonly shell: ShellRule
  /** When it was let in and last came (ISO), where the machine said. */
  readonly added: string | null
  readonly seen: string | null
  /** Its key's fingerprint; null for the machine's own. */
  readonly fingerprint: string | null
}

/** What the person did to a device, for the caller to send. */
export type DeviceAct =
  | { readonly type: 'role'; readonly device: string; readonly role: DeviceRole }
  | { readonly type: 'shell'; readonly device: string; readonly rule: ShellRule }
  | { readonly type: 'remove'; readonly device: string }

/** How long ago `iso` was ("2 h ago"); null where the machine did not say. */
export function agoOf(iso: string | null, now: number): string | null {
  const at = iso === null ? Number.NaN : Date.parse(iso)
  return Number.isNaN(at) ? null : ago(at, now)
}
