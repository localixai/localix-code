/**
 * The one line a computer runs to join the account (TERM-122, no pairing code): it installs
 * localixd and signs it in, the browser opening on a desktop and a code elsewhere. Where a machine
 * of the account is in use, the line carries a key it made (`enrollKey`: one machine, one hour),
 * so the new one joins at once; where none could make one (not reached yet), the plain line, and
 * the new one joins by a code a device of the account approves. One short line above it, the
 * command on one line as it is typed, Copy inside its box. And the ways Add Your Computer offers
 * (`ComputerWays`): the app, and the command line under Without the App.
 */
import { APP_REMOTE_LINK, JOIN_COMMAND, MAC_DOWNLOAD } from '@localix-code/contracts'
import { useEffect, useState } from 'react'

import { LinkButton } from '../controls/button.tsx'
import { CopyCommand } from '../controls/copy-command.tsx'
import { useCoarse } from '../lib/screen.ts'
import { FirstMore } from './first-parts.tsx'

/** Where the app is had from, as a person types it on the computer. */
const CODE_PAGE = 'localix.ai/code'

/** The line a computer runs to install localixd and join the account with `key`. */
export const joinLine = (key: string): string => `${JOIN_COMMAND} --enroll-key=${key}`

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
        command={key === null || key === 'none' ? JOIN_COMMAND : joinLine(key.key)}
        label="Copy"
      />
    </div>
  )
}

/** The ways a computer is added: the app (or Open Localix Code where it is here), and, closed at
 *  first, Without the App. */
export function ComputerWays({ installed = false }: { readonly installed?: boolean }) {
  // A phone is no computer: a download there lands on the wrong device, so it gives the address.
  const phone = useCoarse()
  return (
    <>
      {phone ? (
        <CopyCommand command={CODE_PAGE} label="Copy the address" whole />
      ) : installed ? (
        <LinkButton href={APP_REMOTE_LINK} look="ink" block>
          Open Localix Code
        </LinkButton>
      ) : (
        <LinkButton href={MAC_DOWNLOAD} look="ink" block>
          Download for Mac
        </LinkButton>
      )}
      <FirstMore summary="Without the App">
        <CopyCommand command={JOIN_COMMAND} label="Copy the command" whole />
      </FirstMore>
    </>
  )
}
