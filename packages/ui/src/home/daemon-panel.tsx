/**
 * A computer's page in Settings' Computers (TERM-121, TERM-150): what is the computer's own and
 * nothing else. First, on the computer the window runs on, the host's own section
 * (`ThisComputerSection`); then its state with Restart (`Status`); the host's own rows for it (its
 * update, its server's sheet, Forget); then, under a closed Advanced, About This Computer (its
 * system and the engine's own facts), its log, and its devices (what may reach it) only for a
 * computer that admits by the account's log: one that admits by the account has no roles to give.
 * Each is one step away with Back. The agents,
 * the usage, the chat's settings and the account each have their own section of Settings, never
 * a second copy here. Everything shown is localixd's word, read by the core.
 */
import type { Intent, ViewState } from '@localix-code/contracts'
import { admitsByLog } from '@localix-code/contracts'
import type { ReactNode } from 'react'
import { useEffect, useState } from 'react'

import { useDaemonActions } from '../abilities.tsx'
import { useHost } from '../host.tsx'
import { MachineAbout, systemSaid } from '../machines/machine-about.tsx'
import { DeviceAccess } from '../machines/device-access.tsx'
import type { DeviceAct } from '../machines/device-roles.ts'
import type { MachineEntry, StatusLine } from '../machines/machine-list.ts'
import { FAR_WAYS } from '../machines/machine-list.ts'
import { ThisComputerSection } from '../machines/this-computer-section.tsx'
import { Fold } from '../controls/fold.tsx'
import { useSlots } from '../slots.tsx'
import { DaemonLog } from './daemon-log.tsx'
import { Group, Page, Row } from './daemon-rows.tsx'
import { StepScope } from './panel-head.tsx'
import { Status } from './machine-section.tsx'

/** A page one step from the machine's own: each a row of it opens. */
type Sub = 'devices' | 'about' | 'log'
type Shown = 'main' | Sub

/** The agents as a row says them: the first two names and how many more. */
export function agentsSaid(names: readonly string[]): string {
  if (names.length === 0) return 'None'
  const first = names.slice(0, 2).join(', ')
  return names.length > 2 ? `${first} +${names.length - 2}` : first
}

/** The machine in use as the host lists it, or as it names itself where the host lists none. */
function useEntry(state: ViewState): MachineEntry {
  const slot = useSlots().machines
  const listed = slot?.list.find((each) => each.id === slot.current)
  return (
    listed ?? { id: 'this', name: state.system?.name ?? 'This Computer', detail: '', way: 'this' }
  )
}

/** What a sub-page is drawn from: the state, the machine, and the way back to the main page. */
interface SubOf {
  readonly state: ViewState
  readonly entry: MachineEntry
  readonly self: string
  readonly back: () => void
}

/** Each sub-page, opened in place of the main page with Back to it. */
const SUBS: { readonly [S in Sub]: (of: SubOf) => ReactNode } = {
  log: ({ state, back }) => <DaemonLog state={state} back={back} />,
  about: ({ state, entry, back }) => <MachineAbout state={state} entry={entry} back={back} />,
  devices: ({ state, entry, self, back }) => (
    <Page title="Devices" back={back}>
      <Devices state={state} machine={entry.name} self={self} />
    </Page>
  ),
}

/** What the person did to a device, as the intent the core sends the machine. */
const ACTS: {
  readonly [T in DeviceAct['type']]: (act: Extract<DeviceAct, { type: T }>) => Intent
} = {
  role: (act) => ({ type: 'devices.role', device: act.device, role: act.role, self: act.self }),
  shell: (act) => ({ type: 'devices.shell', device: act.device, rule: act.rule }),
  remove: (act) => ({ type: 'devices.revoke', device: act.device }),
}

/** The machine's devices (the panel reads them as it opens), each act sent to the machine. */
function Devices(props: {
  readonly state: ViewState
  readonly machine: string
  readonly self: string
}) {
  const host = useHost()
  const { devices } = props.state
  return (
    <DeviceAccess
      machine={props.machine}
      self={props.self}
      read={devices.read}
      devices={devices.devices}
      now={Date.now()}
      act={(act) => host.post((ACTS[act.type] as (act: DeviceAct) => Intent)(act))}
    />
  )
}

