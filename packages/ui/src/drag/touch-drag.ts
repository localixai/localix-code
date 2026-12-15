/**
 * A drag by a finger, through the page's one drag mechanism (`use-drag.ts` and every drop place
 * that reads a `DataTransfer`): a phone's browser starts no drag of the page's own rows from a
 * touch, so after a long press (`lib/use-hold.ts`) this plays the browser's part. It sends the
 * row the drag's start, carries the chip the row gave under the finger, sends each place the
 * finger crosses the enter, over and leave a mouse's drag would, and drops where the last over
 * was taken. Every rule stays the places' own: what a folder takes, the move's question, the
 * composer's chips, a closed folder opening as the drag lingers.
 *
 * The chip moves by `transform` alone, a frame at a time; the place under the finger is read once
 * a frame, before the chip is written, so a drag never makes the page lay itself out twice.
 */
import type { Spot } from '../lib/hold.ts'
import { dragEnded } from './payload.ts'

/**
 * Whether a finger is pressing a row that holds (`use-hold.ts`), from its touch until the press
 * is over. A phone's web view may start a drag of its own from a long press on a row that drags;
 * while the page's own hold has the finger, that drag is refused (`use-drag.ts`), so the hold, its
 * feel, its actions and this drag are the page's alone and the chip rides above the finger.
 */
let fingerDown = false

export const fingerPressing = (): boolean => fingerDown

export function setFingerPressing(on: boolean): void {
  fingerDown = on
}

/** How far above the finger the chip rides, so the finger does not hide it. */
const LIFT_PX = 56

export interface TouchDrag {
  readonly move: (at: Spot) => void
  /** The finger lifted at `at`: a drop where the place under it takes the drag. */
  readonly end: (at: Spot) => void
  /** The system took the touch: nothing is dropped. */
  readonly cancel: () => void
}

/** The drag events a crossing from `from` to `to` sends, in a mouse's order. */
export function crossing(
  from: Element | null,
  to: Element | null,
): readonly {
  readonly type: 'dragenter' | 'dragleave'
  readonly target: Element
  readonly related: Element | null
}[] {
  if (from === to) return []
  return [
    ...(to ? [{ type: 'dragenter' as const, target: to, related: from }] : []),
    ...(from ? [{ type: 'dragleave' as const, target: from, related: to }] : []),
  ]
}

function send(
  type: string,
  target: Element,
  data: DataTransfer,
  extra: { readonly at: Spot; readonly related?: Element | null },
): DragEvent {
  const event = new DragEvent(type, {
    bubbles: true,
    cancelable: type !== 'dragleave' && type !== 'dragend',
    composed: true,
    dataTransfer: data,
    clientX: extra.at.x,
    clientY: extra.at.y,
    relatedTarget: extra.related ?? null,
  })
  target.dispatchEvent(event)
  return event
}

/** The chip a row's drag start drew (`drag-chip.ts`), kept and set under the finger. */
function holdChip(data: DataTransfer): () => HTMLElement | null {
  let chip: HTMLElement | null = null
  // The row's start hands its picture to the transfer, as it would to a mouse's drag.
  data.setDragImage = (image: Element) => {
    chip = image.cloneNode(true) as HTMLElement
  }
  return () => chip
}

function place(chip: HTMLElement | null, at: Spot): void {
  if (chip) chip.style.transform = `translate3d(${at.x - 12}px, ${at.y - LIFT_PX}px, 0)`
}

/**
 * Starts a drag of the row the finger holds, at `at`; null when nothing there drags or the row
 * refused the drag (its start asked for none).
 */
export function startTouchDrag(from: Element, at: Spot): TouchDrag | null {
  const source = from.closest('[draggable="true"]')
  if (source === null || typeof DataTransfer === 'undefined') return null
  const data = new DataTransfer()
  const chipOf = holdChip(data)
  const started = send('dragstart', source, data, { at })
  if (started.defaultPrevented || data.types.length === 0) {
    dragEnded()
    return null
  }
  const chip = chipOf()
  if (chip) {
    chip.dataset['finger'] = ''
    document.body.append(chip)
    place(chip, at)
  }
  let over: Element | null = null
  let taken = false
  let last = at
  let frame = 0
  const step = (): void => {
    frame = 0
    // Read first, then write: the hit test sees the page as it is, the chip moves after it.
    const under = document.elementFromPoint(last.x, last.y)
    for (const one of crossing(over, under))
      send(one.type, one.target, data, { at: last, related: one.related })
    over = under
    taken = under !== null && send('dragover', under, data, { at: last }).defaultPrevented
    place(chip, last)
  }
  const finish = (): void => {
    if (frame !== 0) cancelAnimationFrame(frame)
    chip?.remove()
    // The row may have left the page meanwhile (its drawer shut): the drag ends all the same.
    if (source.isConnected) send('dragend', source, data, { at: last })
    dragEnded()
  }
  return {
    move: (next) => {
      last = next
      if (frame === 0) frame = requestAnimationFrame(step)
    },
    end: (next) => {
      last = next
      step()
      if (over !== null && taken) send('drop', over, data, { at: last })
      else if (over !== null) send('dragleave', over, data, { at: last })
      finish()
    },
    cancel: () => {
      if (over !== null) send('dragleave', over, data, { at: last })
      finish()
    },
  }
}
