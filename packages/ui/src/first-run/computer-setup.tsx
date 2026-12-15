/**
 * The one line a computer runs to join the account (TERM-122, no pairing code): it installs
 * localixd and signs it in, the browser opening on a desktop and a code elsewhere. Where a machine
 * of the account is in use, the line carries a key it made (`enrollKey`: one machine, one hour),
 * so the new one joins at once; where none could make one (not reached yet), the plain line, and
 * the new one joins by a code a device of the account approves. One short line above it, the
 * command on one line as it is typed, Copy inside its box.
 */
import { INSTALL_COMMAND } from '@localix-code/contracts'
import { useEffect, useState } from 'react'

import { CopyCommand } from '../controls/copy-command.tsx'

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
