/**
 * A call as the shelf over other apps has it (`shelf/shelf-live.tsx`): whom it is with, how it goes, what is said, and what is asked, which the bar
 * puts itself. The voice is the chat's own, which goes on behind the bar (`spot-window.tsx`): its composer is the microphone.
 */
import type { ViewState } from '@localix-code/contracts'
import { useMemo } from 'react'

import { BUSY, sessionTitle } from '../../lib/session-facts.ts'
import type { OnCall, ShelfItem } from '../../shelf/shelf-item.ts'
import { CallClock, phaseOf, useVoiceOf } from '../../voice/call-parts.tsx'
import { endCall, holdCall, useCallNow } from '../../voice/call.ts'
import { saysOf } from './spot-face.ts'
import { shownSession } from './spot-shown.ts'
import type { SpotTalk } from './spot-talk.ts'

/** What another session asks meanwhile, once that is known here and where they want to hear of it. */
const asksElse = (
  { settings }: Pick<ViewState, 'settings'>,
  items: readonly ShelfItem[],
  own: string,
): ShelfItem | undefined =>
  settings.notifications === 'off'
    ? undefined
    : items.find(({ id, asks, answers }) => id !== own && (asks ?? answers) !== undefined)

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
  return useMemo(() => {
    if (call === null) return null
    const row = view.sessions.find(({ id }) => id === call.session)
    const busy = session !== undefined && BUSY[session.turn.state]
    const phase = phaseOf(call, busy, voice.isListening)
    const answer = session === undefined ? null : saysOf(shownSession(session).items)
    const isHeard = voice.words !== '' && !call.held
    const item = items.find(({ id }) => id === call.session)
    const asks = item?.is === 'asks' ? item : asksElse(view, items, call.session)
    return {
      of: call.session,
      item,
      asks,
      name: row === undefined ? 'On a call' : sessionTitle(row),
      phase,
      clock: <CallClock call={call} />,
      says: call.held ? '' : isHeard ? voice.words : phase === 'speaks' ? (answer ?? '') : '',
      isHeard,
      hold: () => holdCall(!call.held),
      end: endCall,
      ...(dictation === null ? {} : { loud: dictation.onLoud }),
    }
  }, [call, session, view, voice, dictation, items])
}
