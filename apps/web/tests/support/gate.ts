/**
 * The gate's set-up for its tests: a fake issuer, one machine on, an enrolment that asks, shows
 * its code and ends as told, and the page's address moved as the issuer would move it.
 */
import type { Enrolled } from '@localix-code/transport-relay'

import type { GateDeps, GateView } from '../../src/host/account-gate.ts'
import { AccountGate } from '../../src/host/account-gate.ts'
import type { AccountMachine } from '../../src/host/account-machines.ts'
import { fakeIssuer, issuerDeps, memoryStore } from './issuer.ts'

export const ORIGIN = 'http://127.0.0.1:5312'
export const UNREACHABLE = 'Your Localix Account can’t be reached right now.'
export const DESK: AccountMachine = {
  device: 'a'.repeat(32),
  name: 'desk',
  hostname: 'd',
  version: '1',
  since: 1,
}

export function setUp(
  machines: () => Promise<readonly AccountMachine[]>,
  joined: Enrolled = 'joined',
) {
  const issuer = fakeIssuer()
  const clock = { now: 0, due: null }
  const session = issuerDeps(issuer, memoryStore(), clock, [])
  const seen: GateView[] = []
  const went: string[] = []
  let href = `${ORIGIN}/`
  const deps: GateDeps = {
    session,
    origin: ORIGIN,
    href: () => href,
    go: (address) => went.push(address),
    machines: () => machines(),
    enroll: ({ asking, show }) => {
      asking()
      show(482_913)
      return Promise.resolve(joined)
    },
  }
  const gate = new AccountGate(deps)
  gate.subscribe((view) => seen.push(view))
  const back = () => {
    const state = new URL(went.at(-1) ?? '').searchParams.get('state') ?? ''
    href = `${ORIGIN}/?code=c1&state=${state}`
  }
  const forge = () => {
    href = `${ORIGIN}/?code=c1&state=not-this-one`
  }
  return { gate, seen, went, back, forge, deps, issuer }
}
