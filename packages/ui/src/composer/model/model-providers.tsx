/**
 * The chosen agent's providers over its models: All first where there are several, then each
 * provider with how many models it offers, and Add where the agent takes one more, as chips in one row scrolled sideways, for an agent that groups its models by
 * provider (Localix CLI, OpenCode). A click shows that provider's models alone; All shows every
 * one again. The row is the composer's (`.lx-chip-row`): no scrollbar, a vertical wheel scrolls it,
 * an edge with more past it fades; the chosen chip is kept in sight. The keys stay on the search
 * field and the list, so the row is no stop of Tab, which a browser makes of what scrolls.
 */
import { useEffect, useRef } from 'react'

import { showAcross } from '../../lib/scroll-own.ts'
import { useEdges } from '../../lib/use-edges.ts'

import { Icon } from '../../icons/icon.tsx'
import type { ProviderCount } from './model-rows.ts'

export interface ProvidersProps {
  readonly providers: readonly ProviderCount[]
  /** The provider shown alone, or none for all of them. */
  readonly provider: string | null
  readonly select: (name: string | null) => void
  /** Signs the agent in to one more provider; none where it takes no other. */
  readonly add?: (() => void) | undefined
}

function Chip(props: {
  readonly name: string | null
  readonly count: number
  readonly on: boolean
  readonly select: (name: string | null) => void
}) {
  const { name, count, on, select } = props
  const self = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    const strip = self.current?.parentElement
    if (on && self.current && strip) showAcross(strip, self.current, 'nearest')
  }, [on])
  return (
    <button
      ref={self}
      type="button"
      tabIndex={-1}
      className="lx-model-provider"
      aria-pressed={on}
      onMouseDown={(event) => event.preventDefault()}
      onClick={() => select(name)}
    >
      <span className="lx-model-provider-name">{name ?? 'All'}</span>
      <span className="lx-model-provider-count">{count}</span>
    </button>
  )
}

/** The row itself, drawn only with providers to show, so its edges are measured from its start. */
function Row({ providers, provider, select, add }: ProvidersProps) {
  const several = providers.length > 1
  const row = useRef<HTMLDivElement>(null)
  const edges = useEdges(row)
  const all = providers.reduce((sum, each) => sum + each.count, 0)
  return (
    <div
      ref={row}
      className="lx-chip-row lx-model-providers"
      role="group"
      aria-label="Providers"
      tabIndex={-1}
      data-fade-start={edges.start ? '' : undefined}
      data-fade-end={edges.end ? '' : undefined}
    >
      {several ? <Chip name={null} count={all} on={provider === null} select={select} /> : null}
      {providers.map((each) => (
        <Chip
          key={each.name}
          name={each.name}
          count={each.count}
          on={!several || provider === each.name}
          select={select}
        />
      ))}
      {add ? (
        <button
          type="button"
          tabIndex={-1}
          className="lx-model-provider"
          onMouseDown={(event) => event.preventDefault()}
          onClick={add}
        >
          <Icon name="plus" size={14} />
          <span className="lx-model-provider-name">Add Provider</span>
        </button>
      ) : null}
    </div>
  )
}

export function ModelProviders(props: ProvidersProps) {
  return props.providers.length === 0 ? null : <Row {...props} />
}
