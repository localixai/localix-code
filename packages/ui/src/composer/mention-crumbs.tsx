/**
 * The `@` list's path when it is below the top, in the suggest widget's quiet style: a back
 * arrow, then "@ › Git › Commits", each step a button back to its level, the last one bright.
 */
import type { Crumb } from '@localix-code/contracts'
import { Fragment } from 'react'

import { Icon } from '../icons/icon.tsx'

export interface MentionCrumbsProps {
  readonly crumbs: readonly Crumb[]
  readonly jump: (scope: string | null) => void
}

export function MentionCrumbs({ crumbs, jump }: MentionCrumbsProps) {
  if (crumbs.length === 0) return null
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
    </nav>
  )
}
