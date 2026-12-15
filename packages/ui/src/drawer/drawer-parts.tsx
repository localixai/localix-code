/**
 * The phone drawer's own parts, one for every host that shows it: the foot that floats over its
 * pages: the one primary action at the left, its glyph alone (its name its
 * tooltip), a capsule of the drawer's other actions at the right, Search first and the host's
 * own last (the account's picture); Search turns the foot into a field that narrows the chats,
 * with a button to stop. The drawer's grid (`drawer.css`): marks 24px in, words 60px in. Each
 * glyph is its host's, drawn from the icons the rest of that host draws.
 */
import type { ReactNode } from 'react'
import { useEffect, useRef } from 'react'

/** One of the capsule's actions: a glyph whose words are its name. */
export interface FootAction {
  readonly label: string
  readonly glyph: ReactNode
  readonly run: () => void
}

export interface DrawerFootProps {
  /** The search's words, or null while not searching. */
  readonly query: string | null
  readonly setQuery: (query: string | null) => void
  /** The primary action: a new chat or work session. */
  readonly start: FootAction
  /** The glyphs of Search and of its Stop. */
  readonly glyphs: { readonly search: ReactNode; readonly stop: ReactNode }
  /** What the search narrows, in the field's words: "Search chats". */
  readonly searchLabel: string
  /** The capsule's actions after Search. */
  readonly actions: readonly FootAction[]
  /** What the host puts at the capsule's end, a control of its own (the account's picture). */
  readonly end?: ReactNode
}

function SearchFoot(props: DrawerFootProps & { readonly query: string }) {
  const { query, setQuery } = props
  const field = useRef<HTMLInputElement>(null)
  useEffect(() => field.current?.focus(), [])
  return (
    <div className="lx-nav-foot">
      <label className="lx-nav-capsule lx-nav-search">
        {props.glyphs.search}
        <input
          ref={field}
          type="search"
          value={query}
          placeholder={props.searchLabel}
          aria-label={props.searchLabel}
          spellCheck={false}
          onChange={(event) => setQuery(event.target.value)}
        />
      </label>
      <button
        type="button"
        aria-label="Stop Searching"
        className="lx-nav-capsule lx-nav-round"
        onClick={() => setQuery(null)}
      >
        {props.glyphs.stop}
      </button>
    </div>
  )
}

/** The drawer's foot: the primary action and the capsule, or the search field while searching. */
export function DrawerFoot(props: DrawerFootProps) {
  if (props.query !== null) return <SearchFoot key="search" {...props} query={props.query} />
  return (
    <div key="actions" className="lx-nav-foot">
      <button
        type="button"
        className="lx-nav-new"
        aria-label={props.start.label}
        title={props.start.label}
        onClick={props.start.run}
      >
        {props.start.glyph}
      </button>
      <div className="lx-nav-capsule">
        <button
          type="button"
          aria-label={props.searchLabel}
          title={props.searchLabel}
          onClick={() => props.setQuery('')}
        >
          {props.glyphs.search}
        </button>
        {props.actions.map((action) => (
          <button
            key={action.label}
            type="button"
            aria-label={action.label}
            title={action.label}
            onClick={action.run}
          >
            {action.glyph}
          </button>
        ))}
        {props.end}
      </div>
    </div>
  )
}
