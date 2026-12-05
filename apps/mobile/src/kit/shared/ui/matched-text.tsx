/**
 * A text with the letters a search matched marked.
 *
 * Taken from Localix Remote's web client (`apps/web/src/shared/ui/matched-text.tsx`), so the phone has Remote's own
 * touch behaviour and look.
 */
import { matchPositions } from '../lib/match-positions.ts'
import { cn } from '../lib/utils.ts'

interface MatchedTextProps {
  /** The whole string shown. */
  text: string
  /** The typed query whose matched characters stand out. */
  query: string
  /**
   * The ranker's own matched indices, when the list ranks with a matcher that reports them:
   * drawn as given, so the highlight is the reason the row ranked. Null or empty draws plain text.
   */
  positions?: ReadonlySet<number> | null
  /** The wrapper when nothing matches (full strength). */
  plainClassName?: string
  /** The wrapper when some characters match (the rest dimmed). */
  dimClassName?: string
  /** Each matched character. */
  matchClassName?: string
}

/**
 * `text` with the characters that match `query` in full strength and the rest dimmed: why a
 * result matched, as "go to file" shows it. Plain text when the query does not match, so it never
 * lights the wrong characters. It only draws; ranking happens elsewhere.
 */
export function MatchedText({
  text,
  query,
  positions,
  plainClassName = 'truncate text-foreground',
  dimClassName = 'truncate text-text-soft',
  matchClassName = 'font-semibold text-foreground',
}: MatchedTextProps) {
  const marks = positions === undefined ? matchPositions(query, text) : positions
  if (!marks?.size) return <span className={plainClassName}>{text}</span>
  return (
    <span className={dimClassName}>
      {text.split('').map((char, at) =>
        marks.has(at) ? (
          <mark key={at} className={cn('bg-transparent', matchClassName)}>
            {char}
          </mark>
        ) : (
          char
        ),
      )}
    </span>
  )
}
