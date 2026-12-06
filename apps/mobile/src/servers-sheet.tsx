/**
 * The servers this phone knows, in a sheet from the bottom: each with its name, its port and the
 * project its chats start in; the one connected now marked, with localixd's version and whether
 * it answers. A server this phone runs says its own state (Installing 42%, Running, Stopped). A
 * tap on another switches to it (the page starts again on it); the connected one is edited or
 * removed in its form, or, run on this phone, managed in its own sheet; "Add server" offers this
 * phone or another machine.
 */
import type { Phase } from '@localix-code/contracts'
import type { PageStore } from '@localix-code/ui'
import { Check, Pencil, Plus, Server, Smartphone } from 'lucide-react'
import { useSyncExternalStore } from 'react'

import type { Connection, Daemons } from './connections.ts'
import { PRESS } from './kit/shared/lib/kit.ts'
import { cn } from './kit/shared/lib/utils.ts'
import { folderName } from './folders.ts'
import { MobileDrawer } from './kit/shared/ui/mobile-drawer.tsx'
import { nameOf } from './connection-name.ts'
import type { LocalState } from './local.ts'
import { statusOf } from './local-status.ts'

export interface ServersSheetProps {
  readonly store: PageStore
  readonly daemons: Daemons
  readonly open: boolean
  readonly setOpen: (open: boolean) => void
  /** Opens a server's form: the connected one's, or a new one's. */
  readonly form: (shown: 'edit' | 'add') => void
  /** Opens the sheet of a server this phone runs. */
  readonly manage: (id: string) => void
  /** Offers this phone or another machine for a new server. */
  readonly add: () => void
}

const NO_LOCAL: LocalState = { servers: [], signIns: {} }
const noLocal = () => () => undefined
const noSnapshot = () => NO_LOCAL

/** What a row says under a server's name. */
function detailOf(server: Connection, current: boolean, state: string, local: LocalState) {
  if (server.local !== undefined) {
    const mine = local.servers.find((each) => each.id === server.local)
    return `${mine === undefined ? 'This phone' : statusOf(mine)} · ${folderName(server.folder)}`
  }
  return `${current ? state : `Port ${server.port}`} · ${folderName(server.folder)}`
}

const ROW = cn(
  'flex min-h-14 w-full min-w-0 items-center gap-3 rounded-xl px-4 py-2 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring/80',
  PRESS.row,
)

const STATES: Readonly<Record<Phase, string>> = {
  starting: 'Connecting…',
  ready: 'Connected',
  missing: 'Not connected',
  failed: 'Not connected',
  stopped: 'Not connected',
}

/** What the connected server is doing now, in a few words. */
export function stateOf(phase: Phase, version: string | null): string {
  return phase === 'ready' && version !== null ? `localixd ${version}` : STATES[phase]
}

function ServerRow(props: {
  readonly name: string
  readonly server: Connection
  readonly current: boolean
  readonly detail: string
  readonly choose: () => void
  readonly edit: () => void
}) {
  const { server, name, current, detail, choose, edit } = props
  const Icon = server.local === undefined ? Server : Smartphone
  return (
    <li className="flex items-center gap-1">
      <button
        type="button"
        className={ROW}
        aria-current={current ? 'true' : undefined}
        onClick={current ? edit : choose}
      >
        <Icon className="size-5 shrink-0 stroke-[1.5] text-muted-foreground" />
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="text-[15px] [overflow-wrap:anywhere]">{name}</span>
          <span className="text-xs [overflow-wrap:anywhere] text-muted-foreground">{detail}</span>
        </span>
        {current ? <Check className="size-4 shrink-0 text-foreground" /> : null}
      </button>
      {current ? (
        <button
          type="button"
          aria-label={`Edit ${name}`}
          className={cn('grid size-11 shrink-0 place-items-center rounded-xl', PRESS.row)}
          onClick={edit}
        >
          <Pencil className="size-4 text-muted-foreground" />
        </button>
      ) : null}
    </li>
  )
}

export function ServersSheet(props: ServersSheetProps) {
  const { store, daemons, open, setOpen, form, manage, add } = props
  const { view } = useSyncExternalStore(store.subscribe, store.snapshot)
  const local = useSyncExternalStore(
    daemons.local?.subscribe ?? noLocal,
    daemons.local?.snapshot ?? noSnapshot,
  )
  const state = stateOf(view.connection.phase, view.connection.daemon?.version ?? null)
  return (
    <MobileDrawer
      open={open}
      onOpenChange={setOpen}
      title="Servers"
      height="auto"
      showHeader={false}
    >
      <div className="flex flex-col gap-2 px-4 pb-4">
        <ul className="m-0 flex list-none flex-col gap-1 p-0" aria-label="Servers">
          {daemons.all.map((server) => (
            <ServerRow
              key={server.id}
              server={server}
              name={nameOf(server, local.servers)}
              current={server.id === daemons.current.id}
              detail={detailOf(server, server.id === daemons.current.id, state, local)}
              choose={() => daemons.choose(server.id)}
              edit={() => (server.local === undefined ? form('edit') : manage(server.local))}
            />
          ))}
        </ul>
        <button
          type="button"
          className={ROW}
          onClick={() => (daemons.local === null ? form('add') : add())}
        >
          <Plus className="size-5 shrink-0 stroke-[1.5] text-muted-foreground" />
          <span className="text-[15px]">Add server</span>
        </button>
      </div>
    </MobileDrawer>
  )
}
