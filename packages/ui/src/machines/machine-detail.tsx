/**
 * A machine of the account that this window is not on, as its own page (TERM-121): whether it is
 * online and how it is reached, Open in This Window while it is online, and, where this device
 * may manage the account's devices, Rename… and Remove from Account… through the machine in use
 * (`device.rename`, `device.remove`: its localixd writes the account's trust log). The machine in
 * use has the fuller page (`machines-page.tsx`, `InUse`).
 */
import { useState } from 'react'

import { Dialog } from '../controls/dialog.tsx'
import { FactRow, Group, Page, Row } from '../home/daemon-rows.tsx'
import { useHost } from '../host.tsx'
import type { MachineRow } from './machine-rows.ts'

type Asked = 'rename' | 'remove' | null

export function MachineDetail(props: {
  readonly row: MachineRow
  readonly back: () => void
  /** Opens it in this window; none while it is offline. */
  readonly open: (() => void) | null
  /** This device may change the account's devices. */
  readonly manages: boolean
}) {
  const { row, manages } = props
  const host = useHost()
  const [asked, ask] = useState<Asked>(null)
  return (
    <Page title={row.name} back={props.back}>
      <Group>
        <FactRow name="Status" value={row.word} />
        <FactRow name="Connection" value={row.said} />
        {props.open ? <Row name="Open in This Window" open={props.open} /> : null}
      </Group>
      {manages ? (
        <Group>
          <Row name="Rename…" open={() => ask('rename')} />
          <Row name="Remove from Account…" open={() => ask('remove')} />
        </Group>
      ) : null}
      <Dialog
        open={asked === 'rename'}
        tone="neutral"
        icon="edit"
        title="Rename Machine"
        detail="The name every device of your account shows for it."
        yes="Save"
        field={{ label: 'Name', value: row.name, maxLength: 64 }}
        onYes={(name) => {
          if (name) host.post({ type: 'device.rename', device: row.id, name })
          ask(null)
        }}
        onClose={() => ask(null)}
      />
      <RemoveMachine
        row={row}
        open={asked === 'remove'}
        close={() => ask(null)}
        removed={() => {
          ask(null)
          props.back()
        }}
      />
    </Page>
  )
}

/** Asks before a machine leaves the account, in the ui's one dialog; it is removed through the
 *  machine in use, whose localixd writes the account's trust log. */
export function RemoveMachine(props: {
  readonly row: MachineRow
  readonly open: boolean
  readonly close: () => void
  readonly removed: () => void
}) {
  const host = useHost()
  return (
    <Dialog
      open={props.open}
      tone="danger"
      icon="trash"
      title={`Remove ${props.row.name}?`}
      detail="It leaves your account on every device at once. Adding it again takes its install line."
      yes="Remove"
      onYes={() => {
        host.post({ type: 'device.remove', device: props.row.id })
        props.removed()
      }}
      onClose={props.close}
    />
  )
}
