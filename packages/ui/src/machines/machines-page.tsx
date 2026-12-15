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
  const manage = slot.manage?.(entry.id) ?? null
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

/** What the page shows: the list, or a machine's own page by its id. */
type Shown = { readonly at: 'list' } | { readonly at: 'machine'; readonly id: string }

export function MachinesPage(props: {
  readonly state: ViewState
  /** Where it opens: the list, or the machine in use's own page (localixd in the foot). */
  readonly start?: 'list' | 'here'
}) {
  const { state } = props
  const slot = useSlots().machines ?? aloneOf(state)
  const [shown, show] = useState<Shown>(
    props.start === 'here' ? { at: 'machine', id: slot.current } : { at: 'list' },
  )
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
  const entry = row.entry ?? slot.list[0]
  return (
    <div className="lx-prefs">
      <DaemonPanel
        state={state}
        head={{ title: row.name, back: list }}
        own={entry ? <OwnRows entry={entry} slot={slot} /> : null}
      />
    </div>
  )
}
