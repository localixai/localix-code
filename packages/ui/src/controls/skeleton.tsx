/**
 * Placeholders while something is on its way: bars of the text's height that breathe softly, in
 * the ink's faintest veil, each where the thing it waits for will stand (`docs/ui.md`, Waiting:
 * structure first). Hidden from screen readers; the screen around says what is loading.
 */
import type { CSSProperties } from 'react'
import { useState } from 'react'

export function SkeletonBar({
  width,
  height = 10,
  round = false,
}: {
  readonly width: string
  readonly height?: number
  /** A picture's place (an account's): a circle, not a bar. */
  readonly round?: boolean
}) {
  const style: CSSProperties = { width, height }
  return (
    <span
      className="lx-skeleton"
      data-round={round || undefined}
      style={style}
      aria-hidden="true"
    />
  )
}

/** The class for what takes a skeleton's place: where a skeleton stood at the first paint, the
 *  content fades in in its box (`lx-arrive`); content here at once is drawn at once. */
export function useArrives(waiting: boolean): string | undefined {
  const [waited] = useState(waiting)
  return waited && !waiting ? 'lx-arrive' : undefined
}

/** A list of rows' worth of bars: a title and, where the rows it stands for have two lines, a
 *  quieter second line each. One line stands at the height of the row it waits for, so the list
 *  does not move as the rows come. */
export function SkeletonRows({
  count = 5,
  lines = 2,
}: {
  readonly count?: number
  readonly lines?: 1 | 2
}) {
  const widths = ['72%', '54%', '64%', '46%', '58%', '68%']
  return (
    <div className="lx-skeleton-rows" data-lines={lines} aria-hidden="true">
      {Array.from({ length: count }, (_, index) => (
        <div className="lx-skeleton-row" key={index} style={{ animationDelay: `${index * 80}ms` }}>
          <SkeletonBar width={widths[index % widths.length] ?? '60%'} height={11} />
          {lines === 2 ? <SkeletonBar width="34%" height={8} /> : null}
        </div>
      ))}
    </div>
  )
}
