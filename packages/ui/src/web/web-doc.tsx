/**
 * A web page as a document of a work session (TERM-136): its bar, its find row and comment row
 * under the bar, and the place under them the platform lays the page itself in (`usePagePlace`).
 * The page opens as its tab first shows and lives until its tab closes (`PageKeeper`); while
 * another tab is in front it keeps running out of sight. A thin line runs under the bar while it
 * loads; a page that did not come leaves why and what to press in its place (`page-failed.tsx`). In
 * a phone's sheet the address is the sheet's head and the bar is at the foot (`web-foot.tsx`). Find is the terminal's row, read from the top
 * as the chat's is. Where the platform shows no pages (a browser, the editor), the tab says so and
 * opens its address outside.
 */
import type { TerminalFindStep } from '@localix-code/contracts'
import { useEffect, useRef, useState } from 'react'

import { LinkButton } from '../controls/button.tsx'
import { ProgressBar } from '../controls/progress-bar.tsx'
import { useHost } from '../host.tsx'
import { useFinder } from '../lib/finders.ts'
import { uuid } from '../lib/prompt-key.ts'
import { usePhoneWindow } from '../lib/screen.ts'
import { TerminalFind } from '../terminals/terminal-find.tsx'
import type { NamedSize } from './page-address.ts'
import { CommentRow, commentRef } from './page-comment.tsx'
import { FileOffered, PageFailed } from './page-failed.tsx'
import { useFittedFrame } from './page-fit.ts'
import { usePagePlace } from './page-place.ts'
import { usePageState } from './page-state.ts'
import type { WebBarProps } from './web-bar.tsx'
import { WebBar } from './web-bar.tsx'
import { useWebPages } from './web-context.ts'
import { WebFoot } from './web-foot.tsx'
import type {
  FileOffer,
  FindAsk,
  Found,
  Going,
  PageState,
  PickedElement,
  WebPages,
} from './web-pages.ts'

/** Page `id` opened at `url` the first time it shows, and its state as it changes. */
function useOpenPage(pages: WebPages, id: string, url: string): PageState {
  const first = useRef(url)
  useEffect(() => pages.open(id, first.current), [pages, id])
  return usePageState(pages, id, url)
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

/** A comment for the agent: picking an element in the page, then the note's row. Pressed again,
 *  its button lets go of either. */
function usePageComment(pages: WebPages, id: string) {
  const host = useHost()
  const [picking, setPicking] = useState(false)
  const [picked, setPicked] = useState<PickedElement | null>(null)
  // The pick under way: the answer of one let go says nothing of the next.
  const turn = useRef(0)
  const start = () => {
    turn.current += 1
    if (picked !== null) return setPicked(null)
    if (picking) {
      setPicking(false)
      return pages.unpick(id)
    }
    const mine = turn.current
    const ended = (got: PickedElement | null) => {
      if (turn.current !== mine) return
      setPicking(false)
      if (got !== null) setPicked(got)
    }
    setPicking(true)
    pages.pick(id).then(ended, () => ended(null))
  }
  const send = (note: string) => {
    if (picked === null) return
    host.signal({
      type: 'insert',
      parts: [commentRef(picked, note, { page: id, id: `comment-${uuid()}` })],
    })
    setPicked(null)
  }
  return { picking, picked, start, send, close: () => setPicked(null) }
}

/** The rows between the bar and the page, as nothing of the ui can be drawn on it: find, what the
 *  pick waits for, a file the page led to, the comment's note. */
function Rows(props: {
  readonly phone: boolean
  readonly state: PageState
  readonly find: ReturnType<typeof usePageFind>
  readonly comment: ReturnType<typeof usePageComment>
}) {
  const { phone, state, find, comment } = props
  const [hidden, setHidden] = useState<FileOffer | null>(null)
  const offer = state.offer ?? null
  return (
    <>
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
        <p className="lx-web-said">
          {phone ? 'Tap an element in the page.' : 'Click an element in the page. Escape gives up.'}
        </p>
      ) : null}
      {offer !== null && offer !== hidden ? (
        <FileOffered offer={offer} close={() => setHidden(offer)} />
      ) : null}
      {comment.picked !== null ? (
        <CommentRow picked={comment.picked} send={comment.send} close={comment.close} />
      ) : null}
    </>
  )
}

function LivePage(props: { readonly pages: WebPages; readonly id: string; readonly url: string }) {
  const { pages, id } = props
  const phone = usePhoneWindow()
  const state = useOpenPage(pages, id, props.url)
  const find = usePageFind(pages, id)
  const comment = usePageComment(pages, id)
  const [size, setSize] = useState<NamedSize | null>(null)
  const root = useRef<HTMLDivElement>(null)
  const slot = useRef<HTMLDivElement>(null)
  const frame = useRef<HTMLDivElement>(null)
  const fit = useFittedFrame(slot, size)
  useFinder(root, {
    open: find.show,
    step: (back) => find.ask({ type: back ? 'next' : 'previous' }),
  })
  // Nothing of the page shows before its first load comes: an empty view is a white flash.
  usePagePlace(pages, id, frame, state.failed === null && state.epoch !== null)
  useEffect(() => pages.size(id, size), [pages, id, size])
  const go = (where: Going) => pages.go(id, where)
  const bar: WebBarProps = {
    state,
    go,
    size,
    sized: setSize,
    finding: find.open,
    find: () => (find.open ? find.close() : find.show()),
    commenting: comment.picking || comment.picked !== null,
    comment: comment.start,
    page: id,
  }
  return (
    <div ref={root} className="lx-web-doc" data-phone={phone ? '' : undefined}>
      {phone ? null : <WebBar {...bar} />}
      <div className="lx-web-loading" data-on={state.loading ? '' : undefined}>
        {state.loading ? <ProgressBar share={null} label="Loading the page" /> : null}
      </div>
      <Rows phone={phone} state={state} find={find} comment={comment} />
      <div ref={slot} className="lx-web-slot" data-sized={size === null ? undefined : true}>
        {state.failed === null ? (
          <div
            ref={frame}
            className="lx-web-frame"
            style={fit === null ? undefined : { width: fit.width, height: fit.height }}
          />
        ) : (
          <PageFailed state={state} said={state.failed} again={() => go({ url: state.url })} />
        )}
      </div>
      {phone ? <WebFoot {...bar} /> : null}
    </div>
  )
}

/** Page `id`, last at `url`. */
export function WebDoc(props: { readonly id: string; readonly url: string }) {
  const pages = useWebPages()
  // A page of its own for each id: a phone's sheet draws the next page where the last one was.
  if (pages !== null) return <LivePage key={props.id} pages={pages} id={props.id} url={props.url} />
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
