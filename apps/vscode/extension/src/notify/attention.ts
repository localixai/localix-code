/**
 * An agent waiting for the person while no chat is on screen: a question asked, or a turn ended.
 * The core's status (sessions running and waiting) says it; `hold` (core, pure) keeps what waits,
 * and it is shown on the chat view's badge (the count, its words as the tooltip) and in the
 * status bar item's text. The person opening any chat clears it, and what was told once may be
 * told again. A question about a chat while another chat is on screen is a message with "Open"
 * (the badge cannot say it); while none is on screen the badge says it and no message is shown.
 */
import type { AttentionEvent, Held, StatusView } from '@localix-code/core'
import { attentionOf, hold, NOTHING_HELD } from '@localix-code/core'

export interface AttentionPorts {
  /** Whether any chat is on screen. */
  readonly visible: () => boolean
  /** The badge on the chat view: the event, or none. */
  readonly badge: (event: AttentionEvent | null) => void
  /** The status bar item redrawn for `status`, with what waits. */
  readonly show: (status: StatusView, held: Held) => void
  /** Told again what was told once. */
  readonly forget: () => void
}

export class ChatAttention {
  private held: Held = NOTHING_HELD
  private last: StatusView | null = null

  constructor(private readonly ports: AttentionPorts) {}

  /** The core sent a status. */
  status(next: StatusView): void {
    this.held = hold(this.held, this.last, next, this.ports.visible())
    this.last = next
    this.draw(next)
  }

  /** A chat came on screen or left it. */
  visibility(): void {
    if (!this.ports.visible()) return
    this.ports.forget()
    if (attentionOf(this.held) === null) return
    this.held = NOTHING_HELD
    if (this.last !== null) this.draw(this.last)
  }

  private draw(status: StatusView): void {
    this.ports.badge(attentionOf(this.held))
    this.ports.show(status, this.held)
  }
}
