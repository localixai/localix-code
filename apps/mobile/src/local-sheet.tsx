/**
 * One server of this phone, in a sheet from the bottom: its name and state, its install's steps
 * while it is set up (and where it stopped, with why and Retry, when it failed), then what a
 * person does to it: start or stop, rename, repair (every step again, their files kept), remove
 * (with the room it frees; both ask in the ui's dialog, so the sheet never moves), sign its agents in, give them a key, add agents, and what it holds
 * with the update that waits for it (`local-versions.tsx`). Reopened, it shows
 * where the install is, since the install is the app's and goes on with the sheet closed.
 */
import { Button } from '@localix-code/ui'
import { Bot, KeyRound, Pencil, Play, Square, Trash2, Wrench } from 'lucide-react'
import { useState, useSyncExternalStore } from 'react'

import { MobileDrawer } from './kit/shared/ui/mobile-drawer.tsx'
import type { Local } from './local.ts'
import { RemoveDialog, RenameDialog } from './local-actions.tsx'
import { BUSY, POWER_SHOWN, STEPS_SHOWN, headOf } from './local-status.ts'
import { InstallSteps } from './local-steps.tsx'
import { ServerVersions } from './local-versions.tsx'
import type { SignInState } from '@localix-code/contracts'
import type { AgentKey, LocalServer, Phase } from './local-wire.ts'
import { Row, Section } from './settings-parts.tsx'

/**
 * The agents' row: how many there are and how many are signed in, as localixd says, the same
 * answer the agents panel gives; a server the app is not connected to says how to see them.
 */
function agentsLine(states: readonly SignInState[], connected: boolean): string {
  const count = `${states.length} ${states.length === 1 ? 'agent' : 'agents'}`
  if (!connected) return `${count} · Connect to manage them`
  const signed = states.filter((state) => state === 'authenticated').length
  return `${count} · ${signed} signed in`
}

export interface LocalSheetProps {
  readonly local: Local
  /** The server shown; null for none. */
  readonly id: string | null
  readonly close: () => void
  /** Opens the agents panel, where they are signed in and added; null for a server not connected. */
  readonly openAgents: (() => void) | null
  /**
   * Whether an agent is signed in, as localixd last said, the same answer the agents panel and
   * the chat show; `unknown` for a server the app is not connected to.
   */
  readonly signedIn: (agent: AgentKey) => SignInState
  /** Opens the keys of its agents. */
  readonly keys: () => void
  /** After it was removed. */
  readonly removed: (id: string) => void
}

type Open = 'rename' | 'remove' | null

type Switch = (local: Local, id: string) => Promise<void>
const START: Switch = (local, id) => local.start(id)
const STOP: Switch = (local, id) => local.stop(id)

/**
 * The first row, always in its place so the sheet never changes height as the server stops or
 * starts: a running server stops, a stopped one starts, and while it moves the row says so and
 * waits (`run` null).
 */
const SWITCH: {
  readonly [P in Phase]: {
    readonly label: string
    readonly icon: typeof Play
    readonly run: Switch | null
  }
} = {
  stopped: { label: 'Start', icon: Play, run: START },
  installing: { label: 'Installing…', icon: Play, run: null },
  starting: { label: 'Starting…', icon: Play, run: null },
  running: { label: 'Stop', icon: Square, run: STOP },
  stopping: { label: 'Stopping…', icon: Square, run: null },
  failed: { label: 'Start', icon: Play, run: START },
}

/** Runs an action; what failed shows in the server's own state, which the shell tells. */
const act = (job: Promise<void>) => void job.catch(() => undefined)

function Head(props: { readonly server: LocalServer; readonly lineShown: boolean }) {
  const { server, lineShown } = props
  return (
    <div className="flex flex-col gap-1">
      <h2 className="m-0 truncate text-[20px] font-semibold">{server.name}</h2>
      <p className="m-0 text-[14px] text-muted-foreground">{headOf(server, lineShown)}</p>
    </div>
  )
}

function Failure({ server, retry }: { readonly server: LocalServer; readonly retry: () => void }) {
  return (
    <div className="flex flex-col gap-3">
      <p className="phone-problem" role="alert">
        {server.why ?? 'The server stopped.'}
      </p>
      <Button look="ink" block onClick={retry}>
        Retry
      </Button>
    </div>
  )
}

function Body(props: LocalSheetProps & { readonly server: LocalServer }) {
  const { local, server, openAgents, signedIn, keys, removed, close } = props
  const [open, setOpen] = useState<Open>(null)
  const busy = BUSY[server.phase]
  const failed = server.phase === 'failed'
  const power = SWITCH[server.phase]
  const go = power.run
  const lineShown = server.job !== null && STEPS_SHOWN[server.phase]
  return (
    <div className="flex flex-col gap-6 px-4 pt-1 pb-8">
      <Head server={server} lineShown={lineShown} />
      {lineShown && server.job !== null ? <InstallSteps job={server.job} failed={failed} /> : null}
      {failed ? <Failure server={server} retry={() => act(local.start(server.id))} /> : null}
      <Section title="Server">
        {POWER_SHOWN[server.phase] ? (
          <Row
            icon={power.icon}
            label={power.label}
            {...(go ? { onSelect: () => act(go(local, server.id)) } : {})}
          />
        ) : null}
        <Row icon={Pencil} label="Rename" onSelect={() => setOpen('rename')} />
        <Row
          icon={Wrench}
          label="Repair"
          detail="Every step again; your files stay"
          {...(busy ? {} : { onSelect: () => act(local.repair(server.id)) })}
        />
        <Row icon={Trash2} label="Remove" onSelect={() => setOpen('remove')} />
      </Section>
      <RenameDialog
        open={open === 'rename'}
        name={server.name}
        save={(name) => act(local.rename(server.id, name))}
        close={() => setOpen(null)}
      />
      <RemoveDialog
        open={open === 'remove'}
        local={local}
        id={server.id}
        name={server.name}
        removed={() => {
          close()
          removed(server.id)
        }}
        close={() => setOpen(null)}
      />
      <Section title="Agents">
        <Row
          icon={Bot}
          label="Agents"
          detail={agentsLine(server.agents.map(signedIn), openAgents !== null)}
          {...(openAgents ? { onSelect: openAgents } : {})}
        />
        <Row icon={KeyRound} label="Keys" detail="An API key or token instead" onSelect={keys} />
      </Section>
      <ServerVersions local={local} server={server} />
    </div>
  )
}

export function LocalSheet(props: LocalSheetProps) {
  const { local, id, close } = props
  const { servers } = useSyncExternalStore(local.subscribe, local.snapshot)
  const server = servers.find((each) => each.id === id) ?? null
  return (
    <MobileDrawer
      open={server !== null}
      onOpenChange={(next) => (next ? undefined : close())}
      title={server?.name ?? 'Server'}
      showHeader={false}
    >
      <div className="min-h-0 flex-1 overflow-y-auto">
        {server === null ? null : <Body key={server.id} {...props} server={server} />}
      </div>
    </MobileDrawer>
  )
}
