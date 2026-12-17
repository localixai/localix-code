/**
 * Remote access of the computer the window runs on (TERM-150), each state a story: the composer's
 * quick switch off and on (signed in, on a host that runs the computer, as the Mac app and the
 * editor's panel are), and a turn running past a minute with remote access off, which offers it
 * once under the turn's time; and the switch while the Localix Account is signed out, which offers
 * the sign-in that turns it on. The flags are known and nothing was answered yet, so each shows.
 */
import type { AccountState, RemoteAccessView, ViewState } from '@localix-code/contracts'

import { COMPOSER_STORIES } from './composer-story.ts'
import { session } from './fixtures.ts'
import { longTurn } from './long-turn.ts'
import type { Story } from './story-types.ts'

const OFF: RemoteAccessView = { on: false, link: 'offline' }
const ON: RemoteAccessView = { on: true, link: 'connected' }

/** `state` with its account `account` (signed in unless named), its computer's remote access
 *  `remote`, and no question of it answered. */
function withRemote(
  state: ViewState,
  remote: RemoteAccessView,
  account: AccountState = 'signedIn',
): ViewState {
  const email = account === 'signedIn' ? 'ana@example.com' : null
  return {
    ...state,
    connection: { ...state.connection, phase: 'ready' },
    account: { ...state.account, state: account, email, remote },
    flags: { ...state.flags },
  }
}

/** The composer's story with remote access `remote`, its account `account`. */
function composerWith(now: number, remote: RemoteAccessView, account?: AccountState): Story {
  const base = COMPOSER_STORIES['composer']?.(now)
  if (base === undefined) throw new Error('no composer story')
  return { ...base, state: withRemote(base.state, remote, account) }
}

/** A turn at work for two minutes, remote access off: the hint shows under its time. */
function hintStory(now: number): Story {
  const base = COMPOSER_STORIES['composer']?.(now)
  if (base === undefined) throw new Error('no composer story')
  const turn = { state: 'running' as const, since: now - 125_000, stopReason: null }
  const open = session('s1', longTurn(now), { turn })
  return {
    state: { ...withRemote(base.state, OFF), open: { [open.id]: open } },
    route: { kind: 'session', session: open.id },
    beats: [],
  }
}

export const REMOTE_STORIES: Readonly<Record<string, (now: number) => Story>> = {
  'remote-off': (now) => composerWith(now, OFF),
  'remote-on': (now) => composerWith(now, ON),
  'remote-signed-out': (now) => composerWith(now, OFF, 'signedOut'),
  'remote-hint': (now) => hintStory(now),
}
