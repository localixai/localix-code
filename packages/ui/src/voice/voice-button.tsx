/**
 * The composer's microphone, the same in every host: a press begins to listen, and goes on after it. Held, it
 * listens for as long as it is held, and not after that though it had not opened yet. While the computer knows no language yet it asks which to bring first; where
 * a message cannot be spoken at all, it is not there. Shut by who talks by voice it is struck through, and a press has it listen again.
 */
import { IconButton } from '../controls/button.tsx'
import { usePreferences } from '../lib/preferences.ts'
import { putToRest, useRests } from './rests.ts'
import { VoiceDialog } from './voice-step.tsx'
import type { Dictate } from './dictation.ts'
import { useVoice } from './voice-context.tsx'

/** Held longer than this, it is held on purpose. */
const HOLD_MS = 350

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
  /** What it says when pointed at, where there is more to say than its name. */
  readonly title?: string | undefined
}) {
  const { start, finish, asks, asked } = props.voice
  const here = useVoice()
  const byVoice = usePreferences().talksBy === 'voice'
  const isShut = useRests() && byVoice
  const speak = () => {
    putToRest(false)
    start()
  }
  if (here === null) return null
  const knows = here.view.languages.length > 0
  return (
    <>
      <IconButton
        icon={isShut ? 'mic-off' : 'mic'}
        label={isShut ? 'Listen Again' : 'Speak'}
        {...(isShut || props.title === undefined ? {} : { title: props.title })}
        onPointerDown={(event) => {
          if (!knows || event.button !== 0) return
          followHold(event, finish)
          speak()
        }}
        onClick={(event) => {
          // From the keyboard or an assistive tool no pointer began it.
          if (!knows || event.detail === 0) speak()
        }}
      />
      <VoiceDialog open={asks} close={asked} />
    </>
  )
}
