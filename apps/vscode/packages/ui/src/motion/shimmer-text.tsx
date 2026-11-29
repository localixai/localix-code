/**
 * Text with a bright band sweeping across it on a loop: the "at work" sheen of a running tool, a
 * thought being written, a session whose turn runs. The text stays real text; under reduced
 * motion it is drawn plain in the faint ink. The band's width and pace are props; the colours are
 * the theme's ink (`.lx-shimmer` in `styles/motion.css`).
 *
 * Ported from a MIT-licensed component collection (see `packages/ui/NOTICE.md`) and redrawn on
 * the ui's tokens with a CSS animation, so a long transcript runs no script per shimmer.
 */
import type { CSSProperties, ReactNode } from 'react'

export interface ShimmerTextProps {
  readonly children: ReactNode
  /** Seconds per sweep. */
  readonly duration?: number
  /** The bright band's width, as a percent of the text. */
  readonly spread?: number
  readonly className?: string
}

export function ShimmerText({
  children,
  duration = 1.8,
  spread = 18,
  className,
}: ShimmerTextProps) {
  const style = {
    '--lx-shimmer-duration': `${duration}s`,
    '--lx-shimmer-from': `${50 - spread / 2}%`,
    '--lx-shimmer-to': `${50 + spread / 2}%`,
  } as CSSProperties
  return (
    <span className={className ? `lx-shimmer ${className}` : 'lx-shimmer'} style={style}>
      {children}
    </span>
  )
}
