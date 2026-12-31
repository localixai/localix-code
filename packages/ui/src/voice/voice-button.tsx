/**
 * The composer's microphone, the same in every host: a press begins to listen, and goes on after it. Held, it
 * listens for as long as it is held, and not after that though it had not opened yet. While the computer knows no language yet it asks which to bring first, or,
 * where they are on their way, says how far they are; where a message cannot be spoken at all, it is not there.
 */
import { IconButton } from '../controls/button.tsx'
import { VoiceDialog } from './voice-step.tsx'
import type { Dictate } from './dictation.ts'
import { isComing } from './languages.ts'
import { useVoice } from './voice-context.tsx'

/** Held longer than this, it is held on purpose. */
const HOLD_MS = 350

const always = (): boolean => true

/** Calls `over` as the press that begins with `down` ends one that was held, or is taken away by the system. The button
 *  gives its place to the wave: the hand's leaving is heard by the window. */
function followHold(down: Pick<PointerEvent, 'pointerId' | 'timeStamp'>, over: () => void): void {
  const ends = new AbortController()
  const { signal } = ends
  const follow = (how: 'pointerup' | 'pointercancel', least: number): void =>
    window.addEventListener(
      how,
      (event) => {
        if (event.pointerId !== down.pointerId) return
        ends.abort()
        if (event.timeStamp - down.timeStamp > least) over()
      },
      { signal },
    )
  follow('pointerup', HOLD_MS)
  // No press at all by then, however short.
  follow('pointercancel', -1)
}

export function VoiceButton(props: {
  readonly voice: Dictate
  /** Keep Escape and Enter in the field when the microphone gives way to Done. */
  readonly restore?: () => void
  /** What it says when pointed at, where there is more to say than its name. */
  readonly title?: string | undefined
  /** Whether a press now is one of the microphone, and not of what stood there a moment ago. */
  readonly isMeant?: () => boolean
}) {
  const { start, finish, asks, asked } = props.voice
  const isMeant = props.isMeant ?? always
  const here = useVoice()
  if (here === null) return null
  const knows = here.view.languages.length > 0
  return (
    <>
      <IconButton
        icon="mic"
        label="Speak"
        {...(props.title === undefined ? {} : { title: props.title })}
        onPointerDown={(event) => {
          if (!knows || event.button !== 0 || !isMeant()) return
          event.preventDefault()
          props.restore?.()
          followHold(event, finish)
          start()
        }}
        onClick={(event) => {
          // From the keyboard or an assistive tool no pointer began it.
          if ((knows && event.detail !== 0) || !isMeant()) return
          if (knows) props.restore?.()
          start()
        }}
      />
      <VoiceDialog
        open={asks}
        at={here.view.packs.some(isComing) ? 'words' : 'languages'}
        close={asked}
      />
    </>
  )
}
