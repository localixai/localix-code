/**
 * The sheet of where the person works, the ui's one bottom sheet (`Drawer`), opened from the phone
 * drawer's top line and from the project's pill over the composer (`where.ts`). It opens at once
 * at most of the screen's height (a place's `SHEET_STOPS`), so nothing in it moves it; a swipe up takes the rest.
 * Its top is the account's computers as the drawer's own tabs (`DrawerPages`): a press or a swipe
 * sideways turns to a computer's page, the one in use first shown; + and the gear open, as the
 * sheet's next page with Back (`SheetStack`), the host's ways to add a computer
 * (`MachinesSlot.adding`) and the computer shown's own page (`MachineOwn`: its state, its Log,
 * what is done to it), so the sheet never hands the person to Settings. Each page is that
 * computer's projects with Open Folder over them (`where-place.tsx`): the one in use's from the
 * window, another's from the host without turning the window to it (`CrumbsProps.browse`), read
 * once its page is first beside the one shown; a project opened there turns the window to that
 * computer. Open Folder opens the computer's folders as the next page of the sheet, with Back
 * (`SheetStack`), so the sheet never hands the person to another place to choose one. A computer
 * out of reach says so on its page, faint in its tab.
 */
import type { ViewState } from '@localix-code/contracts'
import { useEffect, useMemo, useState } from 'react'

import { SHEET_STOPS } from '../lib/sheet-moves.ts'
import { IconButton } from '../controls/button.tsx'
import { Drawer } from '../controls/drawer.tsx'
import { SheetStack, useSheetStack } from '../controls/sheet-stack.tsx'
import type { DrawerPage } from '../drawer/drawer-pages.tsx'
import { DrawerPages } from '../drawer/drawer-pages.tsx'
import { ago } from '../home/app-updates.ts'
import { MachineWait } from '../home/machine-wait.tsx'
import { WAIT_WORDS } from '../home/machine-words.ts'
import type { MachineRow } from '../machines/machine-rows.ts'
import { REACHED } from '../machines/machine-rows.ts'
import { MachineOwn } from '../machines/machines-page.tsx'
import type { PageStore } from '../page/store.ts'
import type { CrumbsProps, CrumbWork } from './crumbs-props.ts'
import {
  useCurrentMachine,
  useLeaveWhere,
  useMachineDetails,
  useMachineRows,
  useSwitchMachine,
} from './machine-hooks.ts'
import { useSlots } from '../slots.tsx'
import { PlaceRow } from './places-parts.tsx'
import { usePageSelector, usePageSnapshot } from './snapshot.ts'
import { closeWhere, useWhere, useWhereMount } from './where.ts'
import { WherePlace } from './where-place.tsx'

type Devices = ViewState['account']['devices']
const NO_DEVICES: Devices = []

/** A computer the window is not on, read from the host's own connection to it. */
function Browsed(props: {
  readonly row: MachineRow
  readonly browse: CrumbsProps['browse']
  readonly pick: () => void
}) {
  const { row, browse } = props
  const work = useMemo(() => browse?.(row.id) ?? null, [browse, row.id])
  if (work !== null) return <WherePlace work={work} entry={row.entry} />
  // A host that holds one computer at a time turns the window to it instead.
  return (
    <div className="lx-where-place">
      <PlaceRow label={`Use ${row.name}`} run={props.pick} />
    </div>
  )
}

/** A computer that cannot show its places now: why, in the words every place says it in
 *  (`WAIT_WORDS`: what is true and what to do), drawn as every place draws it (`MachineWait`). */
function Away(props: { readonly row: MachineRow }) {
  const { row } = props
  const self = useSlots().machines?.self ?? 'This device'
  const state = row.entry?.state
  const words = state === undefined ? null : WAIT_WORDS[state.kind]
  const seen =
    state !== undefined && 'seen' in state && state.seen !== null
      ? ago(state.seen, Date.now())
      : null
  const said = words?.(row.name, self.toLowerCase(), seen) ?? {
    title: `${row.name} is ${row.word.toLowerCase()}`,
    hint: row.said,
  }
  return (
    <div className="lx-where-place lx-where-away">
      <MachineWait of={{ at: 'quiet', title: said.title, hint: said.hint }}>{null}</MachineWait>
    </div>
  )
}

/** A computer's page: its projects and folders, or why it has none to show. */
function MachinePage(props: {
  readonly row: MachineRow
  readonly here: boolean
  readonly work: CrumbWork | null
  readonly seen: boolean
  readonly browse: CrumbsProps['browse']
  readonly pick: () => void
}) {
  const { row, work } = props
  if (props.here && work !== null) return <WherePlace work={work} />
  if (props.here || !REACHED[row.status]) return <Away row={row} />
  return props.seen ? <Browsed row={row} browse={props.browse} pick={props.pick} /> : null
}

