/**
 * The page's errors to Sentry (TERM-150), when its build names a project (`VITE_SENTRY_DSN`, as
 * the account cabinet's build takes it; `app/vite.config.ts` puts it in `LOCALIX_SENTRY_DSN`):
 * uncaught errors and unhandled rejections (the SDK's own handlers), with the page's release; and
 * one message each time the way in stops where a person is stuck (the gate stopped for good, or
 * this device refused, which is a computer that did not let it in), carrying its kind alone; and
 * one each time a refusal the daemon gave is shown to a person as a line of its own (a chat that
 * did not start, a message not sent), carrying the request's method and code alone, once per pair
 * in a page's life: never its params, a path, a prompt or a reply.
 * Nothing that names a person goes: no user, cookies, headers, bodies, query or breadcrumbs of what
 * was typed or pressed (the SDK's data collection all off: its version of no default PII), the
 * page's place cut from its address, and an address, a home folder's path or a token cut from
 * every text. No session replay and no tracing. Without the variable nothing is started or sent.
 */
import type { ErrorEvent } from '@sentry/react'
import * as Sentry from '@sentry/react'

import type { GateView } from './account-gate.ts'

declare const LOCALIX_SENTRY_DSN: string | undefined
declare const LOCALIX_RELEASE: string | undefined

/** Where a person is stuck on the way in, as the gate says it. */
export type Stuck = 'stopped' | 'refused'

/** Which views of the gate leave a person stuck: a stop that mends itself as the page wakes
 *  (`resumes`, out of reach) is no one's to report. */
const STUCK: { readonly [A in GateView['at']]: (view: GateView) => Stuck | null } = {
  sign_in: () => null,
  working: () => null,
  checking: () => null,
  enrol: () => null,
  refused: () => 'refused',
  stopped: (view) => ('resumes' in view && view.resumes ? null : 'stopped'),
  open: () => null,
}

export const stuckOf = (view: GateView): Stuck | null => STUCK[view.at](view)

/** What of a text could name a person, each with what stands in its place. */
const PERSONAL: readonly (readonly [RegExp, string])[] = [
  [/[^\s@"'<>]+@[^\s@"'<>]+\.[A-Za-z]{2,}/g, '<address>'],
  [/(?:\/Users|\/home)\/[^\s/"']+/g, '<home>'],
  [/[A-Za-z]:\\Users\\[^\s\\"']+/g, '<home>'],
  [/\beyJ[\w-]{4,}\.[\w-]+\.[\w-]+/g, '<token>'],
]

/** `text` with every address, home folder and token cut out. */
export const scrub = (text: string): string =>
  PERSONAL.reduce((said, [pattern, put]) => said.replace(pattern, put), text)

/** The page's address without its query and fragment (the place: opaque ids, but a person's). */
const bare = (url: string): string => url.replace(/[?#].*$/, '')

/** `event` with nothing that names a person. */
export function scrubbed(event: ErrorEvent): ErrorEvent {
  const { user: _user, ...rest } = event
  const url = rest.request?.url
  return {
    ...rest,
    ...(rest.message === undefined ? {} : { message: scrub(rest.message) }),
    ...(rest.request === undefined
      ? {}
      : { request: { ...rest.request, ...(url === undefined ? {} : { url: bare(url) }) } }),
    ...(rest.exception?.values === undefined
      ? {}
      : {
          exception: {
            ...rest.exception,
            values: rest.exception.values.map((value) =>
              value.value === undefined ? value : { ...value, value: scrub(value.value) },
            ),
          },
        }),
  }
}

/** The origin a project's address sends to, without its key; null for no address. */
export function ingestOf(dsn: string): string | null {
  try {
    return dsn === '' ? null : new URL(dsn).origin
  } catch {
    return null
  }
}

let started = false

/** Starts sending, where the build names a project. */
export function startErrors(): void {
  const dsn = typeof LOCALIX_SENTRY_DSN === 'string' ? LOCALIX_SENTRY_DSN : ''
  if (ingestOf(dsn) === null) return
  Sentry.init({
    dsn,
    release: `localix-code-web@${typeof LOCALIX_RELEASE === 'string' ? LOCALIX_RELEASE : 'dev'}`,
    dataCollection: {
      userInfo: false,
      cookies: false,
      httpHeaders: false,
      httpBodies: [],
      urlQueryParams: false,
      stackFrameVariables: false,
    },
    integrations: (defaults) => defaults.filter((each) => each.name !== 'Breadcrumbs'),
    tracesSampleRate: 0,
    beforeSend: scrubbed,
  })
  started = true
}

/** Tells Sentry the way in stopped where a person is stuck, by its kind alone. */
function tellStuck(kind: Stuck): void {
  if (started) Sentry.captureMessage('The way in stopped', { level: 'warning', tags: { kind } })
}

/** What the way in is followed by: its view now and each change. */
interface Followed {
  readonly view: () => GateView
  readonly subscribe: (listener: (view: GateView) => void) => () => void
}

/** Tells `tell` each time the way in comes to a stop where a person is stuck, once per stop. */
export function followStuck(gate: Followed, tell: (kind: Stuck) => void = tellStuck): void {
  let was = stuckOf(gate.view())
  if (was !== null) tell(was)
  gate.subscribe((view) => {
    const now = stuckOf(view)
    if (now !== null && now !== was) tell(now)
    was = now
  })
}

/** Tells `send` of each method and code a refusal shown to a person came from, once per pair. */
export function refusalTeller(
  send: (method: string, code: number) => void,
): (method: string, code: number) => void {
  const told = new Set<string>()
  return (method, code) => {
    const pair = `${method} ${code}`
    if (told.has(pair)) return
    told.add(pair)
    send(method, code)
  }
}

/** Tells Sentry of a refusal a person was shown, by its method and code alone. */
export const tellRefused = refusalTeller((method, code) => {
  if (started)
    Sentry.captureMessage('A request was refused', {
      level: 'warning',
      tags: { method, code: String(code) },
    })
})
