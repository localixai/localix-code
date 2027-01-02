/**
 * The window over other apps (docs/ui.md "Over other apps"), the whole page of a small window of its own: a shelf of the sessions at the edge of the screen
 * (`shelf/shelf.tsx`), out of which the chat comes with its composer (`spot-open.tsx`). The shell gives it a clear strip along that edge, and all that
 * opens and moves there is drawn here. On a call the chat goes on behind the shelf's bar, out of sight: its composer is the microphone.
 */
import type { SessionView, ViewState } from '@localix-code/contracts'
import type { ReactNode, RefObject } from 'react'
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import { createPortal } from 'react-dom'

import { usableDrag } from '../../composer/drop-data.ts'
import { Asks } from '../../dock/asks.tsx'
import { usePreferences } from '../../lib/preferences.ts'
import { edgeOf } from '../../lib/screen-edge.ts'
import type { OnCall, ShelfItem } from '../../shelf/shelf-item.ts'
import { MOST } from '../../shelf/shelf-item.ts'
import { NEW } from '../../shelf/shelf-mark.tsx'
import { deepOf, spanOf } from '../../shelf/shelf-room.ts'
import { Shelf } from '../../shelf/shelf.tsx'
import { shrinkCall, useCallOf } from '../../voice/call.ts'
import type { VoiceAsks } from '../../voice/voice-answer.ts'
import { VoiceAnswerProvider } from '../../voice/voice-answer.ts'
import { useOnCall } from './spot-call.tsx'
import { SpotOpen } from './spot-open.tsx'
import type { SpotDrawn, SpotPort } from './spot-port.ts'
import { useItems } from './spot-shelf.tsx'
import type { SpotState } from './spot-state.ts'
import { useLasting, useLate } from './spot-stays.ts'
import type { SpotTalk } from './spot-talk.ts'

/** Whether something the chat takes is dragged over the page, which the shell lets come near the shelf too; undefined, nothing has been yet. Dropped, or
 *  taken away, it is no more. */
function useBrought(): boolean | undefined {
  const [is, set] = useState<boolean | undefined>(undefined)
  useEffect(() => {
    const comes = ({ dataTransfer }: DragEvent) => {
      if (dataTransfer !== null && usableDrag([...dataTransfer.types])) set(true)
    }
    // Within the page it goes from one element to another; out of it, to none.
    const leaves = ({ relatedTarget }: DragEvent) =>
      relatedTarget === null ? set((was) => was && false) : undefined
    const drops = () => set((was) => was && false)
    window.addEventListener('dragenter', comes, true)
    window.addEventListener('dragleave', leaves, true)
    window.addEventListener('drop', drops, true)
    return () => {
      window.removeEventListener('dragenter', comes, true)
      window.removeEventListener('dragleave', leaves, true)
      window.removeEventListener('drop', drops, true)
    }
  }, [])
  return is
}

/** Tells the shell what is drawn, each time that changes; null, nothing is to be seen. */
function useStands(port: SpotPort, turn: number, drawn: SpotDrawn | null): void {
  const said = JSON.stringify(drawn)
  useLayoutEffect(() => {
    if (drawn === null) port.leave(null, 'goes')
    else port.stands(drawn)
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [port, turn, said])
}

interface Kept {
  readonly node: HTMLElement
  /** Where it goes on out of sight. */
  readonly behind: RefObject<HTMLElement | null>
}

/** The place of what goes on though it is not shown: here while this is drawn. */
function Holds({ node, behind }: Kept) {
  const box = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const at = box.current
    at?.append(node)
    return () => {
      if (node.parentNode === at) behind.current?.append(node)
    }
  }, [node, behind])
  return <div ref={box} className="lx-spot-holds" />
}

/** The open chat in an element of its own, which goes from the shelf to where it is out of sight and back with all it is at. */
function useHeld(chat: ReactNode) {
  const [node] = useState(() => {
    const made = document.createElement('div')
    made.className = 'lx-spot-holds'
    return made
  })
  const behind = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (node.parentNode === null) behind.current?.append(node)
  }, [node])
  return {
    draws: <Holds node={node} behind={behind} />,
    behind: (
      <>
        <div ref={behind} hidden />
        {createPortal(chat, node)}
      </>
    ),
  }
}

/** What another session asks on a call, as its chat asks it and out of sight: its answers are heard by the call's own microphone. */
function Aloud(props: {
  readonly session: SessionView | undefined
  readonly put: (asks: VoiceAsks | null) => void
}) {
  const { session, put } = props
  if (session === undefined) return null
  return (
    <div hidden>
      <VoiceAnswerProvider value={put}>
        <Asks session={session} />
      </VoiceAnswerProvider>
    </div>
  )
}

/** What looks out by itself: nothing with notices off, and on a call no question, which the bar puts. */
function useNews({ settings }: ViewState, { came }: SpotState, call: OnCall | null) {
  const isOff = settings.notifications === 'off' || (call !== null && came?.asks === true)
  return isOff ? null : came
}

/** The chat the bar stands for asks another session's question. */
const asksElsewhere = (call: OnCall | null, { open }: ViewState): SessionView | undefined => {
  const id = call?.asks?.id
  return id === undefined || id === call?.of
    ? undefined
    : Object.values(open).find((each) => each.id === id)
}

