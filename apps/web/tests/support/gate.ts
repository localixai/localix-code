/**
 * The gate's set-up for its tests, over each way to the account (`PATHS`): the page that holds its
 * own tokens against a fake issuer (`bearer`), and the Web through a fake session service
 * (`service`). Each has one machine on, an enrolment that asks, shows its code and ends as told,
 * and the page's address moved as the issuer or the service would move it.
 */
import type { Enrolled } from '@localix-code/transport-relay'

import type { GateDeps, GateView } from '../../src/host/account-gate.ts'
import { AccountGate } from '../../src/host/account-gate.ts'
import type { Computer } from '@localix-code/contracts'

import type { AccountWay, WayHooks } from '../../src/host/account-port.ts'
import { serviceWay } from '../../src/host/service-account.ts'
import { tokenWay } from '../../src/host/token-account.ts'
import type { Issuer } from './issuer.ts'
import { fakeIssuer, issuerDeps, memoryStore } from './issuer.ts'
import type { FakeService } from './session-service.ts'
import { BASE, fakeService } from './session-service.ts'

const ORIGIN = 'http://127.0.0.1:5312'
export const UNREACHABLE = 'Your Localix Account can’t be reached right now.'
export const ENDED = 'Your sign-in has ended. Sign in again.'
/** A computer on its link that admits by the account's log: this device joins the log for it. */
export const DESK: Computer = {
  device: 'a'.repeat(32),
  name: 'desk',
  hostname: 'd',
  platform: 'macos',
  version: '1',
  admission: 'log',
  remote: true,
  online: true,
  seen: 1,
  noise: 'n'.repeat(43),
  since: 1,
}

type Machines = () => Promise<readonly Computer[]>

/** How a path is set up: its way to the account and how the person's browser comes back. */
interface Way {
  readonly way: (hooks: WayHooks) => AccountWay
  /** The answer of a sign-in that went, at the page's address `went`'s last left for. */
  readonly back: (went: readonly string[]) => string
  /** An answer for no sign-in of this page. */
  readonly forged: string
  /** An answer that the sign-in the page left by `went` was refused with `code`. */
  readonly refused: (went: readonly string[], code: string) => string
  /** Whether a sign-in address asks for nothing to be shown. */
  readonly quiet: (address: string) => boolean
  readonly issuer?: Issuer
  readonly service?: FakeService
}

const stateOf = (went: readonly string[]): string =>
  new URL(went.at(-1) ?? '', ORIGIN).searchParams.get('state') ?? ''

function bearerWay(machines: Machines): Way {
  const issuer = fakeIssuer()
  const store = memoryStore()
  return {
    way: (hooks) =>
      tokenWay({ ...issuerDeps(issuer, store, { now: 0, due: null }, []), ...hooks }, ORIGIN, {
        list: () => machines(),
        // An old relay's answer: the list, with no revision to hold it at.
        watch: async () => ({ computers: await machines(), revision: null }),
        forget: () => Promise.resolve('removed'),
        renew: () => Promise.resolve(0),
      }),
    back: (went) => `${ORIGIN}/?code=c1&state=${stateOf(went)}`,
    forged: `${ORIGIN}/?code=c1&state=not-this-one`,
    refused: (went, code) => `${ORIGIN}/?error=${code}&state=${stateOf(went)}`,
    quiet: (address) => new URL(address).searchParams.get('prompt') === 'none',
    issuer,
  }
}

function serviceSide(machines: Machines): Way {
  const service = fakeService(machines)
  return {
    way: (hooks) =>
      serviceWay({
        fetch: service.fetch,
        base: BASE,
        ways: ['github'],
        here: () => `${ORIGIN}/code/`,
        home: '/code/',
        now: () => 0,
        at: () => () => undefined,
        device: () => Promise.resolve('d'.repeat(32)),
        hooks,
      }),
    back: () => {
      // The service set its cookie and sent the person back to the page's path, as it was.
      service.signedIn = true
      return `${ORIGIN}/code/`
    },
    forged: `${ORIGIN}/?signin=forged`,
    refused: (_went, code) => `${ORIGIN}/code/?signin=${code}`,
    quiet: (address) => new URL(address, ORIGIN).searchParams.get('quiet') === '1',
    service,
  }
}

/** How one way to the account is set up for a test. */
export type Made = (machines: Machines) => Way

/** Each way to the account the gate is run over. */
export const PATHS = [
  { name: 'bearer', made: bearerWay },
  { name: 'service', made: serviceSide },
] as const

export function setUp(machines: Machines, joined: Enrolled = 'joined', made: Made = bearerWay) {
  const side = made(machines)
  const seen: GateView[] = []
  const went: string[] = []
  let href = `${ORIGIN}/`
  const account = side.way({
    refreshed: () => undefined,
    // The session's end is told to the last gate made (`withDeps`).
    signedOut: (refused) => told.sessionEnded(refused),
  })
  const deps: GateDeps = {
    account,
    href: () => href,
    go: (address) => went.push(address),
    enroll: ({ asking, show }) => {
      asking()
      show(482_913)
      return Promise.resolve(joined)
    },
  }
  const gate: AccountGate = new AccountGate(deps)
  let told = gate
  gate.subscribe((view) => seen.push(view))
  return {
    gate,
    /** A gate over these deps with `over` in place, the one the session's end is told to. */
    withDeps: (over: Partial<GateDeps>): AccountGate => {
      told = new AccountGate({ ...deps, ...over })
      return told
    },
    seen,
    went,
    deps,
    issuer: side.issuer,
    service: side.service,
    back: () => {
      href = side.back(went)
    },
    forge: () => {
      href = side.forged
    },
    /** The address of an answer refused with `code`, for the last sign-in. */
    refused: (code: string) => side.refused(went, code),
    /** The query of the `n`th address the page left for. */
    params: (n: number) => new URL(went[n] ?? '', ORIGIN).searchParams,
    quiet: side.quiet,
  }
}
