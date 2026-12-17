/**
 * A fake issuer for the session's tests: its token endpoint and revocation over a `fetch`, the
 * tab's store, and a clock whose one timer the test fires. Access tokens are JWTs whose payload
 * the page reads; their signature is never checked by the page.
 */
import type { SessionDeps, TabStore } from '../../src/host/session.ts'

export const jwt = (claims: object): string =>
  `e30.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.sig`

/** What the fake issuer answers and what it was asked. */
export interface Issuer {
  readonly asked: Record<string, string>[]
  readonly revoked: string[]
  /** The next answers, in order; once used up, a new token for each refresh. */
  readonly answers: { status: number; body: object }[]
  /** False: every request fails as a network does. */
  reachable: boolean
  /** How many tokens it issued. */
  issued: number
  /** What UserInfo answers; null, a 401. */
  profile: object | null
  /** The bearer tokens UserInfo was asked with. */
  readonly userinfo: string[]
}

export function fakeIssuer(): Issuer {
  return {
    asked: [],
    revoked: [],
    answers: [],
    reachable: true,
    issued: 0,
    profile: {
      sub: 'person-1',
      name: 'Ana Lima',
      email: 'ana@example.com',
      email_verified: true,
      preferred_username: 'ana',
      picture: 'https://pictures.example/ana.png',
    },
    userinfo: [],
  }
}

export function memoryStore(): TabStore & { readonly items: Map<string, string> } {
  const items = new Map<string, string>()
  return {
    items,
    getItem: (key) => items.get(key) ?? null,
    setItem: (key, value) => void items.set(key, value),
    removeItem: (key) => void items.delete(key),
  }
}

/** The issuer's answer to one token request. */
function answerOf(issuer: Issuer): Response {
  const next = issuer.answers.shift()
  if (next) return new Response(JSON.stringify(next.body), { status: next.status })
  issuer.issued += 1
  const n = issuer.issued
  const access = jwt({ sub: 'person-1', exp: 10_000 + n, aud: 'http://localhost:8787/relay' })
  return Response.json({ access_token: access, refresh_token: `r${n}`, expires_in: 600 })
}

/** The session's deps over `issuer`, with the clock at `clock.now` and its timer in `clock.due`. */
export function issuerDeps(
  issuer: Issuer,
  store: TabStore,
  clock: { now: number; due: { at: number; run: () => void } | null },
  heard: string[],
): SessionDeps {
  const fetcher = (url: string, init?: RequestInit): Promise<Response> => {
    if (!issuer.reachable) return Promise.reject(new TypeError('network'))
    const body = init?.body instanceof URLSearchParams ? init.body : new URLSearchParams()
    const form = Object.fromEntries(body)
    if (url.endsWith('/oauth/userinfo')) {
      const bearer = new Headers(init?.headers).get('authorization') ?? ''
      issuer.userinfo.push(bearer.replace(/^Bearer /, ''))
      return Promise.resolve(
        issuer.profile === null
          ? new Response('{}', { status: 401 })
          : Response.json(issuer.profile),
      )
    }
    if (url.endsWith('/oauth/revoke')) {
      issuer.revoked.push(form['token'] ?? '')
      return Promise.resolve(Response.json({}))
    }
    issuer.asked.push(form)
    return Promise.resolve(answerOf(issuer))
  }
  return {
    config: {
      issuer: 'http://localhost:8787',
      relay: 'http://localhost:8787/relay',
      clientId: 'localix-web',
      ways: ['github'],
      page: 'http://localhost:8787/code',
    },
    fetch: fetcher,
    store,
    now: () => clock.now,
    at: (at, run) => {
      const due = { at, run }
      clock.due = due
      return () => {
        if (clock.due === due) clock.due = null
      }
    },
    random: (bytes) => new Uint8Array(bytes).fill(7),
    sha256: (data) =>
      crypto.subtle.digest('SHA-256', data as BufferSource).then((d) => new Uint8Array(d)),
    refreshed: () => heard.push('refreshed'),
    signedOut: (refused) => heard.push(refused ? 'ended' : 'signed out'),
  }
}
