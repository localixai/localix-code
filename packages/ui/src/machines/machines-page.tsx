/**
 * The computers screen, one for every host (a tab where the window is wide, the phone's sheet
 * where it is narrow): the account's computers as one list with Add Computer…, and each one's
 * page one press away (TERM-150). The computer in use opens its own page (`DaemonPanel`: its state
 * with Restart, and under Advanced About This Computer, the log and, for one that admits by the
 * log, its devices), with the host's own rows for it (its update, its server's sheet, Forget);
 * another opens its state and what to do there, Open in This Window and Remove from Account. It
 * is Settings' Computers section, which titles it; which of its pages shows is Settings' place in the window's route. What the machine's grant denies this device is left out. A host that gives no list (`Slots.machines`) shows the one machine it is on.
 */
import type { ViewState } from '@localix-code/contracts'
import { SettingsItemRow, SettingsSection } from '@localix-code/ui-kit'

import { Button } from '../controls/button.tsx'
import { DaemonPanel } from '../home/daemon-panel.tsx'
import { Row } from '../home/daemon-rows.tsx'
import { askMachine, leaveMachinePage, useSettingsAt } from '../home/settings-at.ts'
import { KeeperRows, KeptCopyRow } from '../home/settings-keeper.tsx'
import { useKeeper } from '../home/use-keeper.ts'
import { useSlots } from '../slots.tsx'
import { MachineDetail } from './machine-detail.tsx'
import { MachineIndex } from './machine-index.tsx'
import type { MachineRow } from './machine-rows.ts'
import { machineRows } from './machine-rows.ts'
import type { MachineEntry, MachinesSlot } from './machine-list.ts'

/** The one machine a host with no list is on, named as it names itself. */
function aloneOf(state: ViewState): MachinesSlot {
  const name = state.system?.name ?? 'This Computer'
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
        <SettingsItemRow title="Forget This Computer" detail="Pairing again needs a new code.">
          <Button look="danger" onClick={() => void forget(entry.id)}>
            Forget
          </Button>
        </SettingsItemRow>
      ) : null}
    </SettingsSection>
  )
}

/** The page shown, as Settings' place names it: the list, or a machine's own page. */
const startOf = (start: string, current: string): Shown =>
  start === 'list' ? { at: 'list' } : { at: 'machine', id: start === 'here' ? current : start }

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
  const kept = useKeeper()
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
      advanced={
        kept !== null && entry?.way === 'this' ? (
          <KeptCopyRow keeper={kept.keeper} told={kept.told} />
        ) : null
      }
      {...(own?.status ? { status: own.status } : {})}
    />
  )
}

/** What the page shows: the list, or a machine's own page by its id. */
type Shown = { readonly at: 'list' } | { readonly at: 'machine'; readonly id: string }

export function MachinesPage(props: { readonly state: ViewState }) {
  const { state } = props
  const slot = useSlots().machines ?? aloneOf(state)
  // Which page shows is the window's route (`home/settings-at.ts`): a reload or Back comes to it.
  const at = useSettingsAt()
  const shown = startOf(at.machine ?? (at.here ? 'here' : 'list'), slot.current)
  const list = leaveMachinePage
  const rows = machineRows(slot.list, state.account.devices, slot.current, Date.now())
  const row = shown.at === 'machine' ? rows.find((each) => each.id === shown.id) : undefined
  if (row === undefined) {
    const workingCount = state.sessions.filter(
      (session) => session.turn === 'running' || session.turn === 'waiting',
    ).length
    return (
      <div className="lx-prefs">
        <MachineIndex
          rows={rows}
          open={askMachine}
          pick={slot.pick}
          add={slot.add}
          activeMeta={{
            projects: state.projects.length,
            working: workingCount,
            os: state.system?.os ?? null,
          }}
        />
      </div>
    )
  }
  return (
    <div className="lx-prefs">
      <MachineOwnPage
        state={state}
        slot={slot}
        row={row}
        back={list}
        open={() => slot.pick(row.id)}
      />
    </div>
  )
}

/** A machine's own page: the one in use's with its host's parts, another's state and what to do
 *  there. `open` turns the window to it. */
function MachineOwnPage(props: {
  readonly state: ViewState
  readonly slot: MachinesSlot
  readonly row: MachineRow
  readonly back: () => void
  readonly open: () => void
}) {
  const { state, slot, row, back } = props
  if (row.id === slot.current) return <InUse state={state} slot={slot} row={row} back={back} />
  const ready = state.connection.phase === 'ready'
  return (
    <MachineDetail
      row={row}
      back={back}
      open={row.entry ? props.open : null}
      manages={ready && !state.connection.denied.includes('devices.manage')}
      {...(slot.remove ? { remove: slot.remove } : {})}
    />
  )
}

/** A machine's own page by its id, for a place that frames it itself (the sheet of where the
 *  person works, its head taking the page's name and Back): drawn from the state as it changes,
 *  nothing once the machine has left the list. */
export function MachineOwn(props: {
  readonly state: ViewState
  readonly id: string
  readonly back: () => void
  /** Turns the window to it, where the place has its own way (it shuts first). */
  readonly open: () => void
}) {
  const { state } = props
  const slot = useSlots().machines ?? aloneOf(state)
  const rows = machineRows(slot.list, state.account.devices, slot.current, Date.now())
  const row = rows.find((each) => each.id === props.id)
  if (row === undefined) return null
  return <MachineOwnPage state={state} slot={slot} row={row} back={props.back} open={props.open} />
}
