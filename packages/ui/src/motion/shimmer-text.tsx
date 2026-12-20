/**
 * Text with a bright band sweeping across it on a loop: the "at work" sheen of a running tool, a
 * thought being written, a session whose turn runs. The text stays real text, in the faint ink;
 * over it a window slides across holding the same text in the bright ink (drawn by the sheet from
 * `data-text`, so the page and assistive tools hold the text once), which slides back as far, so
 * the bright letters stay on the faint ones and wrap as they do. Both move by `transform` alone, on the
 * compositor: no paint each frame (TERM-152). Under reduced motion it is drawn plain. The band's
 * width and pace are props; the colours are the theme's ink (`.lx-shimmer` in `styles/motion.css`).
 *
 * Ported from a MIT-licensed component collection (see `packages/ui/NOTICE.md`) and redrawn on
 * the ui's tokens with a CSS animation, so a long transcript runs no script per shimmer.
 */
import type { CSSProperties } from 'react'

export interface ShimmerTextProps {
  /** The words: a string, so the band can draw them again. */
  readonly children: string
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
    // The band's share of the text's width: the spread's bright part with its fades.
    '--lx-shimmer-band': `${Math.min(0.9, (spread * 2.5) / 100)}`,
  } as CSSProperties
  return (
    <span className={className ? `lx-shimmer ${className}` : 'lx-shimmer'} style={style}>
      {children}
      <span className="lx-shimmer-band" aria-hidden="true" data-text={children} />
    </span>
  )
}
