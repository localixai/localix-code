/**
 * One device's page on a machine: what it may do here (its role, and a terminal's rule for a
 * device that may work), each a choice with a line of what it means; when it was let in and last
 * came, and its key; and Remove, asked first in the ui's one dialog. A device given nothing yet
 * has no role chosen, and choosing one lets it in. The device this page is drawn on cannot
 * remove itself, and is asked before it gives up managing the machine: nothing here would give
 * that back.
 */
import type { DeviceRole, DeviceRow } from '@localix-code/contracts'
import { useState } from 'react'

import { ChoiceField } from '../controls/choice-field.tsx'
import { Dialog } from '../controls/dialog.tsx'
import { Page } from '../home/panel-page.tsx'
import { FactRow, Group, Row } from '../controls/setting-rows.tsx'
import type { DeviceAct } from './device-roles.ts'
import { agoOf, isRole, ROLES, SHELLS } from './device-roles.ts'

/** What the page asks before it acts: removing the device, or this device lowering itself. */
type Asked = { readonly kind: 'remove' } | { readonly kind: 'lower'; readonly role: DeviceRole }

/** The profiles a terminal's rule is not offered for: nothing there opens one. */
const NO_SHELL: readonly (string | null)[] = [null, 'viewer', 'revoked']

/** The profiles of a device that is not in: there is nothing to remove it from. */
const NOT_IN: readonly (string | null)[] = [null, 'revoked']

/** What is said under the roles while none is chosen. */
const NONE_SAID: Readonly<Record<string, string>> = {
  revoked: 'Removed from this computer. Choose what it may do to let it in again.',
}

function noneSaid(role: string | null): string {
  if (role === null) return 'Not allowed on this computer yet. Choose what it may do.'
  return NONE_SAID[role] ?? `It has the profile ${role} of this computer’s own file.`
}

/** The device's facts, each a row; what the machine did not say is left out. */
function Facts(props: { readonly device: DeviceRow; readonly now: number }) {
  const { device, now } = props
  const facts: readonly (readonly [string, string | null])[] = [
    ['Allowed', agoOf(device.created, now)],
    ['Last seen', agoOf(device.lastSeen, now)],
    ['Key', device.fingerprint],
  ]
  return (
    <Group>
      {facts.map(([name, value]) =>
        value === null ? null : <FactRow key={name} name={name} value={value} />,
      )}
    </Group>
  )
}

/** Each question's words, given the device and the machine (S5, LS-TYPE-3). */
const ASKS: {
  readonly [K in Asked['kind']]: {
    readonly title: (device: string, machine: string) => string
    readonly detail: string
    readonly yes: string
  }
} = {
  remove: {
    title: (device, machine) => `Remove ${device} from ${machine}?`,
    detail:
      'Its connections to this computer close now. It stays in your account, and comes back here only when you give it a role again.',
    yes: 'Remove',
  },
  lower: {
    title: (_device, machine) => `Stop Managing ${machine} from This Device?`,
    detail:
      'This device will no longer change the computer’s devices, account or updates. Another device that manages it, or the computer itself, can give that back.',
    yes: 'Stop Managing',
  },
}

/** What a yes does, by the question. */
const ANSWERS: {
  readonly [K in Asked['kind']]: (asked: Extract<Asked, { kind: K }>, device: string) => DeviceAct
} = {
  remove: (_asked, device) => ({ type: 'remove', device }),
  lower: (asked, device) => ({ type: 'role', device, role: asked.role, self: true }),
}

const answerOf = (asked: Asked, device: string): DeviceAct =>
  (ANSWERS[asked.kind] as (asked: Asked, device: string) => DeviceAct)(asked, device)

function Ask(props: {
  readonly asked: Asked
  readonly device: DeviceRow
  readonly machine: string
  readonly yes: () => void
  readonly close: () => void
}) {
  const words = ASKS[props.asked.kind]
  return (
    <Dialog
      open
      tone="danger"
      icon="shield"
      title={words.title(props.device.name, props.machine)}
      detail={words.detail}
      yes={words.yes}
      onYes={props.yes}
      onClose={props.close}
    />
  )
}

export function DevicePage(props: {
  readonly device: DeviceRow
  readonly machine: string
  readonly now: number
  readonly act: (act: DeviceAct) => void
  readonly back: () => void
}) {
  const { device, machine, act } = props
  const [asked, ask] = useState<Asked | null>(null)
  const self = device.here
  const pick = (role: DeviceRole) => {
    if (role === device.profile) return
    if (self && device.manages) ask({ kind: 'lower', role })
    else act({ type: 'role', device: device.id, role, self: false })
  }
  const answer = () => {
    if (asked) act(answerOf(asked, device.id))
    ask(null)
  }
  return (
    <Page title={device.name} back={props.back}>
      <ChoiceField
        label={`On ${machine}`}
        choices={ROLES}
        value={isRole(device.profile) ? device.profile : null}
        none={noneSaid(device.profile)}
        pick={pick}
      />
      {NO_SHELL.includes(device.profile) ? null : (
        <ChoiceField
          label="Terminal"
          choices={SHELLS}
          value={device.shell}
          pick={(rule) => act({ type: 'shell', device: device.id, rule })}
        />
      )}
      <Facts device={device} now={props.now} />
      {self || NOT_IN.includes(device.profile) ? null : (
        <Group>
          <Row name="Remove from This Computer" danger open={() => ask({ kind: 'remove' })} />
        </Group>
      )}
      {asked ? (
        <Ask asked={asked} device={device} machine={machine} yes={answer} close={() => ask(null)} />
      ) : null}
    </Page>
  )
}
