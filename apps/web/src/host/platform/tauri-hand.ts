/**
 * The pointer over the small window while another app has the keys. The system tells a page of it only in a window that has them, so the shell says
 * where it is (`spot://points`, in the page's own points) and here the page is told as it would be: what it comes to and what it leaves, and the
 * button it is on is marked (`data-over`), since a style for the pointer hears of the real one alone. A press is the system's own all along.
 */
interface At {
  readonly x: number
  readonly y: number
}

const PRESSED = 'button, a, [role="button"]'
const MARK = 'data-over'

function around(at: Element | null): readonly Element[] {
  const all: Element[] = []
  for (let each = at; each !== null; each = each.parentElement) all.push(each)
  return all
}

export class Hand {
  /** What it is on, and all that is in, from the inside out. */
  private on: readonly Element[] = []
  private button: Element | null = null

  constructor(private readonly page: Document) {}

  /** Null, it is over none of the window. */
  readonly moves = (at: At | null): void => {
    const to = at === null ? null : this.page.elementFromPoint(at.x, at.y)
    // What it was on may be drawn no more, as a line of an agent at work: then it goes from what that was in.
    const from = this.on.find((each) => each.isConnected) ?? null
    if (to !== from) {
      this.on = around(to)
      if (from !== null) this.tells(from, 'pointerout', to, at)
      if (to !== null) this.tells(to, 'pointerover', from, at)
    }
    if (to !== null) this.tells(to, 'pointermove', null, at)
    this.marks(to?.closest(PRESSED) ?? null)
  }

  private marks(button: Element | null): void {
    if (button === this.button) return
    this.button?.removeAttribute(MARK)
    button?.setAttribute(MARK, '')
    this.button = button
  }

  private tells(to: Element, type: string, other: Element | null, at: At | null): void {
    const { x, y } = at ?? { x: -1, y: -1 }
    to.dispatchEvent(
      new PointerEvent(type, {
        bubbles: true,
        cancelable: true,
        pointerType: 'mouse',
        isPrimary: true,
        clientX: x,
        clientY: y,
        relatedTarget: other,
      }),
    )
  }
}
