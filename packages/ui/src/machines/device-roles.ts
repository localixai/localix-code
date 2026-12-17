/**
 * The words for what a device may do on a machine: the three roles a person gives (localixd's
 * profiles `viewer`, `work` and `owner`), each with the sentence that says what it means, and a
 * terminal's three rules. One table, so the dialog that lets a device in and the machine's
 * devices page say the same. And what a person does to a device there (`DeviceAct`).
 */
import type { DeviceRole, DeviceRow, ShellRule } from '@localix-code/contracts'
import { DEVICE_ROLES } from '@localix-code/contracts'

import type { Choice } from '../controls/choice-field.tsx'
import { ago } from '../home/app-updates.ts'

/** The roles as a choice. A device let in gets Manage, everything the machine itself may do,
 *  a terminal included; View and Work are how a person limits one, when letting it in (Limit
 *  this device…) or later on its page in Devices. */
export const ROLES: readonly Choice<DeviceRole>[] = [
  { value: 'viewer', label: 'View', said: 'Read chats, files and usage without making changes.' },
  {
    value: 'work',
    label: 'Work',
    said: 'Chat with agents, approve their actions, edit files and make Git changes.',
  },
  {
    value: 'owner',
    label: 'Manage',
    said: 'Everything in Work, plus a terminal, devices, agent sign-ins, this computer’s account and updates.',
  },
]

/** Whether `profile` is one of the three roles a person gives here. */
export const isRole = (profile: string | null): profile is DeviceRole =>
  (DEVICE_ROLES as readonly string[]).includes(profile ?? '')

/** A terminal's rules as a choice. A terminal runs any command as the person, whatever the
 *  device's role: a device let in opens one without asking (Always) unless limited to Ask, a yes
 *  from a device that manages the machine each time, or Never. */
export const SHELLS: readonly Choice<ShellRule>[] = [
  {
    value: 'ask',
    label: 'Ask',
    said: 'Each terminal needs a yes from a device that manages this computer.',
  },
  {
    value: 'allow',
    label: 'Always',
    said: 'Opens a terminal without asking. It runs any command here, as you.',
  },
  { value: 'deny', label: 'Never', said: 'Cannot open a terminal on this computer.' },
]

/** A profile that is no role, in a row's words: let in by nobody yet, removed, or a profile of
 *  the person's own file, said as the file names it. */
const OTHER: Readonly<Record<string, string>> = { revoked: 'Removed' }

/** A device's role as its row says it. */
export function roleSaid(profile: string | null): string {
  if (profile === null) return 'Not allowed yet'
  return ROLES.find((role) => role.value === profile)?.label ?? OTHER[profile] ?? profile
}

/** The machine's own device: the person at it, who may do everything and is never changed. */
const OWN_DEVICE = 'local'
export const isOwn = (device: DeviceRow): boolean => device.id === OWN_DEVICE

/** What the person did to a device, for the caller to send. */
export type DeviceAct =
  | {
      readonly type: 'role'
      readonly device: string
      readonly role: DeviceRole
      /** The device changed is the one the page is drawn on, and the person was asked. */
      readonly self: boolean
    }
  | { readonly type: 'shell'; readonly device: string; readonly rule: ShellRule }
  | { readonly type: 'remove'; readonly device: string }

/** How long ago `iso` was ("2 h ago"); null where the machine did not say. */
export function agoOf(iso: string | null, now: number): string | null {
  const at = iso === null ? Number.NaN : Date.parse(iso)
  return Number.isNaN(at) ? null : ago(at, now)
}
