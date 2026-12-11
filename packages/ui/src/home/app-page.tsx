/**
 * The app's pages, the same wherever they are shown: in the ui's panel over the screen, in a
 * host's sheet (the phone's), or as a tab in a host's own place for them (the web's centre). The
 * plan usage, the agents, and localixd, whose rows open the other two.
 */
import type { ViewState } from '@localix-code/contracts'
import { useEffect } from 'react'

import { useHost } from '../host.tsx'
import type { AppPage } from '../slots.tsx'
import { AgentsPanel } from './agents-panel.tsx'
import { DaemonPanel } from './daemon-panel.tsx'
import { PlanUsageBlock } from './plan-usage.tsx'

/** Each page's title, as its panel's head or its tab says it. */
export const APP_PAGE_TITLE: { readonly [P in AppPage]: string } = {
  usage: 'Usage',
  agents: 'Agents',
  daemon: 'localixd',
}

/**
 * Every harness's plan usage, or the one quiet line of an empty place (the block says which).
 * Opening it asks localixd to read the figures again and each harness which account it uses.
 */
function Usage({ state }: { readonly state: ViewState }) {
  const host = useHost()
  useEffect(() => {
    host.post({ type: 'usage.refresh' })
  }, [host])
  return (
    <PlanUsageBlock
      limits={state.limits}
      harnesses={state.connection.harnesses}
      accounts={state.agents.accounts}
    />
  )
}

/** One page's content; `go` opens another (localixd's ways into the agents and the usage). */
export function AppPageBody(props: {
  readonly page: AppPage
  readonly state: ViewState
  readonly go: (page: AppPage) => void
}) {
  const { page, state, go } = props
  if (page === 'usage') return <Usage state={state} />
  if (page === 'agents') return <AgentsPanel state={state} />
  return <DaemonPanel state={state} showAgents={() => go('agents')} showUsage={() => go('usage')} />
}
