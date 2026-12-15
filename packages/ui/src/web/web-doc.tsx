/**
 * A web page as a document of a work session (TERM-136): its bar, its find row and comment row
 * under the bar, and the place under them the platform lays the page itself in (`usePagePlace`).
 * The page opens as its tab first shows and lives until its tab closes (`PageKeeper`); while
 * another tab is in front it keeps running out of sight. A page that did not load is one line in
 * its place, the address kept, Reload trying again. Find is the terminal's row, read from the top
 * as the chat's is. Where the platform shows no pages (a browser, the editor), the tab says so and
 * opens its address outside.
 */
import type { TerminalFindStep } from '@localix-code/contracts'
import type { CSSProperties } from 'react'
import { useEffect, useRef, useState } from 'react'

import { LinkButton } from '../controls/button.tsx'
import { useHost } from '../host.tsx'
import { useFinder } from '../lib/finders.ts'
import { TerminalFind } from '../terminals/terminal-find.tsx'
import type { NamedSize } from './page-address.ts'
import type { Picked } from './page-comment.tsx'
import { CommentRow, commentParts } from './page-comment.tsx'
import { usePagePlace } from './page-place.ts'
import type { Going } from './web-bar.tsx'
import { WebBar } from './web-bar.tsx'
import { useWebPages } from './web-context.ts'
import type { FindAsk, Found, PageSize, PageState, WebPages } from './web-pages.ts'

const opening = (url: string): PageState => ({
  url,
  title: '',
  loading: true,
  back: false,
  forward: false,
  failed: null,
})

/** Page `id` opened at `url` the first time it shows, and its state as it changes. */
function usePageState(pages: WebPages, id: string, url: string): PageState {
  const [state, setState] = useState(() => opening(url))
  const first = useRef(url)
  useEffect(() => {
    pages.open(id, first.current)
    return pages.follow(id, setState)
  }, [pages, id])
  return state
}

/** The row's steps as the page takes them, one entry per step (LS-TYPE-3): a page is read from
 *  the top, so the row's `next` (the match above, as a terminal's newest-first find says) goes
 *  back and `previous` goes down. */
const FIND_ASKS: {
  readonly [K in TerminalFindStep['type']]: (
    step: Extract<TerminalFindStep, { type: K }>,
  ) => FindAsk
} = {
  query: (step) => ({ type: 'query', text: step.text, matchCase: step.case }),
  next: () => ({ type: 'step', back: true }),
  previous: () => ({ type: 'step', back: false }),
  close: () => ({ type: 'close' }),
}

const findAsk = (step: TerminalFindStep): FindAsk =>
  (FIND_ASKS[step.type] as (step: TerminalFindStep) => FindAsk)(step)

/** Find in the page: the row's state, its steps answered in order (a late answer is dropped). */
function usePageFind(pages: WebPages, id: string) {
  const [open, setOpen] = useState(false)
  const [found, setFound] = useState<Found | null>(null)
  const asked = useRef(0)
  const field = useRef<HTMLInputElement>(null)
  const ask = (step: TerminalFindStep) => {
    const turn = (asked.current += 1)
    pages.find(id, findAsk(step)).then(
      (now) => turn === asked.current && setFound(now),
      () => turn === asked.current && setFound(null),
    )
  }
  const show = () => {
    setOpen(true)
    requestAnimationFrame(() => field.current?.select())
  }
  const close = () => {
    ask({ type: 'close' })
    setFound(null)
    setOpen(false)
  }
  return { open, found, field, ask, show, close }
}

/** A comment for the agent: picking an element in the page, then the note's row. */
function usePageComment(pages: WebPages, id: string, title: string) {
  const host = useHost()
  const [picking, setPicking] = useState(false)
  const [picked, setPicked] = useState<Picked | null>(null)
  const start = () => {
    if (picking || picked !== null) {
      setPicked(null)
      return
    }
    setPicking(true)
    pages.pick(id).then(
      (got) => {
        setPicking(false)
        if (got !== null) setPicked({ ...got, title })
      },
      () => setPicking(false),
    )
  }
  const send = (note: string) => {
    if (picked === null) return
    host.signal({ type: 'insert', parts: commentParts(picked, note) })
    setPicked(null)
  }
  return { picking, picked, start, send, close: () => setPicked(null) }
}

function LivePage(props: { readonly pages: WebPages; readonly id: string; readonly url: string }) {
  const { pages, id } = props
  const state = usePageState(pages, id, props.url)
  const find = usePageFind(pages, id)
  const comment = usePageComment(pages, id, state.title)
  const [size, setSize] = useState<NamedSize | null>(null)
  const root = useRef<HTMLDivElement>(null)
  const frame = useRef<HTMLDivElement>(null)
  useFinder(root, {
    open: find.show,
    step: (back) => find.ask({ type: back ? 'next' : 'previous' }),
  })
  usePagePlace(pages, id, frame, state.failed === null)
  useEffect(() => pages.size(id, size), [pages, id, size])
  const go = (where: Going) => pages.go(id, where)
  return (
    <div ref={root} className="lx-web-doc">
      <WebBar
        state={state}
        go={go}
        size={size}
        sized={setSize}
        finding={find.open}
        find={() => (find.open ? find.close() : find.show())}
        commenting={comment.picking || comment.picked !== null}
        comment={comment.start}
      />
      {find.open ? (
        <TerminalFind
          label="Find in the page"
          place="over"
          returnGoes="below"
          found={find.found}
          step={find.ask}
          close={find.close}
          field={find.field}
        />
      ) : null}
      {comment.picking ? (
        <p className="lx-web-said">Click an element in the page. Escape gives up.</p>
      ) : null}
      {comment.picked !== null ? (
        <CommentRow picked={comment.picked} send={comment.send} close={comment.close} />
      ) : null}
      <div className="lx-web-slot" data-sized={size === null ? undefined : true}>
        {state.failed === null ? (
          <div
            ref={frame}
            className="lx-web-frame"
            style={size === null ? undefined : sizedStyle(size)}
          />
        ) : (
          <p className="lx-web-said">{state.failed}</p>
        )}
      </div>
    </div>
  )
}

/** A page at a size of its own: its width and its proportions, for the frame to keep
 *  (`web-page.css`). */
const sizedStyle = (size: PageSize): CSSProperties =>
  ({
    '--lx-page-w': `${size.width}px`,
    '--lx-page-ratio': `${size.width} / ${size.height}`,
  }) as CSSProperties

/** Page `id`, last at `url`. */
export function WebDoc(props: { readonly id: string; readonly url: string }) {
  const pages = useWebPages()
  if (pages !== null) return <LivePage pages={pages} id={props.id} url={props.url} />
  return (
    <div className="lx-web-doc">
      <p className="lx-web-said">
        Pages open in your browser here.
        <LinkButton href={props.url} icon="open">
          Open in Browser
        </LinkButton>
      </p>
    </div>
  )
}
