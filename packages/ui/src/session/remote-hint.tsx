/**
 * The hint at the moment it is needed (TERM-150): a turn that has run longer than a minute, on a
 * computer whose remote access is off and that this window can turn on
 * (`machines/remote-access.tsx`), shows one quiet line under the turn's own time: "Turn on Remote
 * Access to follow this from your phone." with Turn On and a close glyph. Acted on or closed, a
 * page flag keeps it shut on every client of the computer, for good. The minute is the turn line's
 * own clock (`turn-line.tsx`): no timer here. Nothing shows on a phone's own server (there is no
 * other phone to follow it from) or before localixd has answered the flags.
 */
import { Button, IconButton } from '../controls/button.tsx'
import { usePageFlag } from '../flags.tsx'
import { REMOTE_FLAGS, REMOTE_WORDS, useRemoteAccess } from '../machines/remote-access.tsx'

/** How long a turn runs before remote access is offered. */
export const HINT_AFTER_MS = 60_000

export function RemoteHint() {
  const remote = useRemoteAccess()
  const done = usePageFlag(REMOTE_FLAGS.hint)
  // Signed out the globe is enough: one thing asks at a time.
  if (remote === null || remote.account !== 'in') return null
  if (remote.on || remote.phone || !done.known || done.on) return null
  return (
    <div className="lx-remote-hint" role="note">
      <span className="lx-remote-hint-words">{REMOTE_WORDS.hint}</span>
      <Button
        small
        onClick={() => {
          remote.set(true)
          done.set(true)
        }}
      >
        {REMOTE_WORDS.turnOn}
      </Button>
      <IconButton icon="cross" label="Close" size="sm" onClick={() => done.set(true)} />
    </div>
  )
}
