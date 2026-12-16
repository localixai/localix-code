/**
 * The sign-in-first steps alone (`?gate=<step>`, TERM-122), as a host shows them before its
 * window: each place of the account gate (`AccountGate`: the ways in, the wait, a stop), the
 * join's dialog the window shows over itself as this device is let in (`JoinAsk`: before and after
 * its code, and stopped), and the new chat of an account with no machine yet (`InstallFirst`),
 * over the whole frame. Presses go nowhere.
 */
import type { GateStage, JoinStage } from '@localix-code/ui'
import { AccountGate, InstallFirst, JoinAsk } from '@localix-code/ui'
import { createRoot } from 'react-dom/client'

const none = () => undefined

const STAGES: Readonly<Record<string, GateStage>> = {
  'sign-in': {
    kind: 'sign-in',
    signIn: { ways: ['github', 'google'], start: none },
    refused: null,
  },
  waiting: { kind: 'waiting', away: true },
  stopped: {
    kind: 'stopped',
    why: 'Your Localix Account can’t be reached right now.',
    resumes: true,
    retry: none,
    signOut: none,
  },
}

/** The join's dialog at each place, over the frame (`?gate=join…`). */
const JOINS: Readonly<Record<string, JoinStage>> = {
  join: { kind: 'asking', code: null, on: ['okak’s MacBook Pro'] },
  'join-code': { kind: 'asking', code: 48_213, on: ['okak’s MacBook Pro'] },
  'join-code-timed': {
    kind: 'asking',
    code: 48_213,
    on: ['okak’s MacBook Pro'],
    until: Date.now() + 47_000,
  },
  'join-limited': {
    kind: 'stopped',
    why: 'Your account asked too many times.',
    on: ['okak’s MacBook Pro'],
    again: none,
    retryAt: Date.now() + 7 * 60_000,
  },
  'join-stopped': {
    kind: 'stopped',
    why: 'The codes did not match. Try again and check the code on both.',
    on: ['okak’s MacBook Pro'],
    again: none,
  },
}

function drawn(step: string) {
  const stage = STAGES[step]
  if (stage) return <AccountGate stage={stage} />
  const join = JOINS[step]
  if (join) return <JoinAsk stage={join} self="this browser" hide={none} />
  const offline = step === 'offline' ? ['okak’s MacBook Pro'] : []
  return <InstallFirst offline={offline} add={none} />
}

export function drawGate(root: HTMLElement, step: string): void {
  root.className = 'lx-ground lx-viewport'
  createRoot(root).render(drawn(step))
}