/** The computer shown first: the one in use, else the first. */
const startOf = (rows: readonly MachineRow[], current: string | null): number =>
  Math.max(
    rows.findIndex((each) => each.id === current),
    0,
  )

/** The page shown, and the pages drawn: the one shown and those beside it, so a swipe shows the
 *  next one whole as it slides in, and every one shown since the sheet opened, so a swipe back
 *  finds it as it was left. */
function useShown(open: boolean, rows: readonly MachineRow[], current: string | null) {
  const [at, setAt] = useState(() => startOf(rows, current))
  const [seen, setSeen] = useState<ReadonlySet<string>>(() => new Set())
  useEffect(() => {
    if (!open) return
    setAt(startOf(rows, current))
    setSeen(new Set())
  }, [open])
  const turn = (index: number): void => {
    const was = rows[at]?.id
    setAt(index)
    if (was !== undefined) setSeen((now) => (now.has(was) ? now : new Set([...now, was])))
  }
  const shown = rows[at]
  const drawn = (index: number): boolean =>
    Math.abs(index - at) <= 1 || seen.has(rows[index]?.id ?? '')
  return { at, turn, shown, drawn }
}

/** A computer's own page in the sheet, drawn from the window's state as it changes. */
function OwnPage(props: {
  readonly store: PageStore
  readonly id: string
  readonly back: () => void
  readonly open: () => void
}) {
  const { view } = usePageSnapshot(props.store)
  // Inset and scrolled as every page of a sheet is (a server's sheet, its Keys).
  return (
    <div className="lx-server-scroll">
      <div className="lx-server-sheet lx-dpanel">
        <MachineOwn state={view} id={props.id} back={props.back} open={props.open} />
      </div>
    </div>
  )
}

/** + and the gear over the computers: each opens its page in the sheet where the host gives one,
 *  else leaves the sheet for the host's own way. */
function Tools(props: CrumbsProps & { readonly shown: MachineRow | undefined }) {
  const { shown, work } = props
  const stack = useSheetStack()
  const slot = useSlots().machines
  const adding = slot?.adding
  const current = useCurrentMachine(props)
  const details = useMachineDetails(props)
  const pick = useSwitchMachine(props)
  const leave = useLeaveWhere()
  const add = props.addServer
  const addPage = () => {
    if (stack && adding) stack.push({ title: 'Add Computer', body: adding })
    else if (add) leave(add)
  }
  const ownPage = (row: MachineRow) => {
    // The page is drawn from the host's list; a host with none leaves for its own way.
    if (stack === null || work === null || slot === undefined)
      return details(row, row.id === current)
    stack.push({
      title: row.name,
      body: (
        <OwnPage store={work.store} id={row.id} back={stack.back} open={() => pick(row, current)} />
      ),
    })
  }
  return (
    <>
      {add || adding ? <IconButton icon="plus" label="Add Computer" onClick={addPage} /> : null}
      {shown ? (
        <IconButton icon="gear" label={`Manage ${shown.name}`} onClick={() => ownPage(shown)} />
      ) : null}
    </>
  )
}

function Sheet(props: CrumbsProps & { readonly devices: Devices }) {
  const { work } = props
  const open = useWhere()
  const rows = useMachineRows(props, props.devices)
  const current = useCurrentMachine(props)
  const pick = useSwitchMachine(props)
  const { at, turn, shown, drawn } = useShown(open, rows, current)
  const pages: DrawerPage[] = rows.map((row, index) => ({
    id: row.id,
    label: row.name,
    faint: !REACHED[row.status],
    body: (
      <MachinePage
        row={row}
        here={row.id === current}
        work={work}
        seen={drawn(index)}
        browse={props.browse}
        pick={() => pick(row, current)}
      />
    ),
  }))
  return (
    <Drawer
      open={open}
      close={closeWhere}
      title="Projects"
      className="lx-where-sheet"
      stops={SHEET_STOPS.place}
    >
      <div className="lx-where">
        {rows.length === 0 ? (
          <p className="lx-places-none">Add a computer to work on.</p>
        ) : (
          <SheetStack>
            <DrawerPages
              label="Computers"
              name="lx-where"
              pages={pages}
              chosen={at}
              choose={turn}
              aside={<Tools {...props} shown={shown} />}
            />
          </SheetStack>
        )}
      </div>
    </Drawer>
  )
}

/** The sheet over the account's devices alone: it is mounted in every window, shut too. */
function WithDevices(props: CrumbsProps & { readonly work: CrumbWork }) {
  const devices = usePageSelector(props.work.store, (snap) => snap.view.account.devices)
  return <Sheet {...props} devices={devices} />
}

/** The sheet, mounted once beside the window's crumbs; `openWhere` shows it. */
export function WhereSheet(props: CrumbsProps) {
  useWhereMount()
  return props.work === null ? (
    <Sheet {...props} devices={NO_DEVICES} />
  ) : (
    <WithDevices {...props} work={props.work} />
  )
}
