/**
 * The one step a sign-in on a page is, whoever asks it (the agent itself, `sign-in-ask.tsx`, or its
 * program, `sign-in-run.tsx`), in the order the person does it: where to go and the code to type
 * there, the button that opens the page, a field for what the page gives back, then the wait, with
 * Cancel. The code stays on the screen until the sign-in ends: a person comes back for it.
 */
import type { ReactNode } from 'react'

import { Button } from '../controls/button.tsx'
import { CopyCommand } from '../controls/copy-command.tsx'
import { ShimmerText } from '../motion/shimmer-text.tsx'

export function SignInStep(props: {
  /** The page's address, already held to what may be opened; null where it may not. */
  readonly url: string | null
  readonly site: string
  readonly code: string | null
  /** The agent's own words, over where to go, where they say more than the code. */
  readonly say?: string | null
  /** The page was opened from here: the button opens it again. */
  readonly opened: boolean
  /** The agent or its program waits for the page already, so the wait is said. */
  readonly waits: boolean
  readonly open?: () => void
  readonly cancel: () => void
  /** What the page's way needs besides, over its button. */
  readonly note?: ReactNode
  /** Where what the page gives back is typed. */
  readonly field?: ReactNode
  /** What stands last, one step away: the program itself. */
  readonly more?: ReactNode
}) {
  const { url, site, code, say, opened } = props
  const lead = code === null ? `Continue on ${site}.` : `Enter this code on ${site}.`
  return (
    <div className="lx-agents-ask lx-signin-step">
      {say ? <p className="lx-agents-ask-say">{say}</p> : null}
      <p className="lx-agents-ask-say">{lead}</p>
      {code === null ? null : (
        <CopyCommand command={code} label="Copy the code" className="lx-signin-device" />
      )}
      {props.note}
      {url === null ? null : (
        <a
          className={opened ? 'lx-button lx-button-quiet' : 'lx-button lx-button-ink'}
          href={url}
          target="_blank"
          rel="noreferrer"
          data-lx-asked=""
          onClick={props.open}
        >
          <span className="lx-button-label">{opened ? 'Open Again' : 'Open Sign-In Page'}</span>
        </a>
      )}
      {props.field}
      <div className="lx-signin-wait">
        {props.waits ? <ShimmerText>Waiting for you to finish there…</ShimmerText> : <span />}
        <Button look="quiet" onClick={props.cancel}>
          Cancel
        </Button>
      </div>
      {props.more}
    </div>
  )
}
