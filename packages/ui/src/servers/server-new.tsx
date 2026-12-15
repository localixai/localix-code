/**
 * Setting up a server on this phone, before the one tap: what it downloads and about how much, the
 * agents to put in it (each its mark, its name and its size, all chosen at first) on one card, and
 * the act at the thumb (Set up). The same part serves the first screen's step, the sheet that adds
 * a server and the agents a server lacks (`only` those, Install). What the shell refuses is said
 * over the act, and the hand feels it. The marks are the host's: the ui names no agent (S21).
 */
import type { PhoneAgent, PhoneCatalog, PhoneServers } from '@localix-code/contracts'
import { useEffect, useState } from 'react'

import { Button } from '../controls/button.tsx'
import { HarnessIcon } from '../controls/harness-icon.tsx'
import { SwitchMark } from '../controls/switch.tsx'
import { PRESS } from '../kit/classes.ts'
import { cn } from '../kit/cn.ts'
import { feelTouch } from '../lib/feel.ts'
import { megabytes } from './server-words.ts'

/** Each agent's own mark as an SVG document, where the host has one. */
export type AgentMarks = { readonly [A in PhoneAgent]?: string }

export interface ServerNewProps {
  readonly servers: PhoneServers
  /** The agents offered; all when absent. */
  readonly only?: readonly PhoneAgent[]
  /** The words of the main button. */
  readonly act: string
  /** Called with the chosen agents; resolves when the shell took them. */
  readonly done: (agents: readonly PhoneAgent[]) => Promise<void>
  /** Whether the base system is part of it (a new server) or only agents (one that exists). */
  readonly base: boolean
  readonly marks?: AgentMarks | undefined
}

/** What the download is, in one sentence over the agents. */
function noteOf(catalog: PhoneCatalog, base: boolean, agentsBytes: number): string {
  const system = base && !catalog.ready ? catalog.base : 0
  const about = `About ${megabytes(system + agentsBytes)} to download.`
  return base ? `Everything runs inside this app. ${about}` : about
}

/** One agent on the card: its mark, its name over its size, and the switch at the end. */
function AgentRow(props: {
  readonly label: string
  readonly megabytes: number
  readonly mark: string | null
  readonly on: boolean
  readonly toggle: () => void
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={props.on}
      className={cn('lx-first-row', PRESS.row)}
      onClick={props.toggle}
    >
      <span className="lx-first-row-mark">
        <HarnessIcon svg={props.mark} name={props.label} size={22} />
      </span>
      <span className="lx-first-row-text">
        <span className="lx-first-row-label">{props.label}</span>
        <span className="lx-first-row-detail">About {props.megabytes} MB</span>
      </span>
      <SwitchMark on={props.on} />
    </button>
  )
}

export function ServerNew({ servers, only, act, done, base, marks }: ServerNewProps) {
  const [catalog, setCatalog] = useState<PhoneCatalog | null>(null)
  const [chosen, setChosen] = useState<ReadonlySet<PhoneAgent>>(new Set(only ?? []))
  const [busy, setBusy] = useState(false)
  const [said, setSaid] = useState<string | null>(null)
  useEffect(() => {
    void servers.catalog().then((got) => {
      setCatalog(got)
      if (only === undefined && got !== null) setChosen(new Set(got.agents.map((a) => a.id)))
    })
  }, [servers, only])
  if (catalog === null) return null
  const offered = catalog.agents.filter((agent) => only === undefined || only.includes(agent.id))
  const agentsBytes = offered
    .filter((agent) => chosen.has(agent.id))
    .reduce((sum, agent) => sum + agent.megabytes * 1_000_000, 0)
  const turn = (id: PhoneAgent) => {
    feelTouch('toggle')
    const next = new Set(chosen)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    setChosen(next)
  }
  const go = () => {
    setBusy(true)
    setSaid(null)
    feelTouch('press')
    done(offered.filter((agent) => chosen.has(agent.id)).map((agent) => agent.id)).catch(
      (error: unknown) => {
        setBusy(false)
        setSaid(error instanceof Error ? error.message : String(error))
        feelTouch('error')
      },
    )
  }
  return (
    <div className="lx-first-new">
      <p className="lx-first-note">{noteOf(catalog, base, agentsBytes)}</p>
      <div className="lx-first-group">
        {offered.map((agent) => (
          <AgentRow
            key={agent.id}
            label={agent.label}
            megabytes={agent.megabytes}
            mark={marks?.[agent.id] ?? null}
            on={chosen.has(agent.id)}
            toggle={() => turn(agent.id)}
          />
        ))}
      </div>
      {said === null ? null : (
        <p className="lx-first-problem" role="alert">
          {said}
        </p>
      )}
      <Button look="ink" block disabled={busy || (!base && chosen.size === 0)} onClick={go}>
        {act}
      </Button>
    </div>
  )
}
