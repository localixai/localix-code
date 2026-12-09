/**
 * A path down into something, as one line: Back, then each step from the top down to where the
 * person stands, "localixd › Agents", "Chat › explore", "@ › Git › Commits". Each step above is a
 * button to it and the last one is where they are, bright. Back goes one step up, as Escape does
 * where its owner listens. A path wider than its place scrolls sideways, never cut (`.lx-across`):
 * Back stays, an edge with more past it fades, and the last step is kept in sight.
 *
 * Two sizes, one shape: `head` stands in a layer's head (a panel, a subagent), its Back the
 * ui's icon button; `small` stands in the `@` list's widget, in its quiet style.
 */
import { Fragment, useEffect, useRef } from 'react'
import type { ReactNode } from 'react'

import { Icon } from '../icons/icon.tsx'
import { useEdges } from '../lib/use-edges.ts'
import { IconButton } from './button.tsx'

export interface CrumbStep {
  /** The step's key among its path's. */
  readonly key: string
  readonly label: ReactNode
  /** Goes to this step; null for where the person stands. */
  readonly go: (() => void) | null
  /** Its name for assistive tools, when its label is not words alone. */
  readonly name?: string
}

export interface CrumbPathProps {
  readonly steps: readonly CrumbStep[]
  /** One step up; null on a path with nowhere above (the top of a panel opened on its own). */
  readonly back: (() => void) | null
  /** What Back says, when it says more than Back ("Close usage" on a panel opened alone). */
  readonly backLabel?: string
  /** The path's name for assistive tools. */
  readonly label: string
  readonly size?: 'head' | 'small'
  /** What stands at the end of the line, after the path (a subagent's Previous and Next). */
  readonly end?: ReactNode
}

function Back({ size, back, label }: { size: 'head' | 'small'; back: () => void; label: string }) {
  if (size === 'head') return <IconButton icon="back" label={label} onClick={back} />
  return (
    <button
      type="button"
      className="lx-crumb-back"
      aria-label={label}
      title={`${label} (←)`}
      onClick={back}
    >
      <Icon name="back" size={12} />
    </button>
  )
}

export function CrumbPath(props: CrumbPathProps) {
  const { steps, back, label, end } = props
  const size = props.size ?? 'head'
  const row = useRef<HTMLDivElement>(null)
  const edges = useEdges(row)
  const last = steps.at(-1)?.key
  useEffect(() => {
    const node = row.current
    if (node) node.scrollLeft = node.scrollWidth
  }, [last, steps.length])
  return (
    <nav className="lx-crumbs" data-size={size} aria-label={label}>
      {back ? <Back size={size} back={back} label={props.backLabel ?? 'Back'} /> : null}
      <div
        ref={row}
        className="lx-crumb-row lx-across"
        data-fade-start={edges.start || undefined}
        data-fade-end={edges.end || undefined}
      >
        {steps.map((step, index) => (
          <Fragment key={step.key}>
            {index > 0 ? (
              <span className="lx-crumb-sep" aria-hidden="true">
                ›
              </span>
            ) : null}
            {step.go ? (
              <button type="button" className="lx-crumb" aria-label={step.name} onClick={step.go}>
                {step.label}
              </button>
            ) : (
              <span className="lx-crumb" aria-current="page" aria-label={step.name}>
                {step.label}
              </span>
            )}
          </Fragment>
        ))}
      </div>
      {end}
    </nav>
  )
}
