/**
 * Surrounding chrome for a live terminal view (`terminal-view.tsx`): the status line under the
 * screen (opening, reconnecting, failed, ended, password prompt), the full-screen phone header
 * with Back and Find, and the floating Latest / Fit quick actions over the screen corner.
 */
import type { MouseEvent } from 'react'

import type { Intent, ShownTerminal } from '@localix-code/contracts'

import { Button, IconButton } from '../controls/button.tsx'
import { Icon } from '../icons/icon.tsx'
import { ShimmerText } from '../motion/shimmer-text.tsx'

/** How a program ended, in words. */
export function endedText(end: { readonly code: number | null; readonly signal: number | null }) {
  if (end.signal !== null) return `Ended by signal ${end.signal}`
  return end.code === 0 || end.code === null ? 'Ended' : `Ended with code ${end.code}`
}

/** The line under the screen: starting, reconnecting, ended, failed, or reading a password. */
export function TerminalSaid({
  shown,
  close,
}: {
  readonly shown: ShownTerminal
  readonly close: () => void
}) {
  const { state } = shown
  if (state.at === 'opening')
    return (
      <p className="lx-tty-said">
        <ShimmerText>
          {state.asked
            ? 'Waiting for a yes on the computer: Localix Code there asks to allow a terminal for this device…'
            : 'Starting the shell…'}
        </ShimmerText>
      </p>
    )
  if (state.at === 'recovering')
    return (
      <p className="lx-tty-said">
        <ShimmerText>Reconnecting to the terminal…</ShimmerText>
      </p>
    )
  if (state.at === 'failed') return <p className="lx-tty-said lx-tty-said-bad">{state.why}</p>
  if (state.at === 'ended') {
    return (
      <div className="lx-tty-said lx-tty-said-end">
        <span>{endedText(state.end)}</span>
        <Button look="ink" onClick={close}>
          Close
        </Button>
      </div>
    )
  }
  if (!shown.secret) return null
  return <p className="lx-tty-said">The program reads a password: what you type is not shown.</p>
}

// A press keeps the keys in the terminal.
const keepFocus = (event: MouseEvent) => event.preventDefault()

/** Scrolled back into the history or sized by another device: floating quick actions. */
export function TerminalFloating({
  back,
  mismatched,
  post,
  refit,
}: {
  readonly back: boolean
  readonly mismatched: boolean
  readonly post: (intent: Intent) => void
  readonly refit: () => void
}) {
  if (!back && !mismatched) return null
  return (
    <div className="lx-tty-floating">
      {mismatched ? (
        <Button
          className="lx-tty-fit"
          onMouseDown={keepFocus}
          onClick={(event) => {
            event.stopPropagation()
            refit()
          }}
        >
          Fit
        </Button>
      ) : null}
      {back ? (
        <button
          type="button"
          className="lx-tty-latest"
          aria-label="Latest"
          title="Latest"
          onMouseDown={keepFocus}
          onClick={(event) => {
            event.stopPropagation()
            post({ type: 'term.scroll', by: null })
          }}
        >
          <Icon name="arrow-down" size={16} />
        </button>
      ) : null}
    </div>
  )
}

/** Over the phone's terminal: Back, its title and folder, and Find. */
export function TerminalHead(props: {
  readonly title: string
  readonly place: string | null
  readonly back: () => void
  readonly finding: boolean
  readonly toggleFind: () => void
}) {
  const { title, place } = props
  return (
    <header className="lx-tty-head">
      <IconButton icon="back" label="Back to the chat" onClick={props.back} />
      <span className="lx-tty-titles">
        <span className="lx-tty-title">{title}</span>
        {place ? <span className="lx-tty-place">{`\u200e${place}\u200e`}</span> : null}
      </span>
      <IconButton
        icon="search"
        label="Find"
        aria-pressed={props.finding}
        onClick={props.toggleFind}
      />
    </header>
  )
}
