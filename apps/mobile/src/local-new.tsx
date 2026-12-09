/**
 * Setting up a server on this phone, before the one tap: what it downloads and about how much,
 * the agents to put in it (each with its size, all chosen at first), and Set up. The same part
 * serves the first screen and the sheet that adds a server; the agents of a server that runs are
 * added with it too (`only` the ones it lacks, Install).
 */
import { useEffect, useState } from 'react'

import { AGENT_MARK } from './agent-marks.tsx'
import { feel } from './haptics.ts'
import type { Local } from './local.ts'
import { megabytes } from './local.ts'
import type { AgentKey, Catalog } from './local-wire.ts'
import { SwitchRow } from './settings-parts.tsx'

export interface LocalNewProps {
  readonly local: Local
  /** The agents offered; all when absent. */
  readonly only?: readonly AgentKey[]
  /** The words of the main button. */
  readonly act: string
  /** Called with the chosen agents; resolves when the shell took them. */
  readonly done: (agents: readonly AgentKey[]) => Promise<void>
  /** Whether the base system is part of it (a new server) or only agents (one that exists). */
  readonly base: boolean
}

export function LocalNew({ local, only, act, done, base }: LocalNewProps) {
  const [catalog, setCatalog] = useState<Catalog | null>(null)
  const [chosen, setChosen] = useState<ReadonlySet<AgentKey>>(new Set(only ?? []))
  const [busy, setBusy] = useState(false)
  const [said, setSaid] = useState<string | null>(null)
  useEffect(() => {
    void local.catalog().then((got) => {
      setCatalog(got)
      if (only === undefined && got !== null) setChosen(new Set(got.agents.map((a) => a.id)))
    })
  }, [local, only])
  if (catalog === null) return null
  const offered = catalog.agents.filter((agent) => only === undefined || only.includes(agent.id))
  const agentsSize = offered
    .filter((agent) => chosen.has(agent.id))
    .reduce((sum, agent) => sum + agent.megabytes * 1_000_000, 0)
  const total = (base ? catalog.base : 0) + agentsSize
  const turn = (id: AgentKey, on: boolean) => {
    const next = new Set(chosen)
    if (on) next.add(id)
    else next.delete(id)
    setChosen(next)
  }
  const go = () => {
    setBusy(true)
    setSaid(null)
    feel('press')
    done(offered.filter((agent) => chosen.has(agent.id)).map((agent) => agent.id)).catch(
      (error: unknown) => {
        setBusy(false)
        setSaid(error instanceof Error ? error.message : String(error))
        feel('error')
      },
    )
  }
  return (
    <div className="local-new flex flex-col gap-5">
      {base ? (
        <p className="phone-note">
          Ubuntu, Node.js and localixd run inside this app: no root, nothing else to install. About{' '}
          {megabytes(total)} to download.
        </p>
      ) : (
        <p className="phone-note">About {megabytes(total)} to download.</p>
      )}
      <div className="phone-settings-group">
        {offered.map((agent) => (
          <SwitchRow
            key={agent.id}
            icon={AGENT_MARK[agent.id]}
            label={agent.label}
            detail={`About ${agent.megabytes} MB`}
            on={chosen.has(agent.id)}
            turn={(on) => turn(agent.id, on)}
          />
        ))}
      </div>
      {said === null ? null : (
        <p className="phone-problem" role="alert">
          {said}
        </p>
      )}
      <button
        type="button"
        className="phone-primary"
        disabled={busy || (!base && chosen.size === 0)}
        onClick={go}
      >
        {act}
      </button>
    </div>
  )
}
