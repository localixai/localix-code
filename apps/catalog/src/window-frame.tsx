/**
 * The window itself (`?window=<state>`): the ui's own `Workspace` over the whole frame on a
 * machine that never answers a read, its view state the fixtures' (`listState`), so the window's
 * frame, its side and its waiting places are seen and measured as a person has them. `skeleton`
 * is the page's first frame before the account answers (`WindowSkeleton`), `skeleton-kept` the
 * same naming where the window last stood; `no-project` a window with no project open on a
 * machine that answered (its side: the recent projects and every project's chats under its
 * name), `no-project-connecting` the same while the machine is reached, `no-project-folded` with
 * its side put away into the rail (where it stands beside the panes; a phone's drawer is shut
 * already); `remote-off`, `offline`, `needs-update` and `not-let-in` the window while the
 * account's list says its computer cannot answer, each place saying why (TERM-150,
 * `home/machine-wait.tsx`), and `offline-offer` the same with another computer ready, offered
 * by name; `computers` a window whose host lists the account's computers, for
 * Settings › Computers; `this-off` and `this-on` the Mac app's own computer with remote access
 * off and on (Settings › This Computer, the composer's quick switch), `this-signed-out` and
 * `this-signing-in` the same with its Localix Account signed out and signing in, `first-run` the same before
 * its first-run step was answered (TERM-150); `project-…` and `chat-…` a project's new chat and an
 * open chat while their computer cannot answer (`away-frame.tsx`); `chat` a story's chat open in
 * a project (`chat-frame.tsx`); `&story=<name>` takes a story's state into the window. Presses go nowhere; what a frame presses is named in its address (`press=`), as a
 * story's are (`frame.tsx`).
 */
import { CWD, listState, story } from '@localix-code/fixtures'
import type { Keeper, MachinesSlot } from '@localix-code/ui'
import { Crumbs, WindowSkeleton, Workspace } from '@localix-code/ui'
import { useState } from 'react'
import { createRoot } from 'react-dom/client'

import type { AwayName } from './away-frame.tsx'
import { AwayWindow, isAway } from './away-frame.tsx'
import { ChatWindow } from './chat-frame.tsx'
import { drawn, play } from './frame.tsx'
import { besideOf } from './shop-desk.ts'
import type { ComputerState } from './window-parts.tsx'
import { computersSlot, HOUR, KEEPER, none, partsOf, READERS } from './window-parts.tsx'

type ViewState = ReturnType<typeof listState>
type ProjectRow = ViewState['projects'][number]

const MACHINE = 'okak’s MacBook Pro'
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
  const listed = { ...kept, ...remoteOf(name) }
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

/** The computer's state in each frame where the account's list says it cannot answer. */
const AWAY: Readonly<Record<string, ComputerState>> = {
  'remote-off': { kind: 'remote_off' },
  offline: { kind: 'offline', seen: Date.now() - 2 * HOUR },
  'needs-update': { kind: 'needs_update' },
  'not-let-in': { kind: 'joining' },
  // Another computer of the account is ready: the window offers it by name.
  'offline-offer': { kind: 'offline', seen: Date.now() - 21 * 60_000 },
}

/** The frames of the computer the host runs itself (the Mac app's, VS Code's panel): its remote
 *  access, whether its first-run step was answered, and where its Localix Account stands. */
const HERE: Readonly<
  Record<
    string,
    {
      readonly on: boolean
      readonly asked: boolean
      readonly account?: ViewState['account']['state']
    }
  >
> = {
  'this-off': { on: false, asked: true },
  'this-on': { on: true, asked: true },
  'this-signed-out': { on: false, asked: true, account: 'signedOut' },
  'this-signing-in': { on: false, asked: true, account: 'signingIn' },
  'first-run': { on: false, asked: false },
}

/** What a frame of the host's own computer adds to the state: signed in, its remote access. */
function remoteOf(name: string): Partial<ViewState> {
  const here = HERE[name]
  if (here === undefined) return {}
  const remote = here.on
    ? { on: true, link: 'connected' as const }
    : { on: false, link: 'offline' as const }
  const state = here.account ?? 'signedIn'
  const signed = { state, email: state === 'signedIn' ? 'ana@example.com' : null, remote }
  // Not asked yet, a computer's first steps are over the window; a phone's are a frame of their own.
  const flags = {
    'welcome-seen.mobile': true as const,
    ...(here.asked ? { 'remote-access.asked': true as const } : {}),
  }
  return { account: { ...listState(0).account, ...signed }, flags }
}

/** The Mac app's own computer, as its window lists it: this computer, by its own socket. */
const thisSlot = (): MachinesSlot => ({
  list: [{ id: 'm1', name: 'Studio', detail: '', way: 'this', version: '0.11.0' }],
  current: 'm1',
  pick: none,
  self: 'This Mac',
  // Where the host's account opens its computers from another device, as a release names it.
  opensAt: 'https://code.localix.ai',
})

/** The host's list in a frame that has one: the computers' frames, else none. */
const slotOf = (name: string): MachinesSlot | undefined => {
  if (name === 'computers') return computersSlot({ kind: 'ready' })
  if (name in HERE) return thisSlot()
  const away = AWAY[name]
  if (away === undefined) return undefined
  return name === 'offline-offer' ? computersSlot(away, { kind: 'ready' }) : computersSlot(away)
}

function NoProject({
  state,
  machines,
  keeper,
}: {
  readonly state: ViewState
  readonly machines?: MachinesSlot
  /** The Mac app's keeper of its engine, in the frames of its own computer. */
  readonly keeper?: Keeper | undefined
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
      {...(machines ? { machines } : {})}
      {...(keeper ? { keeper } : {})}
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
  const keeper = props.name in HERE ? KEEPER : undefined
  return machines ? (
    <NoProject state={state} machines={machines} keeper={keeper} />
  ) : (
    <NoProject state={state} />
  )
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
  | 'offline-offer'
  | 'computers'
  | 'this-off'
  | 'this-on'
  | 'this-signed-out'
  | 'this-signing-in'
  | 'first-run'
  | 'chat'
  | AwayName

export function drawWindow(root: HTMLElement, name: string, query: URLSearchParams): void {
  root.className = 'lx-ground lx-viewport'
  const shown =
    name === 'skeleton' ? (
      <WindowSkeleton />
    ) : name === 'skeleton-kept' ? (
      <WindowSkeleton at={{ machine: MACHINE, project: CWD.split('/').at(-1) ?? null }} />
    ) : isAway(name) ? (
      <AwayWindow name={name} />
    ) : name === 'chat' ? (
      <ChatWindow
        story={query.get('story') ?? 'long'}
        changes={query.has('changes')}
        devices={query.get('devices')}
        beside={besideOf(query.get('beside'))}
        hears={query.has('hears')}
        mac={query.get('mac')}
        update={query.get('update')}
      />
    ) : (
      <Framed name={name} query={query} />
    )
  createRoot(root).render(shown)
  void (name === 'no-project-folded' ? foldSide() : Promise.resolve()).then(() => play(query, []))
}

/** Puts the side away where it stands beside the panes, as its button does; a phone's window
 *  has its side in a drawer, shut already. */
async function foldSide(): Promise<void> {
  await drawn()
  document.querySelector<HTMLButtonElement>('button[aria-label="Hide the sidebar"]')?.click()
}
