//! Real session usage and a way back to the shell, without taking a row from the terminal.
import React from 'react'
import { Icon } from './primitives'
import { UsageButton } from './usage'
import { Harness } from './settings'

type Context = { size?: number; used?: number }
type Totals = Record<string, number>
type Agent = { id: string; name?: string; icon?: string }
export type Usage = { state: string; stale?: boolean; windows: {
  id: string; label: string; usedPercent: number; resetsAt?: string
}[] }

export function StatusBar({ context, totals, usage, agent, model, refresh, terminal }: {
  context?: Context | null; totals?: Totals | null; terminal: () => void
  usage?: Usage; agent?: Agent; model?: React.ReactNode; refresh: () => Promise<void>
}) {
  const [reading, setReading] = React.useState(false)
  return <footer aria-label="Session status" className="chat-footer tw:flex tw:shrink-0 tw:items-center">
    {agent && <span className="usage-agent" title={agent.name || agent.id} aria-label={agent.name || agent.id}
      role="img"><Harness svg={agent.icon} /></span>}
    {model}
    <UsageButton context={context} totals={totals} usage={usage} />
    {usage?.state === 'ok' && <button type="button" className="btn plain ico usage-refresh"
      aria-label="Refresh Usage" title="Refresh Usage" disabled={reading} onClick={() => {
        setReading(true)
        void refresh().finally(() => setReading(false))
      }}><Icon name="retry" /></button>}
    <button type="button" className="btn plain terminal-jump tw:ml-auto" onClick={terminal}>
      <Icon name="terminal" /> <span>Terminal</span>
    </button>
  </footer>
}
