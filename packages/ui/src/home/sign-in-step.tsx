/**
 * The one step a sign-in on a page is, whoever asks it (the agent itself, `sign-in-ask.tsx`, or its
 * program, `sign-in-run.tsx`): one sentence of where it goes on, the code to type there, and the
 * button that opens the page. Once the page is open there is nothing to press, so what may still be
 * wanted stands under the sentence as rows of the ways' own kind (`sign-in-row.tsx`): the page
 * again, a field for what it gives back, the program's terminal. The code stays on the screen until
 * the sign-in ends: a person comes back for it.
 */
import type { ReactNode } from 'react'
import { createContext, useContext, useState } from 'react'

import { Button, LinkButton } from '../controls/button.tsx'
import { CopyCommand } from '../controls/copy-command.tsx'
import { SignInRow } from './sign-in-row.tsx'

/** Whether the screen around a sign-in has a Back of its own that stops it, so no Cancel stands
 *  beside it: a start's (`first-run/agent-account.tsx`). */
export const OwnBack = createContext(false)

/** The way out of a sign-in under way, where the screen has none. */
export function CancelSignIn({ cancel }: { readonly cancel: () => void }) {
  if (useContext(OwnBack)) return null
  return (
    <div className="lx-agents-ask-actions">
      <Button look="quiet" onClick={cancel}>
        Cancel
      </Button>
    </div>
  )
}

/** Where what the page gives back is typed. */
export interface GivenBack {
  /** What it is, as the row that brings the field names it. */
  readonly what: string
  /** It has to be typed here: the field stands at once, not behind its row. */
  readonly needed: boolean
  readonly field: ReactNode
}

function Given({ what, needed, field }: GivenBack) {
  const [open, setOpen] = useState(false)
  if (needed || open) return <li className="lx-signin-given">{field}</li>
  return <SignInRow name={`Enter ${what}`} glyph="chevron-down" run={() => setOpen(true)} />
}

/** The sentence: what the person does, and, once they are at it, that nothing is left to do here. */
const leadOf = (site: string, code: string | null, opened: boolean): string => {
  if (code !== null) return `Enter this code on ${site}.`
  return opened ? `Finish on ${site}. This goes on by itself.` : `Continue on ${site}.`
}

export function SignInStep(props: {
  /** The page's address, already held to what may be opened; null where it may not. */
  readonly url: string | null
  readonly site: string
  readonly code: string | null
  /** The agent's own words, over where to go, where they say more than that. */
  readonly say?: string | null
  /** The page is open: it is opened again from a row, no longer the thing to do. */
  readonly opened: boolean
  readonly open?: () => void
  readonly cancel: () => void
  /** What the page's way needs besides, over its button. */
  readonly note?: ReactNode
  readonly given?: GivenBack | null
  /** Shows the program's terminal; none where the agent signs in itself. */
  readonly terminal?: () => void
}) {
  const { url, site, code, say, opened, given, terminal } = props
  const again = opened && url !== null
  return (
    <div className="lx-agents-ask lx-signin-step">
      {say ? <p className="lx-signin-lead">{say}</p> : null}
      <p className="lx-signin-lead" role="status">
        {leadOf(site, code, opened)}
      </p>
      {code === null ? null : (
        <CopyCommand command={code} label="Copy the code" className="lx-signin-device" />
      )}
      {props.note}
      {url === null || opened ? null : (
        <LinkButton href={url} look="ink" block asked onClick={props.open}>
          Open Sign-In Page
        </LinkButton>
      )}
      {again || given || terminal ? (
        <ul className="lx-signin-ways">
          {again ? (
            <SignInRow name="Open the Page Again" glyph="open" href={url} run={props.open} />
          ) : null}
          {given ? <Given {...given} /> : null}
          {terminal ? (
            <SignInRow name="Show the Terminal" glyph="chevron-right" run={terminal} />
          ) : null}
        </ul>
      ) : null}
      <CancelSignIn cancel={props.cancel} />
    </div>
  )
}
