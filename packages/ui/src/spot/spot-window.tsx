/**
 * The window over another app (docs/ui.md "Over other apps"), the whole page of a small window of
 * its own: what can be done where the person is, over the same composer a chat has, the app
 * attached to it as an open file is (`spot-open.tsx`); or why there is nothing to do there. Folded
 * (`spot-stack.tsx`) it is its button and what goes on in other apps. It is always in the same corner of the screen and grows up from its foot. The shell shows
 * the window at just the size it is drawn, so nothing here is laid out by the window's.
 */
import type { ViewState } from '@localix-code/contracts'
import type { MouseEvent } from 'react'
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'

import { Button } from '../controls/button.tsx'
import { usePreferences } from '../lib/preferences.ts'
import { useCallOf } from '../voice/call.ts'
import type { VoiceAsks } from '../voice/voice-answer.ts'
import { VoiceAnswerProvider } from '../voice/voice-answer.ts'
import { onMac } from '../workspace/key-table.ts'
import { SpotFold } from './spot-fold.tsx'
import { spotKeys } from './spot-keys.ts'
import { useLeaves, usePictured } from './spot-leaves.ts'
import { SpotOpen } from './spot-open.tsx'
import type { SpotPort, SpotRefusal } from './spot-port.ts'
import type { SpotState } from './spot-state.ts'
import type { SpotTalk } from './spot-talk.ts'
import { atRest } from './spot-state.ts'
import type { Stood } from './spot-stack.tsx'
import { SpotFolded, SpotStack, StackAsk, useStack } from './spot-stack.tsx'

const REFUSED: { readonly [W in SpotRefusal]: string } = {
  reads: 'Localix Wing may not read other apps yet',
  closed: 'Localix Wing does not look into this app',
  silent: 'This app does not answer',
}

/** Whether the window has the keys. A call's card leaves them to the app under it, but for a question that stood there as the
 *  person called the window: that is what they came for. One that comes later takes none, for they may be typing. */
function useTakesKeys({ turn, by, session, stage }: SpotState, asks: Stood | undefined): boolean {
  const isCard = useCallOf(session)?.small === true
  const [called, setCalled] = useState<{ turn: number; to: string | undefined }>({
    turn,
    to: undefined,
  })
  if (called.turn !== turn) setCalled({ turn, to: by === 'person' ? asks?.id : undefined })
  const isCalledTo = asks !== undefined && called.turn === turn && called.to === asks.id
  return stage !== 'gone' && (!isCard || isCalledTo)
}

/** Tells the shell the size the window is drawn at, each time it changes: the shell shows it by that. `quiet`: nothing goes
 *  on in the stack nor asks; `keys`: it has the keys.
 *  Nothing while a text is put in, which it is out of sight for, and its size anew after. */
function useSize(
  port: SpotPort,
  state: SpotState,
  { away, quiet, keys }: Readonly<Record<'away' | 'quiet' | 'keys', boolean>>,
) {
  const corner = state.stage === 'gone'
  const none = corner && quiet && away
  const box = useRef<HTMLDivElement>(null)
  const { turn, stage, putting } = state
  useLayoutEffect(() => {
    const node = box.current
    if (none) port.leave(null, false)
    if (node === null || none || putting) return undefined
    let told = ''
    const tell = () => {
      const { width, height } = node.getBoundingClientRect()
      const size = {
        width: Math.ceil(width),
        height: Math.ceil(height),
        keys,
        corner,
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
  }, [port, turn, stage, keys, corner, quiet, none, putting])
  return box
}

function Refused(props: {
  readonly why: SpotRefusal
  readonly port: SpotPort
  readonly talk: SpotTalk
}) {
  const { why, port, talk } = props
  const box = usePictured<HTMLDivElement>()
  const allow = () => {
    port.allow('reads')
    talk.leave()
  }
  const offers: { readonly [W in SpotRefusal]?: () => void } = {
    reads: allow,
    silent: () => port.open(null, true),
  }
  // It folds by the keys the open window does, and Return does what it offers.
  useEffect(() =>
    spotKeys(onMac(), {
      empty: () => true,
      enter: () => offers[why]?.(),
      deed: () => undefined,
      refuse: () => false,
      voice: () => null,
      write: null,
      anew: () => undefined,
      list: () => undefined,
      leave: talk.leave,
    }),
  )
  return (
    <div ref={box} className="lx-spot-refused lx-arrive">
      <span role="status">{REFUSED[why]}</span>
      {why === 'reads' ? (
        <Button small onClick={allow}>
          Allow…
        </Button>
      ) : null}
      {why === 'silent' ? (
        <Button small onClick={offers.silent}>
          Try Again
        </Button>
      ) : null}
      <SpotFold talk={talk} />
    </div>
  )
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
  const { wingCorner } = usePreferences()
  const away = state.away || !wingCorner
  const gone = state.stage === 'gone'
  const works = atRest(state.works)
  const { asks, rest, fold, unfold } = useStack(works, { talk, view, state })
  const [over, setOver] = useState<VoiceAsks | null>(null)
  const quiet = asks === undefined && rest.length === 0
  const keys = useTakesKeys(state, asks)
  const box = useSize(port, state, { away, quiet, keys })
  useLeaves(box, gone && asks === undefined)
  if (gone && quiet && away) return null
  const stack = { all: rest, talk, port, unfold }
  return (
    <div ref={box} className="lx-spot-room">
      <div
        className="lx-ground lx-spot"
        data-rest={gone || undefined}
        onMouseDown={presses(port)}
        onPointerDownCapture={talk.coming.stay}
        onKeyDownCapture={talk.coming.stay}
      >
        {asks === undefined ? null : (
          <VoiceAnswerProvider value={setOver}>
            <StackAsk
              stood={asks}
              alone={state.stage !== 'open'}
              fold={fold}
              talk={talk}
              port={port}
            />
          </VoiceAnswerProvider>
        )}
        {state.stage === 'refused' ? (
          <Refused why={state.why ?? 'silent'} port={port} talk={talk} />
        ) : gone ? (
          // A question alone is enough to look at.
          asks === undefined || rest.length > 0 ? (
            <SpotFolded {...stack} lines={state.news} />
          ) : null
        ) : (
          <SpotOpen
            key={state.drawn}
            state={state}
            talk={talk}
            port={port}
            view={view}
            over={over}
            others={<SpotStack {...stack} lines={false} />}
          />
        )}
      </div>
    </div>
  )
}
