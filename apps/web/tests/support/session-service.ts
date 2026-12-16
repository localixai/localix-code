/**
 * A fake of Localix Code's session service for the Web's account tests, speaking the server's
 * `docs/SESSION.md` over a `fetch`: who is signed in, the account's machines, a ticket, keep and
 * sign-out under `/code/auth`, each answer or refusal as the contract states it, and every request
 * kept as it was asked.
 */
import type { AccountMachine } from '../../src/host/account-machines.ts'
import { MachinesError } from '../../src/host/account-machines.ts'

export const BASE = '/code/auth'
const RELAY = 'http://localhost:8787/relay'
/** The deadline the service tells first, in unix seconds. */
export const DEADLINE = 1_800_000_000
const TICKET = Buffer.from(new Uint8Array(32).fill(7)).toString('base64url')
const DIGEST = Buffer.from(new Uint8Array(32).fill(9)).toString('base64url')

interface Asked {
  readonly path: string
  readonly init: RequestInit
}

/** An answer as the test gives it: a status and a JSON body, or none (204). */
interface Answer {
  readonly status: number
  readonly body?: unknown
}

export interface FakeService {
  signedIn: boolean
  /** False: every request fails as a network does. */
  reachable: boolean
  profile: Record<string, unknown>
  /** The account's machines; a `MachinesError` is answered with its status as a refusal. */
  machines: () => Promise<readonly AccountMachine[]>
  /** The next answers of a path (`/session`, `/ticket`, …), before its own. */
  readonly next: Map<string, Answer[]>
  readonly asked: Asked[]
  readonly fetch: typeof fetch
}

/** The error code the contract gives each refusal's status. */
const CODES: Readonly<Record<number, string>> = {
  400: 'malformed',
  401: 'signed_out',
  403: 'untrusted',
  502: 'relay',
  503: 'unavailable',
}

const json = (answer: Answer): Response =>
  answer.body === undefined
    ? new Response(null, { status: answer.status })
    : new Response(JSON.stringify(answer.body), {
        status: answer.status,
        headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
      })

const refusal = (status: number): Answer => ({
  status,
  body: { error: CODES[status] ?? 'unavailable' },
})

async function machinesAnswer(service: FakeService): Promise<Answer> {
  if (!service.signedIn) return refusal(401)
  try {
    return { status: 200, body: await service.machines() }
  } catch (error) {
    if (error instanceof MachinesError) return refusal(error.status)
    throw error
  }
}

/** Each path's own answer, signed in or not. */
const OWN: Readonly<Record<string, (service: FakeService) => Answer | Promise<Answer>>> = {
  '/session': (service) => ({
    status: 200,
    body: service.signedIn
      ? {
          signedIn: true,
          account: { issuer: 'http://localhost:8787', sub: 'person-1' },
          relay: RELAY,
          client: 'code-web',
          profile: service.profile,
        }
      : { signedIn: false },
  }),
  '/machines': machinesAnswer,
  '/ticket': (service) =>
    service.signedIn
      ? {
          status: 200,
          body: { ticket: TICKET, tokenDigest: DIGEST, expiresIn: 30, deadline: DEADLINE },
        }
      : refusal(401),
  '/keep': (service) =>
    service.signedIn ? { status: 200, body: { deadline: DEADLINE + 600 } } : refusal(401),
  '/signout': (service) => {
    service.signedIn = false
    return { status: 204 }
  },
}

export function fakeService(machines: () => Promise<readonly AccountMachine[]>): FakeService {
  const service: FakeService = {
    signedIn: false,
    reachable: true,
    profile: {
      name: 'Ana Lima',
      email: 'ana@example.com',
      login: 'ana',
      picture: 'https://pictures.example/ana.png',
    },
    machines,
    next: new Map(),
    asked: [],
    fetch: (async (url: string | URL | Request, init: RequestInit = {}) => {
      const address = typeof url === 'string' ? url : url instanceof URL ? url.href : url.url
      const path = new URL(address, 'http://page.test').pathname.slice(BASE.length)
      service.asked.push({ path, init })
      if (!service.reachable) throw new TypeError('network')
      const queued = service.next.get(path)?.shift()
      if (queued) return json(queued)
      const own = OWN[path]
      return json(own ? await own(service) : { status: 404, body: { error: 'not_found' } })
    }) as typeof fetch,
  }
  return service
}
