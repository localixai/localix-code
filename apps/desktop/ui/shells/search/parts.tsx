//! The pieces the window's search draws with: an entry's picture (the strip's own glyphs and file
//! pictures, given by the page as nodes), the matched letters in bold, and a count
//! that rolls. Motion is the lab's (springs as Remote and the VS Code client have them); each
//! piece holds still under Reduce Motion.
import React, { useLayoutEffect, useRef } from 'react'
import { AnimatePresence, m, useReducedMotion } from 'motion/react'
import type { Look } from './entries'
import type { Range } from '@localix-code/view/search'

export const GLIDE = [0.22, 1, 0.36, 1] as const
export const POP = { type: 'spring', stiffness: 520, damping: 30 } as const
/** The list's height following what it holds. */
export const SOFT = { type: 'spring', stiffness: 340, damping: 34 } as const

/** What the strip page lends the search: its pictures, as it draws them in the side. */
export interface Pictures {
  look(look: Look): Node
}

/** An entry's picture, drawn by the strip's own code so it matches the side row for row. */
export function Glyph({ look, pictures }: { look: Look; pictures: Pictures }) {
  const holder = useRef<HTMLSpanElement>(null)
  const said = JSON.stringify(look)
  useLayoutEffect(() => {
    holder.current?.replaceChildren(pictures.look(look))
    // `said` stands for `look`: the same picture is not drawn again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [said, pictures])
  const pic = 'tab' in look && !!look.tab.picture
  return <span ref={holder} className={pic ? 'sx-glyph pic' : 'sx-glyph'} aria-hidden="true" />
}

/** `text` with the letters in `ranges` in bold, as the system's search marks what matched. */
export function Marked({ text, ranges }: { text: string; ranges: readonly Range[] }) {
  if (!ranges.length) return <>{text}</>
  const parts: React.ReactNode[] = []
  let at = 0
  for (const [from, to] of ranges) {
    if (from > at) parts.push(text.slice(at, from))
    parts.push(
      <b key={from} className="sx-mark">
        {text.slice(from, to)}
      </b>,
    )
    at = to
  }
  parts.push(text.slice(at))
  return <>{parts}</>
}

/** A number that rolls up into place when it changes. */
export function Count({ value }: { value: number }) {
  const still = useReducedMotion() ?? false
  return (
    <span className="sx-roll">
      <AnimatePresence mode="popLayout" initial={false}>
        <m.span
          key={value}
          initial={still ? { opacity: 0 } : { y: '80%', opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          exit={still ? { opacity: 0 } : { y: '-80%', opacity: 0 }}
          transition={{ duration: 0.22, ease: GLIDE }}
        >
          {value}
        </m.span>
      </AnimatePresence>
    </span>
  )
}
