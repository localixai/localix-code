/**
 * A computer of the account that this window is not on, as its own page (TERM-121, TERM-150): its
 * state, and where it cannot be reached the one thing to do there (the words every waiting place
 * says, `home/machine-words.ts`); Open in This Window while it can be; Remove from Account for one
 * that is not connected (the host's `remove`: a connected one is turned off or signed out there
 * first); and under a closed Advanced its version. A host that lists the machines its own engine
 * knows (no `remove`) keeps Rename… and Remove from Account… through the machine in use, where this
 * device may manage the account's devices (`device.rename`, `device.remove`: its log). The machine
 * in use has the fuller page (`machines-page.tsx`, `InUse`).
 */
import type { ReactNode } from 'react'
import { useState } from 'react'

import { Dialog } from '../controls/dialog.tsx'
import { Fold } from '../controls/fold.tsx'
import { Page } from '../home/panel-page.tsx'
import { FactRow, Group, Row } from '../controls/setting-rows.tsx'
import { ago } from '../home/app-updates.ts'
import { WAIT_WORDS } from '../home/machine-words.ts'
import { useHost } from '../host.tsx'
import { usePhone } from '../lib/screen.ts'
import type { MachinesSlot } from './machine-list.ts'
import type { MachineRow } from './machine-rows.ts'
import { REACHED } from './machine-rows.ts'

type Asked = 'rename' | 'remove' | null

/** How a connected computer leaves the account: from itself. */
const CONNECTED = 'To remove it, turn off its remote access or sign out of Localix Code there.'

/** The one thing to do about a computer that cannot answer, as every waiting place says it. */
function hintOf(row: MachineRow, now: number): string | null {
  const state = row.entry?.state
  const words = state === undefined ? null : WAIT_WORDS[state.kind]
  if (words === null || state === undefined) return null
  const seen = 'seen' in state && state.seen !== null ? ago(state.seen, now) : null
  return words(row.name, 'this device', seen).hint
}

/** Where a computer leaves the account from here: the host's list, while it is not connected. */
function RemoveRows(props: {
  readonly row: MachineRow
  readonly remove: NonNullable<MachinesSlot['remove']>
  readonly removed: () => void
}) {
  const { row } = props
  // A computer that came on while asked is told under its state (`linked`), not removed.
  const [asked, ask] = useState(false)
  const [linked, setLinked] = useState(false)
  if (REACHED[row.status] || linked) return null
  return (
    <Group>
      <Row name="Remove from Account…" danger open={() => ask(true)} />
      <Dialog
        open={asked}
        tone="danger"
        icon="trash"
        title={`Remove ${row.name}?`}
        detail="It leaves the list on every device. Signing in to Localix Code there adds it again."
        yes="Remove"
        onYes={() => {
          ask(false)
          void props.remove(row.id).then(
            (done) => (done === 'linked' ? setLinked(true) : props.removed()),
            () => undefined,
          )
        }}
        onClose={() => ask(false)}
      />
    </Group>
  )
}

/** Turning the window to it, in the words of where it stands: one at rest is started first. */
function openWords(row: MachineRow, phone: boolean): string {
  if (row.entry?.rest !== undefined) return 'Start and Use'
  return phone ? 'Use This Computer' : 'Open in This Window'
}

export function MachineDetail(props: {
  readonly row: MachineRow
  readonly back: () => void
  /** Opens it in this window; none while it is offline. */
  readonly open: (() => void) | null
  /** This device may change the account's devices. */
  readonly manages: boolean
  /** Takes a computer off the account's list, where the host can (`MachinesSlot.remove`). */
  readonly remove?: MachinesSlot['remove']
  /** What its host does to it itself (`MachinesSlot.own`), in place of the account's acts. */
  readonly own?: ReactNode
}) {
  const { row, remove, own } = props
  const manages = props.manages && own === undefined
  const host = useHost()
  const phone = usePhone()
  const [asked, ask] = useState<Asked>(null)
  // Actionable hint only when the computer cannot answer; removal note stays quietly under Advanced.
  const hint = hintOf(row, Date.now())
  const connectedNote = remove && REACHED[row.status] ? CONNECTED : null
  const version = row.entry?.version
  return (
    <Page title={row.name} back={props.back}>
      <Group>
        <FactRow name="Status" value={row.word} {...(hint === null ? {} : { detail: hint })} />
        {props.open && REACHED[row.status] ? (
          <Row name={openWords(row, phone)} open={props.open} />
        ) : null}
      </Group>
      {own}
      {remove ? <RemoveRows row={row} remove={remove} removed={props.back} /> : null}
      {!remove && manages ? (
        <Group>
          <Row name="Rename…" open={() => ask('rename')} />
          <Row name="Remove from Account…" danger open={() => ask('remove')} />
        </Group>
      ) : null}
      {version !== undefined || connectedNote !== null ? (
        <Fold summary="Advanced">
          {version === undefined ? null : (
            <Group>
              <FactRow name="Version" value={version} />
            </Group>
          )}
          {connectedNote === null ? null : <p className="lx-dpage-said">{connectedNote}</p>}
        </Fold>
      ) : null}
      <Dialog
        open={asked === 'rename'}
        tone="neutral"
        icon="edit"
        title="Rename Computer"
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

/** Asks before a machine leaves the account's log, in the ui's one dialog; it is removed through
 *  the machine in use, whose engine writes the account's trust log. */
function RemoveMachine(props: {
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
