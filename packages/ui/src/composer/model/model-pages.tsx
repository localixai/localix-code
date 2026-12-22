/**
 * The model picker's agents under a finger: a page each, side by side, in the order of the strip
 * over them, turned by a swipe across the models as the drawer's pages are (`drawer/use-pager.ts`);
 * the strip moves with them (`agent-strip.ts`), and an agent pressed there glides in. The agent
 * turned to becomes the picker's own once its page has landed, so nothing is worked out while the
 * pages move. The pages near the one in use are drawn once the picker stands, so opening it draws
 * one list and a turn draws none.
 */
import { memo, useDeferredValue, useEffect, useRef } from 'react'

import { usePager } from '../../drawer/use-pager.ts'
import { feelTouch } from '../../lib/feel.ts'
import type { StripMove } from './agent-strip.ts'
import type { PageProps } from './model-page.tsx'
import { ModelPage } from './model-page.tsx'

/** How many pages to each side are drawn ahead: two quick swipes find theirs ready. */
const AHEAD = 2

const Page = memo(ModelPage)

export function ModelPages(
  props: Omit<PageProps, 'idPrefix'> & {
    readonly idOf: (tab: string) => string
    readonly strip: StripMove
  },
) {
  const { idOf, strip, ...page } = props
  const { tabs, focus, showTab } = page.picker
  const glide = useRef(0)
  const pager = usePager(tabs.length, focus.tab, (pages, ms) => {
    glide.current = ms
    strip.current?.(pages, ms)
  })
  const { index, go } = pager
  // The strip and the keys choose: the row glides there. The finger turns: the picker follows.
  const chosen = useRef(focus.tab)
  useEffect(() => {
    if (focus.tab !== chosen.current) go(focus.tab)
    chosen.current = focus.tab
  }, [focus.tab])
  const show = useRef(showTab)
  show.current = showTab
  useEffect(() => {
    if (index === chosen.current) return undefined
    feelTouch('choice')
    const landed = setTimeout(() => {
      chosen.current = index
      show.current(index)
    }, glide.current)
    return () => clearTimeout(landed)
  }, [index])
  const near = useDeferredValue(focus.tab, -AHEAD - 1)
  const drawn = (at: number) => at === index || at === focus.tab || Math.abs(at - near) <= AHEAD
  return (
    <div ref={pager.row} className="lx-model-pages">
      <div ref={pager.track} className="lx-model-track">
        {tabs.map((tab, at) => (
          <div key={tab} className="lx-model-main" inert={at !== index}>
            {drawn(at) ? <Page {...page} idPrefix={idOf(tab)} tab={tab} /> : null}
          </div>
        ))}
      </div>
    </div>
  )
}