/** Whether the account's log decides who reaches the computer, so its devices have roles to
 *  give: as the account's list says it, or, for a computer its host lists from its own engine
 *  (the Mac app's, which no row of the account's list stands beside), where that engine stands in
 *  the log. A computer let in by the account gives no roles: every device of it may do all. */
function byLog(state: ViewState, entry: MachineEntry): boolean {
  if (entry.admission !== undefined) return admitsByLog({ admission: entry.admission })
  return state.account.standing === 'member'
}

/** The main page's rows: localixd's state, the host's own rows, and the machine's pages. */
function MainRows(props: {
  readonly state: ViewState
  readonly entry: MachineEntry
  readonly own: ReactNode
  readonly end: ReactNode
  readonly advanced: ReactNode
  readonly status: ((link: StatusLine) => ReactNode) | undefined
  readonly show: (sub: Sub) => void
}) {
  const { state, entry, show } = props
  const host = useHost()
  const offered = useDaemonActions()
  const ready = state.connection.phase === 'ready'
  const devices =
    ready && !state.connection.denied.includes('devices.manage') && byLog(state, entry)
  const log =
    state.machine && ready
      ? () => show('log')
      : offered.includes('logs')
        ? () => host.post({ type: 'daemon', action: 'logs' })
        : null
  const status = (word?: string) => (
    <Status state={state} far={FAR_WAYS[entry.way]} {...(word === undefined ? {} : { word })} />
  )
  return (
    <>
      <ThisComputerSection />
      {props.status ? props.status(status) : status()}
      {props.own}
      <Fold summary="Advanced">
        <Group>
          {props.advanced}
          {devices ? (
            <Row
              name="Devices"
              value={state.devices.read ? String(state.devices.devices.length) : ''}
              open={() => show('devices')}
            />
          ) : null}
          <Row
            name="About This Computer"
            value={systemSaid(state, entry)}
            open={() => show('about')}
          />
          {log ? <Row name="Log" open={log} /> : null}
          {offered.includes('settings') ? (
            <Row
              name="More Settings"
              open={() => host.post({ type: 'daemon', action: 'settings' })}
            />
          ) : null}
        </Group>
      </Fold>
      {props.end}
    </>
  )
}

export function DaemonPanel(props: {
  readonly state: ViewState
  /** On the machines list: the machine's name over the page, and Back to the list. */
  readonly head?: { readonly title: string; readonly back: () => void }
  /** The host's own rows for this machine (its update, its server's sheet, Forget). */
  readonly own?: ReactNode
  /** The host's own rows after the machine's pages: what is done to it, what removes it last. */
  readonly end?: ReactNode
  /** The host's own rows under Advanced, first: the copy of the engine its app keeps. */
  readonly advanced?: ReactNode
  /** Draws the page's first line in place of localixd's own state, given localixd's line to
   *  show under the host's word while the machine runs. */
  readonly status?: (link: StatusLine) => ReactNode
}) {
  const { state } = props
  const host = useHost()
  const slots = useSlots()
  const entry = useEntry(state)
  const [shown, show] = useState<Shown>('main')
  const devices =
    state.connection.phase === 'ready' && !state.connection.denied.includes('devices.manage')
  // The devices row says how many: localixd tells no change, so the list is read as this opens.
  useEffect(() => {
    if (devices) host.post({ type: 'devices.read' })
  }, [host, devices])
  if (shown !== 'main') {
    const self = slots.machines?.self ?? 'This device'
    return (
      <StepScope step={props.head ?? null}>
        {SUBS[shown]({ state, entry, self, back: () => show('main') })}
      </StepScope>
    )
  }
  const rows = (
    <MainRows
      state={state}
      entry={entry}
      own={props.own ?? null}
      end={props.end ?? null}
      advanced={props.advanced ?? null}
      status={props.status}
      show={show}
    />
  )
  return props.head ? (
    <Page title={props.head.title} back={props.head.back}>
      {rows}
    </Page>
  ) : (
    <div className="lx-dpanel">{rows}</div>
  )
}