/** Whether the chat goes on behind a call's bar. One whose call is ended there stays behind it, and is left: nobody has asked for the chat. */
function useBar({ session, stage, turn }: SpotState, leave: () => void): boolean {
  const call = useCallOf(session)
  /** The opening it went behind the bar in. */
  const [behind, setBehind] = useState<number | null>(null)
  const isOpen = stage === 'open'
  const isBar = isOpen && call?.small === true
  if (isBar && behind !== turn) setBehind(turn)
  if (call?.small === false && behind !== null) setBehind(null)
  const isEnded = isOpen && call === null && behind === turn
  useEffect(() => {
    if (isEnded) leave()
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [isEnded])
  return isBar || isEnded
}

/** How the chat stands: shown beside the shelf, or behind a call's bar; and the state it is drawn by. */
function useChat(state: SpotState, view: ViewState, leave: () => void) {
  const isOpen = state.stage === 'open'
  const isBar = useBar(state, leave)
  const isLate = useLate(state, view)
  const shown = useLasting(state)
  return { isOpen, isBar, isShown: isOpen && !isBar && !isLate, shown }
}

/** What the shell is told of it; null, there is nothing to see: put away, or with nothing that goes on where the person wants none of it then. Who has no
 *  chat yet sees none either: it would be black and empty, and nobody has told them of it. */
function useDrawn(
  { by, away }: SpotState,
  items: readonly ShelfItem[],
  { isOpen, isBar, shown }: Pick<ReturnType<typeof useChat>, 'isOpen' | 'isBar' | 'shown'>,
  isEmpty: boolean,
): SpotDrawn | null {
  const { smallCorner, smallEdge: place } = usePreferences()
  const edge = edgeOf(place)
  const quiet = items.every(({ is }) => is === 'rests')
  if (shown === null && (away || isEmpty || (quiet && !smallCorner))) return null
  const span = spanOf(edge, Math.min(items.length, MOST) + 1)
  const keys = isOpen && by === 'person' && !isBar
  return { edge: place, deep: deepOf(edge), span, open: isOpen, keys, quiet }
}

/** Where one writes: the composer, but not the question that stands in its place. */
const WRITES = '.lx-composer:not([data-instead]), input, textarea, [contenteditable]'

const isWithin = (target: EventTarget, of: string): boolean =>
  target instanceof Element && target.closest('.lx-spot')?.contains(target.closest(of)) === true

/** What is pressed in the chat makes it the person's, and where one writes, it stays; what is dropped there is a message begun. */
const handsOn = (talk: SpotTalk) => ({
  press: ({ target }: { readonly target: EventTarget }): void => {
    if (isWithin(target, WRITES)) talk.stay()
    else if (isWithin(target, '*')) talk.presses()
  },
  drop: ({ target }: { readonly target: EventTarget }): void => {
    if (isWithin(target, '*')) talk.stay()
  },
  /** Words that are selected are to be copied, by the keys. */
  up: (): void => {
    if (document.getSelection()?.isCollapsed === false) talk.stay()
  },
})

export function SpotWindow(props: {
  readonly talk: SpotTalk
  readonly port: SpotPort
  readonly view: ViewState
}) {
  const { talk, port, view } = props
  const state = useSyncExternalStore(talk.subscribe, talk.state)
  const { smallEdge: place } = usePreferences()
  const edge = edgeOf(place)
  const at = useChat(state, view, talk.leave)
  const { isShown, shown } = at
  const items = useItems(view, state)
  const call = useOnCall(view, talk, items)
  const [over, setOver] = useState<VoiceAsks | null>(null)
  const drawn = useDrawn(state, items, at, view.sessions.length === 0)
  useStands(port, state.turn, drawn)
  const held = useHeld(
    shown === null ? null : (
      <div className="lx-spot">
        <SpotOpen key={shown.drawn} state={shown} talk={talk} port={port} view={view} over={over} />
      </div>
    ),
  )
  const news = useNews(view, state, call)
  const isBrought = useBrought()
  const hands = handsOn(talk)
  const peeks = (id: string | null) => {
    if (id === NEW) return talk.peeksNew()
    if (!at.isBar || (id !== null && id !== call?.of)) return talk.peeks(id)
    talk.looks()
    shrinkCall(false)
  }
  return (
    <div
      className="lx-spot-room"
      data-edge={edge}
      onPointerDownCapture={hands.press}
      onPointerUpCapture={hands.up}
      onDropCapture={hands.drop}
      onKeyDownCapture={talk.stay}
    >
      {held.behind}
      <Aloud session={at.isBar ? asksElsewhere(call, view) : undefined} put={setOver} />
      {drawn === null || state.place === null ? null : (
        <Shelf
          key={place}
          items={items}
          edge={edge}
          room={state.place}
          draws={port.parts}
          pick={talk.goesTo}
          begin={talk.goesNew}
          call={call}
          news={news}
          chat={isShown ? { of: state.session, draws: held.draws } : null}
          dwells={peeks}
          left={talk.unpeeks}
          {...(isBrought === undefined ? {} : { isBrought })}
        />
      )}
    </div>
  )
}
