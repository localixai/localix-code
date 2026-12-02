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

/** A list of rows' worth of bars: a title and a quieter second line each. */
export function SkeletonRows({ count = 5 }: { readonly count?: number }) {
  const widths = ['72%', '54%', '64%', '46%', '58%', '68%']
  return (
    <div className="lx-skeleton-rows" aria-hidden="true">
      {Array.from({ length: count }, (_, index) => (
        <div className="lx-skeleton-row" key={index} style={{ animationDelay: `${index * 80}ms` }}>
          <SkeletonBar width={widths[index % widths.length] ?? '60%'} height={11} />
          <SkeletonBar width="34%" height={8} />
        </div>
      ))}
    </div>
  )
}
