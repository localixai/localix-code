//! The search's list, as the window's menus are drawn: a section heading per type, then rows of
//! a picture, a name (what matched in bold), a quieter line of what it is, and on the right its
//! keys as a menu shows them. The row in use is the pick: a key glides it from row to row, the
//! pointer puts it under itself at once; rows rise into place as the list changes. Pointing at a
//! row scrolls nothing.
//!
//! What it costs: a row is drawn again only when it or its being the pick changes (`memo`, the
//! callbacks stable), and the pick is one element moved to the measured place of the row in use,
//! so pointing along the list measures one row, never the whole list's layout.
import React, { memo, useLayoutEffect, useRef, useState } from 'react'
import { m, useReducedMotion } from 'motion/react'
import type { Entry, Found } from './entries'
import { GLIDE, Glyph, Marked, type Pictures, POP } from './parts'
import type { Section } from './sections'

export interface Listing {
  readonly at: number
  /** Both stay the same function for the life of the list, so a row is not drawn again for them. */
  readonly point: (index: number) => void
  readonly choose: (entry: Entry) => void
  readonly pictures: Pictures
  /** Whether the pick last moved under the pointer, not by a key. */
  readonly pointed: () => boolean
}

const WORD = { Sessions: 'Session', Commands: 'Command', Projects: 'Project' } as const

interface RowProps {
  entry: Entry
  index: number
  on: boolean
  still: boolean
  top: boolean
  point: (index: number) => void
  choose: (entry: Entry) => void
  pictures: Pictures
}

const Row = memo(function Row({ entry, index, on, still, top, point, choose, pictures }: RowProps) {
  const ranges = 'ranges' in entry ? (entry as Found).ranges : []
  return (
    <m.div
      id={`sx-${index}`}
      role="option"
      aria-selected={on}
      className="sx-row"
      data-on={on ? '' : undefined}
      initial={still ? false : { opacity: 0, y: 4 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.22, ease: GLIDE, delay: still ? 0 : Math.min(index, 10) * 0.018 }}
      onPointerMove={() => {
        if (!on) point(index)
      }}
      onPointerDown={(event) => event.preventDefault()}
      onClick={() => choose(entry)}
    >
      <Glyph look={entry.look} pictures={pictures} />
      <span className="sx-title">
        <Marked text={entry.title} ranges={ranges} />
      </span>
      {(entry.waits || entry.detail) && (
        <span className="sx-detail">{entry.waits || entry.detail}</span>
      )}
      {entry.waits && <span className="sx-waits" aria-label="Waits for you" />}
      <span className="sx-end">{top ? WORD[entry.scope] : entry.keys || ''}</span>
    </m.div>
  )
})

interface Place {
  top: number
  height: number
}

/** The pick: one fill under the rows, moved to the row in use. It jumps to its first place; a key
 *  glides it and keeps its row in view. Under the pointer it stands where pointed at once and
 *  scrolls nothing, as a menu's highlight does: a glide would trail the pointer, and a scroll
 *  would move another row under it. */
function Pick({
  at,
  still,
  version,
  pointed,
}: {
  at: number
  still: boolean
  version: unknown
  pointed: () => boolean
}) {
  const [place, setPlace] = useState<Place | null>(null)
  const [jump, setJump] = useState(false)
  const shown = useRef(false)
  useLayoutEffect(() => {
    // By its id: a child's layout effect runs before its parent's ref is set, so on the list's
    // first draw no ref of the list's would hold it yet. Its offset is from the rows' holder.
    const row = document.getElementById(`sx-${at}`)
    if (!row) {
      setPlace(null)
      shown.current = false
      return
    }
    const byPointer = pointed()
    setJump(byPointer)
    setPlace({ top: row.offsetTop, height: row.offsetHeight })
    if (!byPointer) row.scrollIntoView({ block: 'nearest' })
  }, [at, version, pointed])
  const first = !shown.current
  if (place) shown.current = true
  if (!place) return null
  return (
    <m.div
      className="sx-pick"
      aria-hidden="true"
      initial={false}
      animate={{ y: place.top, height: place.height }}
      transition={still || first || jump ? { duration: 0 } : POP}
    />
  )
}

export function List({ laid, listing }: { laid: readonly Section[]; listing: Listing }) {
  const still = useReducedMotion() ?? false
  let index = 0
  return (
    <div className="sx-rows">
      <Pick at={listing.at} still={still} version={laid} pointed={listing.pointed} />
      {laid.map((section) => (
        <div key={section.title} role="group" aria-label={section.title}>
          <div className="sx-head-row" aria-hidden="true">
            {section.title}
          </div>
          {section.entries.map((entry) => {
            const at = index++
            return (
              <Row
                key={entry.id}
                entry={entry}
                index={at}
                on={listing.at === at}
                still={still}
                top={section.title === 'Top Hit'}
                point={listing.point}
                choose={listing.choose}
                pictures={listing.pictures}
              />
            )
          })}
        </div>
      ))}
    </div>
  )
}
