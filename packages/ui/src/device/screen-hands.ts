/**
 * What a person does to a device's screen, as the device hears it (TERM-183): the pointer and up to
 * two fingers at their share of the picture, Option holding a second finger opposite the first, as a
 * simulator does; the wheel; keys while the screen has the keys, each let go of as they leave it.
 * Command's keys stay the window's. A phone's keyboard, which says no keys, and a word composed are
 * sent as the text they make.
 */
import type { ScreenAct } from '@localix-code/contracts'
import type { ClipboardEvent, FormEvent, KeyboardEvent, PointerEvent } from 'react'
import { useEffect, useRef } from 'react'
import type { RefObject } from 'react'

type Say = (act: ScreenAct) => void
type Phase = Extract<ScreenAct, { kind: 'pointer' }>['phase']
type Box = Pick<DOMRect, 'left' | 'top' | 'width' | 'height'>

const share = (at: number, from: number, length: number): number =>
  length <= 0 ? 0 : Math.min(1, Math.max(0, (at - from) / length))

/** Where a point of the page is on the picture in `box`, in its shares. */
export const placeOn = (
  { clientX, clientY }: { readonly clientX: number; readonly clientY: number },
  box: Box,
): { readonly x: number; readonly y: number } => ({
  x: share(clientX, box.left, box.width),
  y: share(clientY, box.top, box.height),
})

/** The systems worked by fingers: a pointer that only passes over does nothing there. */
const FINGERS: ReadonlySet<string> = new Set(['ios', 'android'])

/** A device knows two fingers at once. */
const MOST_FINGERS = 2

/** The pointer over the picture: its events, for the element that holds the picture. */
export function useScreenPointer(say: Say, os: string) {
  /** The page's pointers that are down, each at the finger it is on the device. */
  const down = useRef(new Map<number, { readonly finger: number; readonly pinch: boolean }>())
  const tell = (
    event: PointerEvent<HTMLElement>,
    phase: Phase,
    { finger, pinch }: { readonly finger: number; readonly pinch: boolean },
  ) => {
    const at = placeOn(event, event.currentTarget.getBoundingClientRect())
    // A move names no button; the one held is the device's to remember.
    const button = event.button > 0 ? { button: event.button } : {}
    say({ kind: 'pointer', id: finger, phase, ...at, ...button })
    if (pinch) say({ kind: 'pointer', id: finger + 1, phase, x: 1 - at.x, y: 1 - at.y })
  }
  const ends = (event: PointerEvent<HTMLElement>) => {
    const held = down.current.get(event.pointerId)
    if (held === undefined) return
    down.current.delete(event.pointerId)
    tell(event, 'up', held)
  }
  return {
    onPointerDown: (event: PointerEvent<HTMLElement>) => {
      const fingers = [...down.current.values()]
      if (fingers.length >= MOST_FINGERS || fingers.some(({ pinch }) => pinch)) return
      event.currentTarget.setPointerCapture(event.pointerId)
      const held = {
        finger: fingers.some(({ finger }) => finger === 0) ? 1 : 0,
        pinch: event.altKey && FINGERS.has(os) && fingers.length === 0,
      }
      down.current.set(event.pointerId, held)
      tell(event, 'down', held)
    },
    onPointerMove: (event: PointerEvent<HTMLElement>) => {
      const held = down.current.get(event.pointerId)
      if (held !== undefined) tell(event, 'move', held)
      else if (!FINGERS.has(os)) tell(event, 'hover', { finger: 0, pinch: false })
    },
    onPointerUp: ends,
    onPointerCancel: ends,
    onLostPointerCapture: ends,
  }
}

/** A wheel's line and page in points, where a mouse counts in them. */
const STEPS: readonly number[] = [1, 16, 400]

/** The wheel over the picture. Heard by hand: the page's own listener may not hold a scroll back. */
export function useScreenWheel(frame: RefObject<HTMLElement | null>, say: Say): void {
  const told = useRef(say)
  told.current = say
  useEffect(() => {
    const node = frame.current
    if (node === null) return undefined
    const turned = (event: WheelEvent) => {
      event.preventDefault()
      const box = node.getBoundingClientRect()
      if (box.width === 0 || box.height === 0) return
      const step = STEPS[event.deltaMode] ?? 1
      const [dx, dy] = [(event.deltaX * step) / box.width, (event.deltaY * step) / box.height]
      told.current({ kind: 'scroll', ...placeOn(event, box), dx, dy })
    }
    node.addEventListener('wheel', turned, { passive: false })
    return () => node.removeEventListener('wheel', turned)
  }, [frame])
}

/** What a phone's keyboard edits with no key to name. */
const EDITS: Readonly<Record<string, string>> = {
  deleteContentBackward: 'Backspace',
  deleteWordBackward: 'Backspace',
  insertLineBreak: 'Enter',
  insertParagraph: 'Enter',
}

/** The keys a keyboard names nothing by while it composes or completes words. */
const UNNAMED: ReadonlySet<string> = new Set(['Unidentified', 'Process', 'Dead'])

/** Something to delete: a phone's keyboard says no deletion in an empty field. */
export const FIELD_HOLDS = ' '

/** The field as it waits for the next word. */
function empty(field: HTMLTextAreaElement): void {
  field.value = FIELD_HOLDS
  field.setSelectionRange(1, 1)
}

/** The keys, for the hidden field that has them while the screen is in use. */
export function useScreenKeys(say: Say) {
  const held = useRef(new Map<string, string>())
  const composing = useRef(false)
  const up = (code: string, key: string) => {
    if (held.current.delete(code)) say({ kind: 'press', down: false, code, key })
  }
  const stroke = (key: string) => {
    say({ kind: 'press', down: true, code: key, key })
    say({ kind: 'press', down: false, code: key, key })
  }
  return {
    onKeyDown: (event: KeyboardEvent<HTMLTextAreaElement>) => {
      if (event.metaKey || event.nativeEvent.isComposing || UNNAMED.has(event.key)) return
      event.preventDefault()
      held.current.set(event.code, event.key)
      say({ kind: 'press', down: true, code: event.code, key: event.key })
    },
    onKeyUp: (event: KeyboardEvent<HTMLTextAreaElement>) => up(event.code, event.key),
    onBlur: () => {
      for (const [code, key] of held.current) up(code, key)
    },
    onPaste: (event: ClipboardEvent<HTMLTextAreaElement>) => {
      event.preventDefault()
      const text = event.clipboardData.getData('text/plain')
      if (text !== '') say({ kind: 'text', text })
    },
    onInput: (event: FormEvent<HTMLTextAreaElement>) => {
      if (composing.current) return
      const { inputType, data } = event.nativeEvent as InputEvent
      const key = EDITS[inputType]
      if (key !== undefined) stroke(key)
      else if (data) say({ kind: 'text', text: data })
      empty(event.currentTarget)
    },
    onCompositionStart: () => {
      composing.current = true
    },
    onCompositionEnd: (event: { currentTarget: HTMLTextAreaElement; data: string }) => {
      composing.current = false
      if (event.data !== '') say({ kind: 'text', text: event.data })
      empty(event.currentTarget)
    },
  }
}
