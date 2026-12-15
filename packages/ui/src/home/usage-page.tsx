/**
 * The plans' usage as a page: every harness's figures, read again as it opens.
 */
import type { ViewState } from '@localix-code/contracts'
import { useEffect } from 'react'

import { useHost } from '../host.tsx'
import { PlanUsageBlock } from './plan-usage.tsx'

/**
 * Every harness's plan usage, or the one quiet line of an empty place (the block says which).
 * Opening it asks localixd to read the figures again and each harness which account it uses.
 */
export function Usage({ state }: { readonly state: ViewState }) {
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
