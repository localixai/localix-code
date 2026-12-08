/**
 * The first screen's picture: a browser window drawn in one line, a page on its left and the
 * chat's panel on its right, where three rows, one per agent, appear in turn and then write by
 * turns, as agents at work beside the page. Line and theme colour only; with Reduce Motion it
 * stands still in its last frame. Decorative: the words under it say it.
 */
const ROWS = [38, 56, 74] as const
const PAGE = [40, 50, 60, 70] as const

export function Hero() {
  return (
    <svg className="su-hero" viewBox="0 0 200 120" width={240} height={144} aria-hidden="true">
      <rect className="su-hero-frame" x={8} y={6} width={184} height={108} rx={10} pathLength={1} />
      <line className="su-hero-faint" x1={8} x2={192} y1={22} y2={22} />
      {[18, 25, 32].map((x) => (
        <circle key={x} className="su-hero-faint-dot" cx={x} cy={14} r={2} />
      ))}
      {PAGE.map((y, index) => (
        <line
          key={y}
          className="su-hero-page"
          x1={20}
          x2={index === PAGE.length - 1 ? 80 : 108}
          y1={y}
          y2={y}
        />
      ))}
      <line className="su-hero-faint" x1={124} x2={124} y1={22} y2={114} />
      {ROWS.map((y, index) => (
        <g key={y} className="su-hero-row" style={{ ['--row' as string]: index }}>
          <rect x={133} y={y} width={9} height={9} rx={3} />
          <line className="su-hero-line" x1={148} x2={180} y1={y + 4.5} y2={y + 4.5} />
        </g>
      ))}
      <rect className="su-hero-composer" x={133} y={94} width={47} height={11} rx={4} />
    </svg>
  )
}
