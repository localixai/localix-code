/**
 * A web page as a document of a work session (TERM-136): its bar, its find row
 * under the bar, and the place under them the platform lays the page itself in (`usePagePlace`).
 * The page opens as its tab first shows and lives until its tab closes (`PageKeeper`); while
 * another tab is in front it keeps running out of sight. A thin line runs under the bar while it
 * loads; a page that did not come leaves why and what to press in its place (`page-failed.tsx`). In
 * a phone's sheet the address is the sheet's head and the bar is at the foot (`web-foot.tsx`). While
 * comments are made their bar and the note at its element are over the page where the platform cuts
 * it (`note-over.tsx`), else at its foot (`page-note.tsx`). Find is the terminal's row, read from the top
 * as the chat's is. Where the platform shows no pages (a browser, the editor), the tab says so and
 * opens its address outside.
 */
import type { TerminalFindStep } from '@localix-code/contracts'
import type { RefObject } from 'react'
import { useEffect, useRef, useState } from 'react'

import { LinkButton } from '../controls/button.tsx'
import { ProgressBar } from '../controls/progress-bar.tsx'
import { offerInside } from '../lib/back-steps.ts'
import { useFinder } from '../lib/finders.ts'
import { COARSE_QUERY, matches, usePhoneWindow } from '../lib/screen.ts'
import { TerminalFind } from '../terminals/terminal-find.tsx'
import { NoteOver } from './note-over.tsx'
import type { NamedSize } from './page-address.ts'
import { FileOffered, PageFailed } from './page-failed.tsx'
import { useFittedFrame } from './page-fit.ts'
import { CommentBar, PageNote } from './page-note.tsx'
import { usePagePlace } from './page-place.ts'
import { useFailed, usePageState } from './page-state.ts'
import type { PageCommenting } from './use-comments.ts'
import { usePageComments } from './use-comments.ts'
import type { WebBarProps } from './web-bar.tsx'
import { WebBar } from './web-bar.tsx'
import { useWebPages } from './web-context.ts'
import { WebFoot } from './web-foot.tsx'
import type {
  FileOffer,
  FindAsk,
  Found,
  Going,
  PageOver,
  PageState,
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

/** The rows between the bar and the page: find, and a file the page led to. */
function Rows(props: { readonly state: PageState; readonly find: ReturnType<typeof usePageFind> }) {
  const { state, find } = props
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
      {offer !== null && offer !== hidden ? (
        <FileOffered offer={offer} close={() => setHidden(offer)} />
      ) : null}
    </>
  )
}

const noKeys = () => undefined

interface MakingProps {
  readonly over: PageOver | null
  readonly comments: PageCommenting
  readonly keys: () => void
}

/** What is over the page while comments are made: the note at its element, else the mode's bar. */
function Over(
  props: MakingProps & { readonly page: string; readonly frame: RefObject<HTMLElement | null> },
) {
  const { over, page, comments, frame, keys } = props
  const { writing } = comments
  if (over === null || !comments.on) return null
  if (writing === null) return <CommentBar press="Click" over comments={comments} />
  return (
    <NoteOver over={over} page={page} writing={writing} frame={frame}>
      <PageNote writing={writing} comments={comments} keys={keys} />
    </NoteOver>
  )
}

/** The foot of a page: the page's own bar on a phone, nothing in a window; and where nothing can be
 *  over the page, the comments' bar or the note in its place while they are made. */
function Foot(props: MakingProps & { readonly bar: WebBarProps | null }) {
  const { bar, over, comments, keys } = props
  if (over !== null || !comments.on) return bar === null ? null : <WebFoot {...bar} />
  if (comments.writing !== null)
    return <PageNote writing={comments.writing} comments={comments} keys={keys} />
  return (
    <CommentBar press={matches(COARSE_QUERY) ? 'Tap' : 'Click'} over={false} comments={comments} />
  )
}

function LivePage(props: { readonly pages: WebPages; readonly id: string; readonly url: string }) {
  const { pages, id } = props
  const phone = usePhoneWindow()
  const state = useOpenPage(pages, id, props.url)
  const failed = useFailed(state)
  const find = usePageFind(pages, id)
  const comments = usePageComments(pages, id, state)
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
  // A phone's note stays at the foot, by the keyboard.
  const over = phone ? null : (pages.over ?? null)
  const keys = pages.keys ?? noKeys
  // The system's Back takes a comment being made away first, then goes back in the page; only then
  // does its sheet shut.
  const undo = useRef(comments.back)
  undo.current = comments.back
  useEffect(() => {
    if (!comments.on && !state.back) return undefined
    return offerInside(
      () => root.current,
      () => (comments.on ? undo.current() : pages.go(id, 'back')),
    )
  }, [pages, id, comments.on, state.back])
  const bar: WebBarProps = {
    state,
    go,
    size,
    sized: setSize,
    finding: find.open,
    find: () => (find.open ? find.close() : find.show()),
    commenting: comments.on,
    comment: comments.toggle,
    comments: comments.count,
    page: id,
  }
  return (
    <div ref={root} className="lx-web-doc" data-phone={phone ? '' : undefined}>
      {phone ? null : <WebBar {...bar} />}
      <div className="lx-web-loading" data-on={state.loading ? '' : undefined}>
        {state.loading ? <ProgressBar share={null} label="Loading the page" /> : null}
      </div>
      <Rows state={state} find={find} />
      <div ref={slot} className="lx-web-slot" data-sized={size === null ? undefined : true}>
        {failed === null ? (
          <div
            ref={frame}
            className="lx-web-frame"
            style={fit === null ? undefined : { width: fit.width, height: fit.height }}
          />
        ) : (
          <PageFailed
            state={failed}
            said={failed.failed ?? ''}
            again={() => go({ url: state.url })}
          />
        )}
        {failed === null ? (
          <Over over={over} page={id} comments={comments} frame={frame} keys={keys} />
        ) : null}
      </div>
      <Foot bar={phone ? bar : null} over={over} comments={comments} keys={keys} />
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
