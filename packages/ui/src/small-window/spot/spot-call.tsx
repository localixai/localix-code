/**
 * A call as the shelf over other apps has it (`shelf/shelf-live.tsx`): whom it is with, how it goes, what is said, and what is asked, which the bar
 * puts itself. The voice is the chat's own, which goes on behind the bar (`spot-window.tsx`): its composer is the microphone.
 */
import type { SessionId, SessionView, ViewState } from '@localix-code/contracts'
import { useMemo } from 'react'

import { BUSY, sessionTitle } from '../../lib/session-facts.ts'
import type { OnCall, ShelfItem } from '../../shelf/shelf-item.ts'
import { CallClock, phaseOf, useVoiceOf } from '../../voice/call-parts.tsx'
import type { Call } from '../../voice/call.ts'
import { endCall, holdCall, useCallNow } from '../../voice/call.ts'
import { useHeardNow } from '../../voice/stop-ear.ts'
import { saysOf } from './spot-face.ts'
import { shownSession } from './spot-shown.ts'
import type { SpotTalk } from './spot-talk.ts'

/** No session is called so: with no call nobody is heard. */
const NOBODY = '' as SessionId

/** What another session asks meanwhile, once that is known here and where they want to hear of it. */
const asksElse = (
  { settings }: Pick<ViewState, 'settings'>,
  items: readonly ShelfItem[],
  own: string,
): ShelfItem | undefined =>
  settings.notifications === 'off'
    ? undefined
    : items.find(({ id, isAsked }) => id !== own && isAsked === true)

/** What goes on, and what is said: the person's words as they are heard, before the answer that is read aloud; on hold, nothing. */
function saidOn(
  call: Call,
  session: SessionView | undefined,
  { words, isListening }: ReturnType<typeof useVoiceOf>,
): Pick<OnCall, 'phase' | 'says' | 'isHeard'> {
  if (words !== '' && !call.held) return { phase: 'listens', says: words, isHeard: true }
  const busy = session !== undefined && BUSY[session.turn.state]
  const phase = phaseOf(call, busy, isListening)
  const isAloud = phase === 'speaks' && session !== undefined
  const says = isAloud ? saysOf(shownSession(session).items) : null
  return { phase, says: says ?? '', isHeard: false }
}

/** The call as the shelf shows it; the microphone is the chat's own, which tells what is heard. */
export function useOnCall(
  view: ViewState,
  talk: SpotTalk,
  items: readonly ShelfItem[],
): OnCall | null {
  const call = useCallNow()
  const session = call === null ? undefined : view.open[call.session]
  const dictation = talk.voice.now()?.dictation ?? null
  const voice = useVoiceOf(dictation)
  // At work another microphone is open (`voice/stop-ear.ts`): what it hears is theirs all the same, and is seen.
  const over = useHeardNow(call?.session ?? NOBODY)
  return useMemo(() => {
    if (call === null) return null
    const row = view.sessions.find(({ id }) => id === call.session)
    const item = items.find(({ id }) => id === call.session)
    const asks = item?.is === 'asks' ? item : asksElse(view, items, call.session)
    return {
      of: call.session,
      item,
      asks,
      name: row === undefined ? 'On a call' : sessionTitle(row),
      ...saidOn(call, session, { ...voice, words: voice.words || over || '' }),
      clock: <CallClock call={call} />,
      hold: () => holdCall(!call.held),
      end: endCall,
      ...(dictation === null ? {} : { loud: dictation.onLoud }),
    }
  }, [call, session, view, voice, over, dictation, items])
}
