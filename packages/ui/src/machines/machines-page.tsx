/**
 * The machines screen, one for every host (a tab where the window is wide, the phone's sheet
 * where it is narrow): the account's machines as one list with Add Machine…, and each machine's
 * page one press away. The machine in use opens its own page (`DaemonPanel`: localixd with
 * Restart, its devices, About This Machine, the log),
 * with the host's own rows for it (its update, its server's sheet, Forget); another machine opens
 * its status with Open in This Window, Rename… and Remove from Account…. It is Settings' Machines
 * section, which titles it. What the machine's grant denies this device is left out. A host that gives no list (`Slots.machines`) shows the one machine it is on.
 */
import type { ViewState } from '@localix-code/contracts'
import { SettingsItemRow, SettingsSection } from '@localix-code/ui-kit'
import { useState } from 'react'

import { Button } from '../controls/button.tsx'
import { DaemonPanel } from '../home/daemon-panel.tsx'
import { Row } from '../home/daemon-rows.tsx'
import { KeeperRows } from '../home/settings-keeper.tsx'
import { useKeeper } from '../home/use-keeper.ts'
import { useSlots } from '../slots.tsx'
import { MachineDetail } from './machine-detail.tsx'
import { MachineIndex } from './machine-index.tsx'
import type { MachineRow } from './machine-rows.ts'
import { machineRows } from './machine-rows.ts'
import type { MachineEntry, MachinesSlot } from './machine-list.ts'

/** The one machine a host with no list is on, named as it names itself. */
function aloneOf(state: ViewState): MachinesSlot {
  const name = state.system?.name ?? 'This Machine'
  return { list: [{ id: 'this', name, detail: '', way: 'this' }], current: 'this', pick: () => {} }
}

/** The host's own rows for the machine in use: its update (this computer's), its server's sheet
 *  (a phone's), and Forget where the host keeps a pairing. */
function OwnRows(props: { readonly entry: MachineEntry; readonly slot: MachinesSlot }) {
  const { entry, slot } = props
  const kept = useKeeper()
  const forget = slot.forget
  // A machine the host draws its own parts for has no sheet's row beside them.
  const manage = slot.own?.(entry.id) ? null : (slot.manage?.(entry.id) ?? null)
  if (!(kept !== null && entry.way === 'this') && !manage && !forget) return null
  return (
    <SettingsSection>
      {kept !== null && entry.way === 'this' ? (
        <KeeperRows keeper={kept.keeper} told={kept.told} />
      ) : null}
      {manage ? <Row name="Manage This Server" open={manage} /> : null}
      {forget ? (
        <SettingsItemRow title="Forget This Machine" detail="Pairing again needs a new code.">
          <Button look="danger" onClick={() => void forget(entry.id)}>
            Forget
          </Button>
        </SettingsItemRow>
      ) : null}
    </SettingsSection>
  )
}

/** Where the page opens, as it is asked: the list, or a machine's own page. */
const startOf = (start: string | undefined, current: string): Shown =>
  start === undefined || start === 'list'
    ? { at: 'list' }
    : { at: 'machine', id: start === 'here' ? current : start }

/** The machine in use's own page, with the host's parts for it: what starts or stops it under
 *  its state, what else is done to it after its pages. */
function InUse(props: {
  readonly state: ViewState
  readonly slot: MachinesSlot
  readonly row: MachineRow
  readonly back: () => void
}) {
  const { slot, row } = props
  const entry = row.entry ?? slot.list[0]
  const own = entry ? (slot.own?.(entry.id) ?? null) : null
  return (
    <DaemonPanel
      state={props.state}
      head={{ title: row.name, back: props.back }}
      own={
        <>
          {own?.top ?? null}
          {entry ? <OwnRows entry={entry} slot={slot} /> : null}
        </>
      }
      end={own?.end ?? null}
      {...(own?.status ? { status: own.status } : {})}
    />
  )
}

/** What the page shows: the list, or a machine's own page by its id. */
type Shown = { readonly at: 'list' } | { readonly at: 'machine'; readonly id: string }

export function MachinesPage(props: {
  readonly state: ViewState
  /** Where it opens: the list, the machine in use's own page (localixd in the foot), or the page
   *  of the machine with this id. */
  readonly start?: string
}) {
  const { state } = props
  const slot = useSlots().machines ?? aloneOf(state)
  const [shown, show] = useState<Shown>(() => startOf(props.start, slot.current))
  const list = () => show({ at: 'list' })
  const rows = machineRows(slot.list, state.account.devices, slot.current, Date.now())
  const row = shown.at === 'machine' ? rows.find((each) => each.id === shown.id) : undefined
  if (row === undefined)
    return (
      <div className="lx-prefs">
        <MachineIndex rows={rows} open={(id) => show({ at: 'machine', id })} add={slot.add} />
      </div>
    )
  if (row.id !== slot.current) {
    const ready = state.connection.phase === 'ready'
    return (
      <div className="lx-prefs">
        <MachineDetail
          row={row}
          back={list}
          open={row.entry ? () => slot.pick(row.id) : null}
          manages={ready && !state.connection.denied.includes('devices.manage')}
        />
      </div>
    )
  }
  return (
    <div className="lx-prefs">
      <InUse state={state} slot={slot} row={row} back={list} />
    </div>
  )
}
