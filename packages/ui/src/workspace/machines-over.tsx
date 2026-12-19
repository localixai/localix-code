/**
 * The account's machines, one step up from a machine's projects in the phone's drawer
 * (`places-over.ts`): the machines this device runs itself first ("This device"), then the
 * others, each its name over one line of words (its state, the way to it), the one in use
 * checked, one out of reach faint. A press opens the machine: the one in use shows its projects
 * again, another opens in this window, one out of reach shows its own page. A row slides out
 * Details (its page in Settings' Machines, where everything done to a machine is) and, for another
 * machine of the account, Remove, which asks first. The page's + is the one Add Machine of the
 * phone's window. Any number of machines: the first `PLACES_SHOWN` and a field that finds the rest.
 */
import type { ViewState } from '@localix-code/contracts'
import { useState } from 'react'

import type { SwipeAct } from '../controls/swipe-row.tsx'
import { SwipeRow } from '../controls/swipe-row.tsx'
import { askMachine } from '../home/settings-at.ts'
import { RemoveMachine } from '../machines/machine-detail.tsx'
import type { MachineRow } from '../machines/machine-rows.ts'
import { isOwn, machineRows, REACHED, rowLine } from '../machines/machine-rows.ts'
import { usePlaces, useSlots } from '../slots.tsx'
import { useCloseDrawer } from './crumbs-face.ts'
import type { CrumbsProps } from './crumbs-props.ts'
import { afterBack } from './phone-back.ts'
import { backPlaces, putPlacesOver, showPlaces } from './places-over.ts'
import {
  escapeBack,
  PlaceRow,
  PlacesFind,
  PlacesGroup,
  PlacesHead,
  PlacesMore,
  placesFound,
} from './places-parts.tsx'
import { usePageSnapshot } from './snapshot.ts'

/** From this many machines the page has its field. */
const FIELD_FROM = 7

/** The machines as rows: the host's list with the account's, or the crumbs' own where the host
 *  gives no list. */
export function useMachineRows(props: CrumbsProps, view: ViewState | null): readonly MachineRow[] {
  const slot = useSlots().machines
  const list = slot?.list ?? props.servers.map((each) => ({ ...each, way: 'direct' as const }))
  const current = slot?.current ?? props.server ?? ''
  return machineRows(list, view?.account.devices ?? [], current, Date.now())
}

/** Opens a machine's own page: the one in use's (`daemon`), another's by its id. */
export function useMachineDetails(props: CrumbsProps): (row: MachineRow, current: boolean) => void {
  const places = usePlaces()
  const closeDrawer = useCloseDrawer()
  return (row, current) => {
    const open = () => {
      if (places === null) {
        props.manageServers?.()
        return
      }
      places.page(current ? 'daemon' : 'machines')
      if (!current) askMachine(row.id)
    }
    if (!closeDrawer) return open()
    putPlacesOver(false)
    closeDrawer()
    afterBack(open)
  }
}

/** Switches to a computer from inside the phone drawer, closing places and the drawer first so
 *  history layers unwind cleanly before the new machine opens. */
function useSwitchMachine(
  props: CrumbsProps,
  onSame: () => void,
): (row: MachineRow, current: string | null | undefined) => void {
  const details = useMachineDetails(props)
  const closeDrawer = useCloseDrawer()
  return (row, current) => {
    if (row.id === current) {
      onSame()
      return
    }
    if (!REACHED[row.status]) {
      details(row, false)
      return
    }
    putPlacesOver(false)
    closeDrawer?.()
    afterBack(() => props.pickServer(row.id))
  }
}

function Machine(props: {
  readonly row: MachineRow
  readonly current: boolean
  readonly open: () => void
  readonly details: () => void
  /** Asks to remove it from the account; none where this device may not, or it is in use. */
  readonly remove: (() => void) | undefined
}) {
  const { row, remove } = props
  const acts: SwipeAct[] = [
    { label: 'Details', icon: 'gear', run: props.details },
    ...(remove
      ? [{ label: 'Remove from Account…', icon: 'trash' as const, danger: true, run: remove }]
      : []),
  ]
  return (
    <SwipeRow label={row.name} acts={acts}>
      <PlaceRow
        label={row.name}
        detail={rowLine(row)}
        current={props.current}
        faint={!REACHED[row.status]}
        run={props.open}
        act={{ label: `Manage ${row.name}`, icon: 'gear', run: props.details }}
      />
    </SwipeRow>
  )
}

function Page(props: CrumbsProps & { readonly view: ViewState | null }) {
  const { view } = props
  const slot = useSlots().machines
  const rows = useMachineRows(props, view)
  const details = useMachineDetails(props)
  const pick = useSwitchMachine(props, () => showPlaces('projects'))
  const [query, setQuery] = useState('')
  const [removing, remove] = useState<MachineRow | null>(null)
  const current = slot?.current ?? props.server
  const found = placesFound(rows, query, (row) => `${row.name} ${rowLine(row)}`)
  const manages =
    view !== null &&
    view.connection.phase === 'ready' &&
    !view.connection.denied.includes('devices.manage')
  const draw = (row: MachineRow) => (
    <Machine
      key={row.id}
      row={row}
      current={row.id === current}
      open={() => pick(row, current)}
      details={() => details(row, row.id === current)}
      remove={manages && row.id !== current && !isOwn(row) ? () => remove(row) : undefined}
    />
  )
  const own = found.rows.filter(isOwn)
  const others = found.rows.filter((row) => !isOwn(row))
  return (
    <div className="lx-places-page" onKeyDown={escapeBack}>
      <PlacesHead
        back={{ label: 'Back', run: backPlaces }}
        title="Computers"
        add={props.addServer ? { label: 'Add Computer', run: props.addServer } : undefined}
      />
      <div className="lx-places-body">
        {rows.length >= FIELD_FROM ? (
          <PlacesFind label="Find a computer" query={query} set={setQuery} />
        ) : null}
        {found.total === 0 ? (
          <p className="lx-places-none">{query ? 'No computer matches.' : 'No computers yet.'}</p>
        ) : null}
        {own.length > 0 ? <PlacesGroup name="This device">{own.map(draw)}</PlacesGroup> : null}
        {others.length > 0 ? (
          <PlacesGroup name="Other computers" bare={own.length === 0}>
            {others.map(draw)}
          </PlacesGroup>
        ) : null}
        {props.addServer && query === '' ? (
          <PlacesGroup name="Add" bare>
            <PlaceRow label="Add Computer…" trailing="chevron" run={props.addServer} />
          </PlacesGroup>
        ) : null}
        <PlacesMore shown={found.rows.length} total={found.total} />
      </div>
      {removing ? (
        <RemoveMachine
          row={removing}
          open
          close={() => remove(null)}
          removed={() => remove(null)}
        />
      ) : null}
    </div>
  )
}

function WithView(props: CrumbsProps & { readonly work: NonNullable<CrumbsProps['work']> }) {
  const { view } = usePageSnapshot(props.work.store)
  return <Page {...props} view={view} />
}

export function MachinesOver(props: CrumbsProps) {
  return props.work === null ? (
    <Page {...props} view={null} />
  ) : (
    <WithView {...props} work={props.work} />
  )
}
