/**
 * What the tests of a talk that is left stand on: a window whose
 * talk is asked something and left, its agent done or still at work.
 */
import type { SessionView } from '@localix-code/contracts'

import { SpotTalk } from '../../src/small-window/spot/spot-talk.ts'
import { machine, opened, says, shell } from './spot.ts'

export const turn = (state: 'idle' | 'running'): Pick<SessionView, 'turn'> => ({
  turn: { state, since: null, stopReason: state === 'idle' ? 'end_turn' : null },
})

export function begun() {
  const at = machine()
  const sh = shell()
  const due: (() => void)[] = []
  const wait = (run: () => void) => (due.push(run), () => undefined)
  const talk = new SpotTalk(at.store, sh.port, wait)
  const now = () => String(talk.state().session)
  /** Asked over an app and left; the agent goes on where nothing says it is done. */
  const asks = async (opening: number, session: string, done: boolean) => {
    sh.tell(opened(opening))
    if (talk.state().session === null) at.answer()
    await says(talk)
    at.tells(session, turn('running'))
    if (done) at.tells(session, turn('idle'))
    talk.leave()
    at.answer()
  }
  return { ...at, ...sh, talk, now, asks, due }
}
