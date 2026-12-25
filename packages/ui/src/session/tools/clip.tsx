/**
 * A long text of a call kept short: `Clip` holds its parts (a command, what it printed), each cut
 * to a few lines of its own with the cut edge fading, and one button under them that shows all of it
 * and folds it back. Nothing scrolls inside the chat until the whole is asked for; then a part is at
 * most most of the screen tall and scrolls in itself. Measured, not counted: a line that wraps on a
 * phone takes the room it takes.
 */
import type { CSSProperties, ReactNode } from 'react'
import { createContext, useCallback, useContext, useLayoutEffect, useRef, useState } from 'react'

import { useShowAll } from '../activity/activity-context.tsx'

interface Clipping {
  readonly all: boolean
  /** A part says whether it is longer than its lines. */
  readonly tell: (part: string, over: boolean) => void
}

const ClipContext = createContext<Clipping>({ all: false, tell: () => undefined })

const NONE: ReadonlySet<string> = new Set()

export function Clip(props: {
  /** The body's key, for remembering that it shows whole. */
  readonly id: string
  /** What the button shows: "Show all 214 lines". */
  readonly label?: string
  readonly children: ReactNode
}) {
  const [all, showAll] = useShowAll(props.id)
  const [over, setOver] = useState(NONE)
  const tell = useCallback((part: string, long: boolean) => {
    setOver((now) => {
      if (now.has(part) === long) return now
      const next = new Set(now)
      if (long) next.add(part)
      else next.delete(part)
      return next
    })
  }, [])
  return (
    <div className="lx-clip">
      <ClipContext value={{ all, tell }}>{props.children}</ClipContext>
      {over.size > 0 ? (
        <button
          type="button"
          className="lx-link-button lx-more"
          aria-expanded={all}
          onClick={() => showAll(!all)}
        >
          {all ? 'Show less' : (props.label ?? 'Show all')}
        </button>
      ) : null}
    </div>
  )
}

export function ClipPart(props: {
  /** Its name among the parts of one `Clip`. */
  readonly name: string
  /** How many lines of its own type it keeps to. */
  readonly lines: number
  /** The side that stays in sight: what printed last, or what is said first. */
  readonly keep?: 'start' | 'end'
  readonly children: ReactNode
}) {
  const { name, lines, keep = 'start', children } = props
  const { all, tell } = useContext(ClipContext)
  const box = useRef<HTMLDivElement>(null)
  const inner = useRef<HTMLDivElement>(null)
  const [over, setOver] = useState(false)
  useLayoutEffect(() => {
    const [outside, inside] = [box.current, inner.current]
    if (!outside || !inside) return undefined
    const measure = () => {
      const line = Number.parseFloat(getComputedStyle(outside).lineHeight)
      // A line of slack: a button to show one line more is longer than the line.
      const long = inside.offsetHeight > (lines + 1) * line
      setOver(long)
      tell(name, long)
    }
    measure()
    const sizes = new ResizeObserver(measure)
    sizes.observe(inside)
    return () => sizes.disconnect()
  }, [lines, name, tell])
  // Shown whole, what is still being printed is followed as it comes.
  useLayoutEffect(() => {
    if (all && keep === 'end' && box.current) box.current.scrollTop = box.current.scrollHeight
  }, [all, keep, children])
  return (
    <div
      ref={box}
      className="lx-clip-part"
      data-keep={keep}
      data-cut={over && !all ? '' : undefined}
      data-whole={over && all ? '' : undefined}
      style={{ '--lx-clip-lines': lines } as CSSProperties}
      // A box that scrolls is reached by the keys, as the arrows scroll it.
      tabIndex={over && all ? 0 : undefined}
    >
      <div ref={inner} className="lx-clip-inner">
        {children}
      </div>
    </div>
  )
}
