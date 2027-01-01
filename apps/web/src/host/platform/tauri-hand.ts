/**
 * The pointer over the small window while another app has the keys. The system tells a page of it only in a window that has them, so the shell says
 * where it is (`anywhere://points`, in the page's own points) and here the page is told as it would be: what it comes to and what it leaves, and the
 * button it is on is marked (`data-over`), since a style for the pointer hears of the real one alone. A press is the system's own all along.
 */
interface At {
  readonly x: number
  readonly y: number
}

const PRESSED = 'button, a, [role="button"]'
const MARK = 'data-over'

export class Hand {
  private on: Element | null = null
  private button: Element | null = null

  constructor(private readonly page: Document) {}

  /** Null, it is over none of the window. */
  readonly moves = (at: At | null): void => {
    const to = at === null ? null : this.page.elementFromPoint(at.x, at.y)
    const from = this.on?.isConnected === true ? this.on : null
    if (to !== from) {
      this.on = to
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
