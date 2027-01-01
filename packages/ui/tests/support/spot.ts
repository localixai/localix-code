/**
 * What the tests of the window over other apps stand on: an app, a machine that makes the
 * sessions it is asked for, and a shell that writes down what it is told.
 */
import type { Intent, SessionRow, SessionView } from '@localix-code/contracts'
import { sessionId } from '@localix-code/contracts'
import { EMPTY_STATE } from '@localix-code/view'

import { createDrafts } from '../../src/page/drafts.ts'
import type { PageStore } from '../../src/page/store.ts'
import type { SpotTalk } from '../../src/spot/spot-talk.ts'
import type { SpotApp, SpotNow, SpotPort, SpotTold } from '../../src/spot/spot-port.ts'

export const NOW: SpotNow = {
  session: null,
  project: '/w/shop',
  folder: '/w/shop',
  harness: 'codex',
  options: [{ option: 'model', value: 'codex/large' }],
}
/** The model of `NOW`, as a chat made of it says it. */
const MODEL = {
  kind: 'select',
  id: 'model',
  name: 'Model',
  category: 'model',
  value: 'codex/large',
  choices: { groups: [] },
}
export const MAIL: SpotApp = { id: 'com.apple.mail', name: 'Mail' }

/** The window opened over an app, by the shortcut where nothing else is said. */
export const opened = (
  app: SpotApp = MAIL,
  opening = 1,
  from: string | null = null,
  asked = true,
): Extract<SpotTold, { kind: 'opened' }> => ({
  kind: 'opened',
  opening,
  from,
  asked,
  app,
  now: NOW,
})

const known = (of: string) => {
  const id = sessionId(of)
  if (id === null) throw new Error('fixture id rejected')
  return id
}

/** A machine that makes each session it is asked for, and the page's store over it. */
export function machine() {
  const posted: Intent[] = []
  const listeners = new Set<() => void>()
  let made = 0
  let view = { ...EMPTY_STATE, connection: { ...EMPTY_STATE.connection, phase: 'ready' as const } }
  let route: ReturnType<PageStore['snapshot']>['route'] = { kind: 'home' }
  const tell = () => {
    for (const listener of listeners) listener()
  }
  /** A chat is open on the page. */
  const opens = (of: string) => {
    const id = known(of)
    const session = {
      id,
      items: [],
      options: [MODEL],
      harness: { id: 'codex', name: 'Codex' },
      turn: { state: 'idle' },
    } as unknown as SessionView
    view = { ...view, open: { ...view.open, [id]: session } }
    route = { kind: 'session', session: id }
    tell()
  }
  const answer = () => opens(`s${(made += 1)}`)
  /** All the chats there are, the last one written in first. */
  const lists = (chats: readonly (Omit<Partial<SessionRow>, 'id'> & { readonly id: string })[]) => {
    const sessions = chats.map((chat, at) => {
      const times = { updatedAt: 9 - at, orderAt: 9 - at, createdAt: 0 }
      const row = { title: chat.id, cwd: '/w/shop', harness: null, turn: 'idle', ...times }
      return { ...row, ...chat, id: known(chat.id) } as SessionRow
    })
    view = { ...view, sessions, listing: 'complete' }
    tell()
  }
  const drafts = createDrafts({}, () => undefined)
  const store = {
    host: {
      post: (intent: Intent) => posted.push(intent),
      signal: () => undefined,
      readDraft: drafts.read,
      writeDraft: drafts.write,
      followDrafts: drafts.follow,
    },
    subscribe: (listener: () => void) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    snapshot: () => ({ view, route, asked: null }),
  } as unknown as PageStore
  return {
    store,
    posted,
    answer,
    opens,
    closes: (id: string) => {
      const { [known(id)]: _, ...open } = view.open
      view = { ...view, open }
    },
    lists,
    of: (type: Intent['type']) => posted.filter((intent) => intent.type === type),
    /** Something of a session is told anew. */
    tells: (id: string, next: Partial<SessionView>) => {
      const at = sessionId(id)
      const session = at === null ? undefined : view.open[at]
      if (at === null || session === undefined) throw new Error('no session')
      view = { ...view, open: { ...view.open, [at]: { ...session, ...next } } }
      tell()
    },
    writes: (id: string, text: string) => drafts.write(id, { text, parts: [] }),
    written: (id: string) => drafts.read(id).text,
    goes: (phase: 'ready' | 'stopped') => {
      view = { ...view, open: {}, connection: { ...view.connection, phase } } as typeof view
      tell()
    },
  }
}

export function shell() {
  const called: string[] = []
  let heard: ((told: SpotTold) => void) | null = null
  const port: SpotPort = {
    hear: (hears) => {
      heard = hears
      return () => undefined
    },
    icon: () => Promise.resolve('data:image/png;base64,aGk='),
    size: () => undefined,
    open: (from, asked) => void called.push(`open ${from}${asked ? '' : ' unasked'}`),
    bring: (app, from) => void called.push(`bring ${app.name} ${from}`),
    parts: () => undefined,
    drag: () => void called.push('drag'),
    leave: (_opening, how) => void called.push(how),
    home: (session, folder, front) =>
      void called.push(`home ${session} ${folder}${front ? ' front' : ''}`),
    allow: () => undefined,
    voices: () => undefined,
    warn: (text) => void called.push(`warn ${text}`),
  }
  return { port, called, tell: (told: SpotTold) => heard?.(told) }
}

export const turns = async () => {
  for (let at = 0; at < 6; at += 1) await Promise.resolve()
}

/** The person's own words go from the window. */
export async function says(talk: SpotTalk, words = 'What is it?'): Promise<void> {
  const { session } = talk.state()
  if (session === null) throw new Error('the window has no session')
  const parts = [{ kind: 'text', text: words }] as const
  talk.post({ type: 'prompt', session, key: 'k' as never, parts })
  await turns()
}
