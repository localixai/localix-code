/**
 * The window itself (`?window=<state>`): the ui's own `Workspace` over the whole frame on a
 * machine that never answers a read, its view state the fixtures' (`listState`), so the window's
 * frame, its side and its waiting places are seen and measured as a person has them. `skeleton`
 * is the page's first frame before the account answers (`WindowSkeleton`), `skeleton-kept` the
 * same naming where the window last stood; `no-project` a window with no project open on a
 * machine that answered (its side: the recent projects and every project's chats under its
 * name, two found by localixd under Other Sessions), `no-project-connecting` the same while the machine is reached, `no-project-folded` with
 * its side put away into the rail (where it stands beside the panes; a phone's drawer is shut
 * already); `remote-off`, `offline`, `needs-update` and `not-let-in` the window while the
 * account's list says its computer cannot answer, each place saying why (TERM-150,
 * `home/machine-wait.tsx`); `computers` a window whose host lists the account's computers, for
 * Settings › Computers; `this-off` and `this-on` the Mac app's own computer with remote access
 * off and on (Settings › This Computer, the composer's quick switch), `first-run` the same before
 * its first-run step was answered (TERM-150); `&story=<name>` takes a story's state into the window. Presses go nowhere; what a frame presses is named in its address (`press=`), as a
 * story's are (`frame.tsx`).
 */
import { CWD, listState, story } from '@localix-code/fixtures'
import type { MachineEntry, MachinesSlot, WorkspaceReaders } from '@localix-code/ui'
import {
  createDocsStore,
  createLayoutStore,
  createPageStore,
  Crumbs,
  WindowSkeleton,
  Workspace,
} from '@localix-code/ui'
import { useState } from 'react'
import { createRoot } from 'react-dom/client'

import { play } from './frame.tsx'

type ViewState = ReturnType<typeof listState>
type ProjectRow = ViewState['projects'][number]

const MACHINE = 'okak’s MacBook Pro'
const none = () => undefined
/** A read the machine never answers: the window waits on it. */
const never = () => new Promise<never>(() => undefined)

/** Every read of a machine that never answers; its project's changes never come. */
const READERS: WorkspaceReaders = {
  list: never,
  changes: never,
  git: new Proxy({}, { get: () => never }) as WorkspaceReaders['git'],
  files: new Proxy({}, { get: () => never }) as WorkspaceReaders['files'],
  watch: () => none,
  status: never,
  diff: never,
}

const project = (name: string, days: number, now: number): ProjectRow => ({
  path: `/Users/dev/code/${name}`,
  name,
  pinned: name === 'atlas',
  openedAt: now - days * 86_400_000,
  repo: true,
})

/** The machine's state in each window frame; none for the skeleton's. A frame may take a story's
 *  state (`story=<name>`: a device's rights, a device asking to join) in the whole window, so a
 *  phone's window shows it as a phone has it. */
function stateOf(name: string, now: number, of: string | null): ViewState {
  const kept = of === null ? listState(now) : story(of, now).state
  // Two of the chats localixd found in an agent's own list: they fold under Other Sessions.
  const found = new Set(kept.sessions.slice(-2).map((row) => row.id))
  const sessions = kept.sessions.map((row) =>
    found.has(row.id) ? { ...row, origin: 'found' as const } : row,
  )
  const listed = { ...kept, sessions, ...remoteOf(name) }
  const projects = [project('atlas', 0, now), project('site', 1, now), project('infra', 12, now)]
  if (!(name === 'no-project-connecting' || name in AWAY)) return { ...listed, projects }
  return {
    ...listed,
    connection: { ...listed.connection, phase: 'starting' },
    sessions: [],
    listing: 'loading',
    projects: [],
  }
}

const HOUR = 3_600_000

/** A computer's state, as the host's list gives it. */
type ComputerState = NonNullable<MachineEntry['state']>

/** The computer's state in each frame where the account's list says it cannot answer. */
const AWAY: Readonly<Record<string, ComputerState>> = {
  'remote-off': { kind: 'remote_off' },
  offline: { kind: 'offline', seen: Date.now() - 2 * HOUR },
  'needs-update': { kind: 'needs_update' },
  'not-let-in': { kind: 'joining' },
}

/** The account's computers as a browser lists them, the one the window is on in `state`. */
function computersSlot(state: ComputerState): MachinesSlot {
  return {
    list: [
      {
        id: 'm1',
        name: 'Studio',
        detail: 'studio.local',
        way: 'relay',
        version: '0.11.0',
        state,
        admission: 'account',
      },
      {
        id: 'm2',
        name: 'Build box',
        detail: 'box.local',
        way: 'relay',
        version: '0.11.0',
        state: { kind: 'offline', seen: Date.now() - 26 * HOUR },
        admission: 'account',
      },
      {
        id: 'm3',
        name: 'Laptop',
        detail: 'laptop.local',
        way: 'relay',
        state: { kind: 'remote_off' },
        admission: 'account',
      },
    ],
    current: 'm1',
    pick: none,
    self: 'This browser',
    account: true,
    join: none,
    remove: () => Promise.resolve('removed'),
  }
}

