/**
 * What the tests of a talk that is left stand on: places in apps by their names, and a window whose
 * talk is asked something and left, its agent done or still at work.
 */
import type { SessionView } from '@localix-code/contracts'

import type { Look } from '../../src/spot/spot-port.ts'
import { SpotTalk } from '../../src/spot/spot-talk.ts'
import { LOOK, machine, opened, shell, turns } from './spot.ts'

export const turn = (state: 'idle' | 'running'): Pick<SessionView, 'turn'> => ({
  turn: { state, since: null, stopReason: state === 'idle' ? 'end_turn' : null },
})
export const titled = (title: string, window = 'w1', text = LOOK.text): Look => ({
  text,
  window,
  spot: { ...LOOK.spot, window: { ...LOOK.spot.window, title } },
})
/** The same place in another app. */
export const inApp = (name: string, look: Look = LOOK): Look => ({
  ...look,
  window: name,
  spot: { ...look.spot, app: { id: name, name } },
})

export function begun(again?: () => Look | null, puts?: Parameters<typeof shell>[1]) {
  const at = machine()
  const sh = shell(again, puts)
  const due: (() => void)[] = []
  const wait = (run: () => void) => (due.push(run), () => undefined)
  const talk = new SpotTalk(at.store, sh.port, () => ['en'], wait)
  const now = () => [String(talk.state().session), talk.state().asked]
  /** Asked in a place and left; the agent goes on where nothing says it is done. */
  const asks = async (look: Look, desk: number, session: string, done: boolean) => {
    sh.tell(opened(look, desk))
    if (talk.state().session === null) at.answer()
    talk.press('fix')
    await turns()
    at.tells(session, turn('running'))
    if (done) at.tells(session, turn('idle'))
    talk.leave()
    at.answer()
  }
  return { ...at, ...sh, talk, now, asks, due }
}
