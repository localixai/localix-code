/**
 * Placeholders while something is on its way: bars of the text's height that breathe softly, in
 * the ink's faintest veil. Hidden from screen readers; the screen around says what is loading.
 */
import type { CSSProperties } from 'react'

export function SkeletonBar({
  width,
  height = 10,
}: {
  readonly width: string
  readonly height?: number
}) {
  const style: CSSProperties = { width, height }
  return <span className="lx-skeleton" style={style} aria-hidden="true" />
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
