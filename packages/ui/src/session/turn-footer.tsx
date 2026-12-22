/**
 * The foot of the last finished turn: the harness's mark, the clock time it finished (dim), and a
 * metrics glyph whose card reads `Cache hit 80% · 1K input · 400 output · 4K cached`, from the
 * turn's tokens as the agent gave them: pointed at with a mouse, or pressed. Drawn only once the
 * turn is done and something was said.
 */
import type { TokenUsage, TurnState } from '@localix-code/contracts'
import { useCallback, useRef, useState } from 'react'

import { HarnessIcon } from '../controls/harness-icon.tsx'
import { Popover } from '../controls/popover.tsx'
import { Icon } from '../icons/icon.tsx'
import { clock } from '../lib/time.ts'
import { turnMetrics } from '@localix-code/view'

/** The turn states after which the footer stands: a turn that has ended. */
const ENDED: { readonly [S in TurnState]: boolean } = {
  idle: true,
  running: false,
  waiting: false,
}

function Metrics({ tokens }: { readonly tokens: TokenUsage }) {
  const [open, setOpen] = useState(false)
  const root = useRef<HTMLSpanElement>(null)
  const close = useCallback(() => setOpen(false), [])
  const text = turnMetrics(tokens)
  return (
    <span
      ref={root}
      className="lx-turn-metrics"
      // A finger's tap enters and presses at once: only a mouse opens it by pointing, or the
      // press would shut what the tap had just opened.
      onPointerEnter={(event) => (event.pointerType === 'mouse' ? setOpen(true) : undefined)}
      onPointerLeave={(event) => (event.pointerType === 'mouse' ? close() : undefined)}
    >
      <button
        type="button"
        className="lx-turn-metrics-button"
        aria-label={`Turn tokens: ${text}`}
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        <Icon name="pulse" size={12} />
      </button>
      <Popover open={open} close={close} anchor={root} side="top" align="start">
        <p className="lx-turn-metrics-card">{text}</p>
      </Popover>
    </span>
  )
}

export interface TurnFooterProps {
  readonly state: TurnState
  /** When the turn ended, ms since the epoch; null when unknown. */
  readonly since: number | null
  readonly icon: string | null
  /** The harness's name, for its monogram when it has no mark. */
  readonly name: string
  readonly tokens: TokenUsage | null
  /** Whether the chat holds anything: an empty chat has no turn to close. */
  readonly said: boolean
}

export function TurnFooter({ state, since, icon, name, tokens, said }: TurnFooterProps) {
  if (!ENDED[state] || !said || (since === null && !tokens)) return null
  return (
    <footer className="lx-turn-footer" aria-label="Last turn">
      <HarnessIcon svg={icon} name={name} size={12} />
      {since !== null ? (
        <time className="lx-turn-footer-time" dateTime={new Date(since).toISOString()}>
          {clock(since)}
        </time>
      ) : null}
      {tokens ? <Metrics tokens={tokens} /> : null}
    </footer>
  )
}
