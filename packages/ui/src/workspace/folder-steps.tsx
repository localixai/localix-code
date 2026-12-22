/**
 * The path a folder browser stands in, each step a press that climbs there: one row that scrolls
 * sideways, kept at its end so the folder it stands in shows, that step marked as where it is.
 * Open Folder…'s dialog draws its path with it.
 */
import { useEffect, useRef } from 'react'

export interface WalkFolder {
  readonly name: string
  readonly path: string
}

export function FolderSteps(props: {
  readonly steps: readonly WalkFolder[]
  readonly at: string
  readonly climb: (path: string) => void
}) {
  const { at } = props
  const row = useRef<HTMLElement>(null)
  useEffect(() => {
    const node = row.current
    if (node) node.scrollLeft = node.scrollWidth
  }, [at])
  return (
    <nav ref={row} aria-label="Folder" className="lx-walk-steps lx-across">
      {props.steps.map((step, place) => (
        <button
          key={step.path}
          type="button"
          className="lx-walk-step"
          // A step after the root (`/`, `C:/`) needs no slash of its own before it.
          data-after-root={props.steps[place - 1]?.name.endsWith('/') ? '' : undefined}
          title={step.path}
          aria-current={step.path === at ? 'location' : undefined}
          onClick={() => props.climb(step.path)}
        >
          {step.name}
        </button>
      ))}
    </nav>
  )
}
