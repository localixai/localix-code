/**
 * The first screen's picture: a phone drawn in one line, and in it three rows, one per agent,
 * that appear in turn and then write by turns, as agents at work. Line and theme colour only;
 * with Reduce Motion it stands still in its last frame. Decorative: the words beside it say it.
 */
const ROWS = [34, 56, 78] as const

export function SetupHero() {
  return (
    <svg className="setup-hero" viewBox="0 0 160 120" width={224} height={168} aria-hidden="true">
      <rect
        className="setup-hero-body"
        x={52}
        y={4}
        width={56}
        height={112}
        rx={12}
        pathLength={1}
      />
      <line className="setup-hero-speaker" x1={74} x2={86} y1={12} y2={12} />
      {ROWS.map((y, index) => (
        <g key={y} className="setup-hero-row" style={{ ['--row' as string]: index }}>
          <rect x={61} y={y} width={10} height={10} rx={3} />
          <line className="setup-hero-line" x1={77} x2={99} y1={y + 5} y2={y + 5} />
        </g>
      ))}
    </svg>
  )
}