/** The frames of the computer the host runs itself (the Mac app's): its remote access, and whether
 *  its first-run step was answered. */
const HERE: Readonly<Record<string, { readonly on: boolean; readonly asked: boolean }>> = {
  'this-off': { on: false, asked: true },
  'this-on': { on: true, asked: true },
  'first-run': { on: false, asked: false },
}

/** What a frame of the host's own computer adds to the state: signed in, its remote access. */
function remoteOf(name: string): Partial<ViewState> {
  const here = HERE[name]
  if (here === undefined) return {}
  const remote = here.on
    ? { on: true, link: 'connected' as const }
    : { on: false, link: 'offline' as const }
  const signed = { state: 'signedIn' as const, email: 'ana@example.com', remote }
  const flags = here.asked ? { 'remote-access.asked': true as const } : {}
  return { account: { ...listState(0).account, ...signed }, flags }
}

/** The Mac app's own computer, as its window lists it: this computer, by its own socket. */
const thisSlot = (): MachinesSlot => ({
  list: [{ id: 'm1', name: 'Studio', detail: '', way: 'this', version: '0.11.0' }],
  current: 'm1',
  pick: none,
  self: 'This Mac',
})

/** The host's list in a frame that has one: the computers' frames, else none. */
const slotOf = (name: string): MachinesSlot | undefined => {
  if (name === 'computers') return computersSlot({ kind: 'ready' })
  if (name in HERE) return thisSlot()
  const away = AWAY[name]
  return away === undefined ? undefined : computersSlot(away)
}

/** A memory the window keeps its tabs and layout in, for the frame alone. */
function memory() {
  const kept = new Map<string, string>()
  return { getItem: (key: string) => kept.get(key) ?? null, setItem: kept.set.bind(kept) }
}

/** The window's parts, made once for the frame. */
function partsOf(state: ViewState) {
  const store = createPageStore({ post: none, saved: null, save: none })
  store.receive({ type: 'ops', ops: [{ op: 'snapshot', state }] })
  const keeping = memory()
  return {
    store,
    docs: createDocsStore(keeping, 'docs', none),
    layout: createLayoutStore(keeping, 'layout'),
  }
}

function NoProject({
  state,
  machines,
}: {
  readonly state: ViewState
  readonly machines?: MachinesSlot
}) {
  const [{ store, docs, layout }] = useState(() => partsOf(state))
  const work = { store, folder: '', openProject: none, closeProject: none }
  // The computer the window is on, named as the host's list names it where the frame has one.
  const name = machines?.list[0]?.name ?? MACHINE
  return (
    <Workspace
      store={store}
      readers={READERS}
      folder=""
      docs={docs}
      layout={layout}
      openProject={none}
      machine={name}
      {...(machines ? { machines } : {})}
      lead={
        <Crumbs
          servers={[{ id: 'm1', name, detail: '' }]}
          server="m1"
          pickServer={none}
          addServer={none}
          work={work}
        />
      }
    />
  )
}

/** The window with no project open, with the host's list where the frame has one. */
function Framed(props: { readonly name: string; readonly query: URLSearchParams }) {
  const state = stateOf(props.name, Date.now(), props.query.get('story'))
  const machines = slotOf(props.name)
  return machines ? <NoProject state={state} machines={machines} /> : <NoProject state={state} />
}

/** The window's states a frame draws (its address's `window=`). */
export type WindowState =
  | 'skeleton'
  | 'skeleton-kept'
  | 'no-project'
  | 'no-project-connecting'
  | 'no-project-folded'
  | 'remote-off'
  | 'offline'
  | 'needs-update'
  | 'not-let-in'
  | 'computers'
  | 'this-off'
  | 'this-on'
  | 'first-run'

export function drawWindow(root: HTMLElement, name: string, query: URLSearchParams): void {
  root.className = 'lx-ground lx-viewport'
  const drawn =
    name === 'skeleton' ? (
      <WindowSkeleton />
    ) : name === 'skeleton-kept' ? (
      <WindowSkeleton at={{ machine: MACHINE, project: CWD.split('/').at(-1) ?? null }} />
    ) : (
      <Framed name={name} query={query} />
    )
  createRoot(root).render(drawn)
  void (name === 'no-project-folded' ? foldSide() : Promise.resolve()).then(() => play(query, []))
}

/** Two frames: what was asked is drawn. */
const settled = (): Promise<void> =>
  new Promise((done) => {
    requestAnimationFrame(() => requestAnimationFrame(() => done()))
  })

/** Puts the side away where it stands beside the panes, as its button does; a phone's window
 *  has its side in a drawer, shut already. */
async function foldSide(): Promise<void> {
  await settled()
  document.querySelector<HTMLButtonElement>('button[aria-label="Hide the sidebar"]')?.click()
}
