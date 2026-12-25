/**
 * Text with a bright band sweeping across it on a loop: the "at work" sheen of a running tool, a
 * thought being written, a session whose turn runs. The text stays real text, in the faint ink;
 * over it a window slides across holding the same text in the bright ink (drawn by the sheet from
 * `data-text`, so the page and assistive tools hold the text once), which slides back as far, so
 * the bright letters stay on the faint ones and wrap as they do. Both move by `transform` alone, on the
 * compositor: no paint each frame (TERM-152). Under reduced motion it is drawn plain. The band's
 * width, its pace and its colours (the theme's ink) are the sheet's (`.lx-shimmer` in
 * `styles/motion.css`).
 *
 * Ported from a MIT-licensed component collection (see `packages/ui/NOTICE.md`) and redrawn on
 * the ui's tokens with a CSS animation, so a long transcript runs no script per shimmer.
 */
export interface ShimmerTextProps {
  /** The words: a string, so the band can draw them again; ones that stand for a while, as each
   *  change begins the sweep again (a count that runs is plain text). */
  readonly children: string
  readonly className?: string
}

export function ShimmerText({ children, className }: ShimmerTextProps) {
  return (
    <span className={className ? `lx-shimmer ${className}` : 'lx-shimmer'}>
      {children}
      {/* Made anew with other words: WebKit keeps a running animation's distances from the width it
          began with, and the bright letters would slide off the faint ones. */}
      <span key={children} className="lx-shimmer-band" aria-hidden="true" data-text={children} />
    </span>
  )
}
