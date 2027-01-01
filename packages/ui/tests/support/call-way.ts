/** The other end of the call channel: a window that offers a call, or takes one once its microphone is ready. */
import { sessionId } from '@localix-code/contracts'

import { pageChannel } from '../../src/lib/page-channel.ts'
import type { Call } from '../../src/voice/call.ts'

const one = sessionId('s1')
if (one === null) throw new Error('no id')
export const CALL: Call = {
  session: one,
  begun: 1,
  since: 1,
  spent: 5000,
  held: false,
  small: false,
}

const wires = new Set<() => void>()
/** After each test, by the file that opened them. */
export function closeOthers(): void {
  for (const close of wires) close()
  wires.clear()
}

/** The app's other window; `call`: what it has when one is claimed. */
export function other(call: Call = CALL) {
  const wire = pageChannel('localix-call')
  const heard: unknown[] = []
  wire.hear((said) => {
    heard.push(said)
    const { ready } = said as { ready?: { id: string; claim: string } }
    if (ready?.id === 'other') wire.say({ grant: ready, call })
  })
  wires.add(wire.close)
  const says = (said: unknown) => (wire.say(said), told())
  const away = () => (heard.at(-1) as { away: { id: string } }).away.id
  const accepts = async () => {
    const ready = { id: away(), claim: 'small' }
    await says({ ready })
    await says({ here: true, ...ready })
    return ready.id
  }
  return { heard, says, away, accepts }
}
/** What one page says the others hear a moment later. */
export const told = () => Bun.sleep(20)
