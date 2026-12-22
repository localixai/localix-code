/**
 * A real pointer: presses the debugger sends at a point of the view, which a page cannot tell from
 * a person's, so its menus open on hover, its buttons that take only a person's press take these,
 * and what a press is allowed (a new window, the clipboard) is allowed. The person's own pointer
 * does not move.
 */
import type { Held } from './held-tabs.ts'

export interface Point {
  readonly x: number
  readonly y: number
}

type Button = 'left' | 'right'

/** The pointer comes to `at`, and the page has heard it. */
export async function rest({ send }: Held, at: Point): Promise<void> {
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', ...at })
}

/** Presses at `at`: `times` quick clicks, the second one a double. */
export async function press(
  held: Held,
  at: Point,
  { button = 'left', times = 1 }: { readonly button?: Button; readonly times?: number } = {},
): Promise<void> {
  await rest(held, at)
  for (let clickCount = 1; clickCount <= times; clickCount++) {
    const event = { ...at, button, clickCount }
    await held.send('Input.dispatchMouseEvent', { type: 'mousePressed', ...event })
    await held.send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...event })
  }
}

/** How many moves carry a drag to its end: a page that follows the pointer hears each. */
const STEPS = 12

/** Whether a value is a drag's data, as the debugger tells it. */
const dataOf = (params: unknown) =>
  typeof params === 'object' && params !== null && 'data' in params
    ? (params.data as { items: []; dragOperationsMask: number })
    : null

/**
 * Carries what is at `from` to `to`. The browser's own drag (an element made `draggable`) runs in
 * the system's hands, where no pointer sent this way reaches: it is stopped as it begins and its
 * data brought to the target by the drag's own events.
 */
export async function drag(held: Held, from: Point, to: Point): Promise<void> {
  const { send } = held
  const move = (at: Point) =>
    send('Input.dispatchMouseEvent', { type: 'mouseMoved', ...at, button: 'left', buttons: 1 })
  await send('Input.setInterceptDrags', { enabled: true })
  try {
    const drags: { data: ReturnType<typeof dataOf> } = { data: null }
    const taken = held
      .next('Input.dragIntercepted', 1500)
      .then((params) => (drags.data = dataOf(params)))
    await rest(held, from)
    await send('Input.dispatchMouseEvent', {
      type: 'mousePressed',
      ...from,
      button: 'left',
      clickCount: 1,
    })
    for (let step = 1; step <= STEPS && drags.data === null; step++) {
      await move({
        x: from.x + ((to.x - from.x) * step) / STEPS,
        y: from.y + ((to.y - from.y) * step) / STEPS,
      })
      // The drag begins a moment after the first moves: its word comes by an event of its own.
      if (step === 2) await Promise.race([taken, new Promise((done) => setTimeout(done, 60))])
    }
    const { data } = drags
    if (data !== null)
      for (const type of ['dragEnter', 'dragOver', 'drop'] as const)
        await send('Input.dispatchDragEvent', { type, ...to, data })
    else await move(to)
    await send('Input.dispatchMouseEvent', {
      type: 'mouseReleased',
      ...to,
      button: 'left',
      clickCount: 1,
    })
  } finally {
    await send('Input.setInterceptDrags', { enabled: false }).catch(() => undefined)
  }
}
