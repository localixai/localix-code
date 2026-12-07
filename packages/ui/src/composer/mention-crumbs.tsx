/**
 * The `@` list's path when it is below the top, in the suggest widget's quiet style: a back
 * arrow, then "@ › Git › Commits", each step a button back to its level, the last one bright.
 * A path wider than the widget scrolls sideways, never cut: the back arrow stays, an edge with
 * more past it fades, and the last step is kept in sight.
 */
import type { Crumb } from '@localix-code/contracts'
import { Fragment, useEffect, useRef } from 'react'

import { Icon } from '../icons/icon.tsx'
import { useEdges } from '../lib/use-edges.ts'

export interface MentionCrumbsProps {
  readonly crumbs: readonly Crumb[]
  readonly jump: (scope: string | null) => void
}

export function MentionCrumbs(props: MentionCrumbsProps) {
  // The row is measured from when it is drawn, so it is drawn only with a path to show.
  return props.crumbs.length === 0 ? null : <Path {...props} />
}

function Path({ crumbs, jump }: MentionCrumbsProps) {
  const row = useRef<HTMLDivElement>(null)
  const edges = useEdges(row)
  const last = crumbs.at(-1)?.scope
  useEffect(() => {
    const node = row.current
    if (node) node.scrollLeft = node.scrollWidth
  }, [last, crumbs.length])
  const back = crumbs.at(-2)?.scope ?? null
  return (
    <nav className="lx-sw-crumbs" aria-label="Context level">
      <button
        type="button"
        className="lx-sw-back"
        aria-label="Back"
        title="Back (←)"
        onClick={() => jump(back)}
      >
        <Icon name="back" size={12} />
      </button>
      <div
        ref={row}
        className="lx-sw-crumb-row lx-across"
        data-fade-start={edges.start || undefined}
        data-fade-end={edges.end || undefined}
      >
        <button type="button" className="lx-sw-crumb" onClick={() => jump(null)}>
          @
        </button>
        {crumbs.map((crumb, index) => (
          <Fragment key={crumb.scope ?? index}>
            <span className="lx-sw-crumb-sep" aria-hidden="true">
              ›
            </span>
            <button
              type="button"
              className="lx-sw-crumb"
              aria-current={index === crumbs.length - 1 ? 'location' : undefined}
              onClick={() => jump(crumb.scope)}
            >
              {crumb.label}
            </button>
          </Fragment>
        ))}
      </div>
    </nav>
  )
}
