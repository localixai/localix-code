/**
 * A chain's steps, drawn where they are looked at. A chain may hold thousands of calls, and a page with a line for each pays for
 * all of them: as they unfold, and then on every word the agent writes, since the browser lays the chat out anew. So the steps
 * stand in parts, and a part far from the view is one box of its height with the lines' traces in it: the chat is as long, and
 * scrolls, as if every step were there. A part the person has used stays drawn, so nothing they opened, marked or stand on is lost, and one drawn above
 * the view leaves what they read where it is. While words are looked for in the chat every part is drawn: Find reads the page.
 */
import type { CSSProperties, ReactNode, RefObject } from 'react'
import { memo, use, useEffect, useLayoutEffect, useRef, useState } from 'react'

import type { Step } from '../../lib/rows.ts'
import { sameStep } from '../../lib/rows.ts'
import { RowsSearched } from '../row-window.ts'

/** How many steps a part has: so few that drawing it never holds up a scroll. */
const PART = 20
/** The parts drawn from the start and for good: what stands under the line that unfolds them. */
const FIRST = 3
/** How near the view a part is drawn: before a fast scroll comes to it. */
const NEAR = '1000px 0px'

/** What the part scrolls in: the chat, or a subagent's own over it. */
const viewOf = (part: Element): Element | null => part.closest('.lx-scroller, .lx-layer-body')

/** Whether the person has the focus in `part`, or words of it marked. */
function isHeld(part: Element): boolean {
  const { activeElement } = document
  const marked = document.getSelection()
  return (
    part.contains(activeElement) ||
    (marked !== null && !marked.isCollapsed && marked.containsNode(part, true))
  )
}

/** Where a part is to the view, with its height then and how many steps it had. */
interface Place {
  readonly isNear: boolean
  readonly height: number
  readonly steps: number
}

/** Follows where a part is to the view; for Find, every part is near it. */
function usePlace(
  box: RefObject<HTMLOListElement | null>,
  steps: number,
  { isFirst, isNew }: Pick<PartProps, 'isFirst' | 'isNew'>,
): Place {
  const [place, setPlace] = useState<Place>({ isNear: isFirst || isNew, height: 0, steps: 0 })
  const isSearched = use(RowsSearched)
  if (isSearched && !place.isNear) setPlace({ isNear: true, height: 0, steps: 0 })
  const count = useRef(steps)
  count.current = steps
  const isUsed = useRef(false)
  // One that came while its chat was in a pane that is not shown has not been anywhere yet.
  const isUnseen = useRef(isNew)
  useEffect(() => {
    const part = box.current
    if (part === null || isFirst) return undefined
    const pressed = () => {
      isUsed.current = true
    }
    part.addEventListener('click', pressed, { capture: true, once: true })
    return () => part.removeEventListener('click', pressed, { capture: true })
  }, [box, isFirst])
  useEffect(() => {
    const part = box.current
    // Followed anew once nothing is looked for: the browser tells of a part as that begins, and then only as it comes or goes.
    if (part === null || isFirst || isSearched) return undefined
    const observer = new IntersectionObserver(
      (entries) => {
        const isNear = entries.at(-1)?.isIntersecting === true
        const { height } = part.getBoundingClientRect()
        // With no height the chat is in a pane that is not shown: nothing of it is anywhere, and what was drawn stands.
        if (height === 0 && !isUnseen.current) return
        isUnseen.current = false
        if (!isNear && (isUsed.current || isHeld(part))) return
        setPlace((was) =>
          was.isNear === isNear ? was : { isNear, height, steps: height === 0 ? 0 : count.current },
        )
      },
      { root: viewOf(part), rootMargin: NEAR },
    )
    observer.observe(part)
    return () => observer.disconnect()
  }, [box, isFirst, isSearched])
  return place
}

/** The box of a part that is not drawn: as tall as it was, or as its closed lines will be. */
const boxOf = ({ height, steps: had }: Place, steps: number): CSSProperties => ({
  blockSize: `calc(${height}px + ${steps - had} * var(--lx-step-line))`,
})

interface PartProps {
  readonly steps: readonly Step[]
  readonly isFirst: boolean
  /** Begun by a call that came while the list was there: seen at once by one who follows it. */
  readonly isNew: boolean
  readonly draw: (step: Step) => ReactNode
}

const samePart = (one: PartProps, other: PartProps): boolean =>
  one.draw === other.draw &&
  one.steps.length === other.steps.length &&
  one.steps.every((step, at) => {
    const twin = other.steps[at]
    return twin !== undefined && sameStep(step, twin)
  })

const StepPart = memo(function StepPart({ steps, isFirst, isNew, draw }: PartProps) {
  const box = useRef<HTMLOListElement>(null)
  const place = usePlace(box, steps.length, { isFirst, isNew })
  const { isNear, height } = place
  // A failed call opens by itself, so a part may turn out taller than its box.
  useLayoutEffect(() => {
    const part = box.current
    const view = part === null ? null : viewOf(part)
    if (part === null || view === null || !isNear || height === 0) return
    const { top, height: now } = part.getBoundingClientRect()
    // To put a scroll where it is would stop one that goes on by itself.
    if (now !== height && top + height <= view.getBoundingClientRect().top)
      view.scrollTop += now - height
  }, [isNear, height])
  return (
    <ol
      ref={box}
      className="lx-steps"
      data-away={isNear ? undefined : ''}
      style={isNear ? undefined : boxOf(place, steps.length)}
    >
      {isNear ? steps.map((step) => <li key={idOf(step)}>{draw(step)}</li>) : null}
    </ol>
  )
}, samePart)

const idOf = (step: Step): string => ('tool' in step ? step.tool.id : step.thought.id)

/** `draw` is one function for all the time the list is there: a part is drawn anew with another. */
export function StepList(props: {
  readonly label: string
  readonly steps: readonly Step[]
  readonly draw: (step: Step) => ReactNode
}) {
  const { label, steps, draw } = props
  const count = Math.ceil(steps.length / PART)
  const [had] = useState(count)
  return (
    <div className="lx-step-list" role="group" aria-label={label}>
      {Array.from({ length: count }, (_, at) => (
        // A chain only grows at its end, so a part is told by its place.
        // oxlint-disable-next-line react/no-array-index-key
        <StepPart
          key={at}
          steps={steps.slice(at * PART, (at + 1) * PART)}
          isFirst={at < FIRST}
          isNew={at >= had}
          draw={draw}
        />
      ))}
    </div>
  )
}
