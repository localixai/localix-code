/**
 * The one line a computer runs to join the account (TERM-122, no pairing code): it installs
 * localixd and signs it in, the browser opening on a desktop and a code elsewhere. Where a machine
 * of the account is in use, the line carries a key it made (`enrollKey`: one machine, one hour),
 * so the new one joins at once; where none could make one (not reached yet), the plain line, and
 * the new one joins by a code a device of the account approves. One short line above it, the
 * command on one line as it is typed, Copy inside its box. On a page of its own a computer is
 * added as Add Your Computer adds one (`JoinPage`): the app, and the command line under Without
 * the App.
 */
import {
  APP_REMOTE_LINK,
  INSTALL_COMMAND,
  MAC_DOWNLOAD,
  WITHOUT_THE_APP,
} from '@localix-code/contracts'
import { useEffect, useState } from 'react'

import { LinkButton } from '../controls/button.tsx'
import { CopyButton, CopyCommand } from '../controls/copy-command.tsx'
import type { AccountAsk } from '../home/needs-account.tsx'
import { NeedsAccount } from '../home/needs-account.tsx'
import { FirstMore } from './first-parts.tsx'

/** The line a computer runs to install localixd and join the account with `key`. */
export const joinLine = (key: string): string => `${INSTALL_COMMAND} -s -- --enroll-key=${key}`

/** The key made, `none` when it could not be (the line goes without one), null while asked. */
type Key = { readonly key: string } | 'none' | null

function useKey(make: (() => Promise<string>) | undefined): Key {
  const [key, setKey] = useState<Key>(null)
  useEffect(() => {
    if (make === undefined) return undefined
    let live = true
    setKey(null)
    make().then(
      (made) => live && setKey({ key: made }),
      // No key (the machine in use not reached yet): the plain line does the same job, the new
      // computer joining by a code instead, so there is nothing to tell the person.
      () => live && setKey('none'),
    )
    return () => {
      live = false
    }
  }, [make])
  return key
}

export function JoinLine(props: {
  /** Makes a key a new machine joins the account with, on the machine in use; none where no
   *  machine of the account is in use. */
  readonly enrollKey?: () => Promise<string>
  /** Where the place around it already says what to do with the line (a dialog's sentence). */
  readonly bare?: boolean
}) {
  const key = useKey(props.enrollKey)
  if (props.enrollKey !== undefined && key === null)
    return (
      <p className="lx-quiet lx-join-said" aria-busy="true">
        Making a key for the line…
      </p>
    )
  return (
    <div className="lx-join">
      {props.bare ? null : (
        <p className="lx-quiet lx-join-said">Run this in a terminal on the computer.</p>
      )}
      <CopyCommand
        command={key === null || key === 'none' ? INSTALL_COMMAND : joinLine(key.key)}
        label="Copy"
      />
    </div>
  )
}

/** The three lines as one script: each on its own row, never wrapped, copied together. */
function Script() {
  return (
    <div className="lx-first-script" aria-label="On a server or from the command line">
      <pre>
        <code>
          {WITHOUT_THE_APP.map((line) => (
            <span key={line} className="lx-first-script-line">
              {line}
              {'\n'}
            </span>
          ))}
        </code>
      </pre>
      <CopyButton
        text={WITHOUT_THE_APP.join('\n')}
        label="Copy the commands"
        small
        copy={undefined}
      />
    </div>
  )
}

/** The ways a computer is added: the app (or Open Localix Code where it is here), and, closed at
 *  first, Without the App. Add Your Computer and the phone's On your computer both show them. */
export function ComputerWays({ installed = false }: { readonly installed?: boolean }) {
  return (
    <>
      {installed ? (
        <LinkButton href={APP_REMOTE_LINK} look="ink" block>
          Open Localix Code
        </LinkButton>
      ) : (
        <LinkButton href={MAC_DOWNLOAD} look="ink" block>
          Download for Mac
        </LinkButton>
      )}
      <FirstMore summary="Without the App">
        <Script />
      </FirstMore>
    </>
  )
}

/** What to do, by where this device's account stands: a computer joins the account it signs in
 *  to, and shows on a device signed in to the same one. */
const JOIN_SAID = {
  in: 'Install Localix Code on your computer and sign in with this account. It appears here.',
  out: 'Install Localix Code on your computer and sign in there.',
} as const

/** On your computer, on a page of its own (the phone's first screen and Add Computer's sheet):
 *  what to do in one sentence, then the ways Add Your Computer offers (`ComputerWays`: the app,
 *  and Without the App). Where this device is not signed in, nothing is out of reach (installing
 *  needs nothing here), and one line under the ways says signing in here too shows it, with the
 *  account's Sign In… (`NeedsAccount`, the line alone). */
export function JoinPage(props: { readonly account?: AccountAsk | undefined }) {
  const need = props.account?.need ?? 'in'
  return (
    <div className="lx-join-page">
      <p className="lx-quiet">{need === 'in' ? JOIN_SAID.in : JOIN_SAID.out}</p>
      <ComputerWays />
      {need === 'in' ? null : (
        <NeedsAccount
          account={need}
          why="Then sign in here with the same account to see it."
          signIn={props.account?.signIn ?? (() => undefined)}
        />
      )}
    </div>
  )
}
