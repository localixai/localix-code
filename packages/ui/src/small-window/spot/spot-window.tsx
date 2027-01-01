/**
 * The window over another app (docs/ui.md "Over other apps"), the whole page of a small window of
 * its own: the chat with its composer (`spot-open.tsx`), always by its shelf, where from its foot it grows. Folded it is a
 * shelf of the sessions at the screen's edge (`spot-shelf.tsx`). The shell shows the window at just the size it is drawn, so nothing
 * here is laid out by the window's.
 */
import type { ViewState } from '@localix-code/contracts'
import type { MouseEvent } from 'react'
import { useLayoutEffect, useState, useSyncExternalStore } from 'react'

import { usePreferences } from '../../lib/preferences.ts'
import { MOST } from '../../shelf/shelf-item.ts'
import { spanOf } from '../../shelf/shelf-room.ts'
import { useCallOf } from '../../voice/call.ts'
import type { VoiceAsks } from '../../voice/voice-answer.ts'
import { VoiceAnswerProvider } from '../../voice/voice-answer.ts'
import { useFolded } from './spot-leaves.ts'
import { SpotOpen } from './spot-open.tsx'
import type { Asker } from './spot-others.tsx'
import { OtherAsk, OthersAsk, useOthers } from './spot-others.tsx'
import type { SpotPort } from './spot-port.ts'
import type { SpotState } from './spot-state.ts'
import type { SpotTalk } from './spot-talk.ts'
import { onEdge, SpotShelf } from './spot-shelf.tsx'

/** Whether the window has the keys. A call's card leaves them to the app under it, but for a question that stood there as the
 *  person called the window: that is what they came for. One that comes later takes none, for they may be typing. */
function useTakesKeys({ turn, by, session, stage }: SpotState, asks: Asker | undefined): boolean {
  const isCard = useCallOf(session)?.small === true
  const [called, setCalled] = useState<{ turn: number; to: string | undefined }>({
    turn,
    to: undefined,
  })
  if (called.turn !== turn) setCalled({ turn, to: by === 'person' ? asks?.id : undefined })
  const isCalledTo = asks !== undefined && called.turn === turn && called.to === asks.id
  return stage === 'open' && (!isCard || isCalledTo)
}

/** The chat it stands with is still to be fetched, or has none of its talk yet. */
const isComing = ({ session, now }: SpotState, { open }: ViewState): boolean => {
  if (session === null) return (now?.session ?? null) !== null
  const chat = open[session]
  return now?.session === session && (chat === undefined || chat.open === 'opening')
}

interface Drawn {
  /** How many stand on the shelf; null, it is not folded. */
  readonly count: number | null
  /** Folded, and not to be seen. */
  readonly none: boolean
  /** The chat it opens with is not here yet. */
  readonly coming: boolean
  /** Nothing goes on there nor asks. */
  readonly quiet: boolean
  /** It has the keys. */
  readonly keys: boolean
}

/** Tells the shell the size the window is drawn at, each time it changes: the shell shows it by that. What fades is drawn no more, and has none. */
function useSize(port: SpotPort, { turn, stage }: SpotState, drawn: Drawn) {
  const { count, none, coming, quiet, keys } = drawn
  const { smallEdge: edge } = usePreferences()
  const { room, isFolded } = useFolded(stage === 'gone', coming)
  const isDrawn = isFolded === (stage === 'gone')
  useLayoutEffect(() => {
    const node = room.current
    if (none) port.leave(null, 'goes')
    if (node === null || none || !isDrawn) return undefined
    let told = ''
    const tell = () => {
      const { width, height } = node.getBoundingClientRect()
      const size = {
        width: Math.ceil(width),
        height: Math.ceil(height),
        keys,
        folded: count === null ? null : { edge, span: spanOf(edge, count) },
        quiet,
      }
      const said = JSON.stringify(size)
      if (said === told || size.width === 0) return
      told = said
      port.size(size)
    }
    tell()
    const watch = new ResizeObserver(tell)
    watch.observe(node)
    return () => watch.disconnect()
  }, [port, room, turn, isDrawn, count, keys, edge, quiet, none])
  return { room, isFolded }
}

/** What is not ground of the window's own: it is pressed, written in, or its text is selected. */
const HELD =
  'button, a, input, textarea, [role="button"], [contenteditable], .lx-session, .lx-in-page, .lx-dialog'

/** A press keeps the keys in the field, and a text is still selected by the pointer. On the window's own ground the
 *  whole of it is dragged. */
const presses = (port: SpotPort) => (event: MouseEvent) => {
  const at = event.target
  if (!(at instanceof Element)) return
  if (at.closest('button, [role="button"]') !== null) event.preventDefault()
  else if (event.button === 0 && at.closest(HELD) === null) port.drag()
}

export function SpotWindow(props: {
  readonly talk: SpotTalk
  readonly port: SpotPort
  readonly view: ViewState
}) {
  const { talk, port, view } = props
  const state = useSyncExternalStore(talk.subscribe, talk.state)
  const { smallCorner } = usePreferences()
  const away = state.away || !smallCorner
  const gone = state.stage === 'gone'
  const coming = isComing(state, view)
  const { asks, rest, fold, unfold } = useOthers(talk, view, state)
  const [over, setOver] = useState<VoiceAsks | null>(null)
  const edge = onEdge(view, state)
  const quiet = edge.every(({ is }) => is === 'rests')
  const none = gone && ((quiet && away) || state.away)
  const keys = useTakesKeys(state, asks)
  const count = gone ? Math.min(edge.length, MOST) + 1 : null
  const { room, isFolded } = useSize(port, state, { count, none, coming, quiet, keys })
  if (none) return null
  if (gone || isFolded)
    return (
      <div ref={room} className="lx-spot-room">
        {isFolded ? <SpotShelf state={state} talk={talk} port={port} view={view} /> : null}
      </div>
    )
  return (
    <div ref={room} className="lx-spot-room">
      <div
        className="lx-ground lx-spot"
        onMouseDown={presses(port)}
        onPointerDownCapture={talk.coming.stay}
        onKeyDownCapture={talk.coming.stay}
      >
        {asks === undefined ? null : (
          <VoiceAnswerProvider value={setOver}>
            <OtherAsk asker={asks} fold={fold} talk={talk} />
          </VoiceAnswerProvider>
        )}
        <SpotOpen
          key={state.drawn}
          state={state}
          talk={talk}
          port={port}
          view={view}
          over={over}
          others={<OthersAsk all={rest} unfold={unfold} />}
        />
      </div>
    </div>
  )
}
