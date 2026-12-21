/**
 * The path a folder browser stands in, each step a press that climbs there: one row that scrolls
 * sideways, kept at its end so the folder it stands in shows, that step marked as where it is.
 * Every folder browser draws its path with it (Open Folder…'s dialog, the sheet's walk); `focus`
 * gives the keys to where it stands as it moves.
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
  readonly focus?: boolean
}) {
  const { at, focus } = props
  const row = useRef<HTMLElement>(null)
  useEffect(() => {
    const node = row.current
    if (!node) return
    node.scrollLeft = node.scrollWidth
    if (focus)
      node.querySelector<HTMLButtonElement>('[aria-current]')?.focus({ preventScroll: true })
  }, [at, focus])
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
