/**
 * A sheet that takes the size of what it holds goes to its new size smoothly when what it holds
 * changes (a stage of a sign-in after another, a line that comes and goes), rather than jump: its
 * height follows the content's, measured as it changes, with a short ease. The first size is
 * taken as it is; with Reduce Motion the height changes at once.
 */
import { useLayoutEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'

export function SettlingHeight({ children }: { readonly children: ReactNode }) {
  const inner = useRef<HTMLDivElement>(null)
  const [height, setHeight] = useState<number | null>(null)
  useLayoutEffect(() => {
    const node = inner.current
    if (!node) return undefined
    const measure = () => setHeight(node.offsetHeight)
    measure()
    const sizes = new ResizeObserver(measure)
    sizes.observe(node)
    return () => sizes.disconnect()
  }, [])
  return (
    <div
      className="phone-settling"
      style={height === null ? undefined : { height }}
      data-measured={height === null ? undefined : ''}
    >
      <div ref={inner}>{children}</div>
    </div>
  )
}
