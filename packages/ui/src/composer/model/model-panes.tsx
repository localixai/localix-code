/**
 * The picker's panes beside the rail (`pane.ts` says which): the models; adding an agent, the same
 * catalog as the agents panel's, with a way there to manage the agents; an agent being installed,
 * with its progress; its sign-in (`AgentSignIn`), stoppable at any stage; an agent whose own
 * program is not on the computer (`AgentMissing`: how to get it, Check Again); one that cannot run
 * otherwise, said in words, with Reinstall where the registry added it (a newer adapter may speak
 * what this one cannot); a chat with an agent whose models
 * this chat cannot take, started from here. Each pane keeps the picker's size and scrolls inside.
 */
import type { HarnessSource, HarnessView } from '@localix-code/contracts'
import type { FC, ReactNode } from 'react'
import { useEffect } from 'react'

import { useAgents } from '../../agents-context.tsx'
import { Button } from '../../controls/button.tsx'
import { HarnessIcon } from '../../controls/harness-icon.tsx'
import { useHost } from '../../host.tsx'
import { AgentCatalog } from '../../home/agent-catalog.tsx'
import { AgentMissing } from '../../home/agent-missing.tsx'
import { InstallRow } from '../../home/agent-install.tsx'
import { AgentSignIn } from '../../home/agent-sign-in.tsx'
import { useShowAgents } from '../../home/history.tsx'
import { ShimmerText } from '../../motion/shimmer-text.tsx'
import type { Pane } from './pane.ts'

export interface PaneProps<K extends Pane['kind']> {
  readonly pane: Extract<Pane, { kind: K }>
  /** The list of models, drawn by the models pane. */
  readonly models: ReactNode
  readonly close: () => void
  /** What the picker's one field holds: on Add Agent it searches the registry. */
  readonly query: string
  /** The page is the one in use, not one beside it. */
  readonly inUse: boolean
}

/** Where an agent comes from says whether adding it again reinstalls it. */
const REINSTALLS: { readonly [S in HarnessSource]: boolean } = {
  installed: true,
  config: false,
  detected: false,
}

function Head({ name, icon }: { readonly name: string; readonly icon: string | null }) {
  return (
    <p className="lx-model-pane-head">
      <HarnessIcon svg={icon} name={name} size={16} />
      {name}
    </p>
  )
}

function Add({ close, query, inUse }: PaneProps<'add'>) {
  const host = useHost()
  const { agents, harnesses } = useAgents()
  const showAgents = useShowAgents()
  useEffect(() => {
    if (inUse) host.post({ type: 'agents.catalog' })
  }, [host, inUse])
  return (
    <div className="lx-model-pane lx-agents">
      <AgentCatalog
        agents={agents}
        harnesses={harnesses}
        query={query}
        manage={
          showAgents ? (
            <Button
              look="quiet"
              className="lx-model-pane-manage"
              onClick={() => {
                close()
                showAgents()
              }}
            >
              Manage Agents
            </Button>
          ) : null
        }
      />
    </div>
  )
}

function Installing({ pane }: PaneProps<'installing'>) {
  const { agents, harnesses } = useAgents()
  const listed = agents.available.find((agent) => agent.id === pane.id)
  const harness = harnesses.find((each) => each.id === pane.id)
  const name = listed?.name ?? harness?.name ?? pane.id
  return (
    <div className="lx-model-pane">
      {listed ? (
        <ul className="lx-agents-list">
          <InstallRow agent={listed} steps={agents.preparing} />
        </ul>
      ) : (
        <>
          <Head name={name} icon={harness?.icon ?? null} />
          <ShimmerText className="lx-model-pane-say">Installing</ShimmerText>
        </>
      )}
    </div>
  )
}

function SignIn({ pane }: PaneProps<'signin'>) {
  const { harness } = pane
  return (
    <div className="lx-model-pane">
      <Head name={harness.name} icon={harness.icon} />
      <AgentSignIn harness={harness} lead={`Sign in to choose a model of ${harness.name}.`} />
    </div>
  )
}

function NotInstalled({ pane }: PaneProps<'not-installed'>) {
  const { harness } = pane
  return (
    <div className="lx-model-pane">
      <Head name={harness.name} icon={harness.icon} />
      <AgentMissing harness={harness} />
    </div>
  )
}

function Unavailable({ pane }: PaneProps<'unavailable'>) {
  const host = useHost()
  const { harness } = pane
  const again = harness.source !== null && REINSTALLS[harness.source]
  return (
    <div className="lx-model-pane">
      <Head name={harness.name} icon={harness.icon} />
      <p className="lx-model-pane-say">
        {harness.name} is {harness.state}: its models cannot be chosen now.
      </p>
      {again ? (
        <div className="lx-model-pane-actions">
          <Button onClick={() => host.post({ type: 'agent.add', id: harness.id, force: true })}>
            Reinstall
          </Button>
        </div>
      ) : null}
    </div>
  )
}

function NewChat({ pane, close }: PaneProps<'new-chat'>) {
  const host = useHost()
  const { harness } = pane
  const start = (agent: HarnessView) => {
    close()
    host.post({ type: 'session.new', harness: agent.id, cwd: null, prompt: null, model: null })
  }
  return (
    <div className="lx-model-pane">
      <Head name={harness.name} icon={harness.icon} />
      <p className="lx-model-pane-say">{harness.name}’s models are chosen in a chat with it.</p>
      <div className="lx-model-pane-actions">
        <Button look="ink" onClick={() => start(harness)}>
          New Chat with {harness.name}
        </Button>
      </div>
    </div>
  )
}

export const PANES: { readonly [K in Pane['kind']]: FC<PaneProps<K>> } = {
  models: ({ models }) => models,
  add: Add,
  installing: Installing,
  signin: SignIn,
  'not-installed': NotInstalled,
  unavailable: Unavailable,
  'new-chat': NewChat,
}
