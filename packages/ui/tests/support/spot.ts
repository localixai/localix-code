/**
 * What the tests of the window over other apps stand on: a place in an app, a machine that makes the
 * sessions it is asked for, and a shell that writes down what it is told.
 */
import type { DraftPart, Intent, SessionRow, SessionView } from '@localix-code/contracts'
import { sessionId } from '@localix-code/contracts'
import { EMPTY_STATE } from '@localix-code/view'

import { createDrafts } from '../../src/page/drafts.ts'
import type { PageStore } from '../../src/page/store.ts'
import type { DeedId } from '../../src/spot/deeds.ts'
import { chipOf } from '../../src/spot/spot-scope.ts'
import type { SpotTalk } from '../../src/spot/spot-talk.ts'
import type { Look, SpotNow, SpotPort, SpotPut, SpotTold } from '../../src/spot/spot-port.ts'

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
export const LOOK: Look = {
  text: 'teh cat',
  window: 'w1',
  spot: {
    app: { id: 'com.apple.mail', name: 'Mail' },
    window: { title: 'Cats', file: null, address: null },
    path: [{ part: 'text', name: 'Message', value: 'teh cat', can: ['write'] }],
    chosen: { text: '', editable: true, files: [], rows: 0 },
    fields: 1,
  },
}

/** The window opened over a place, by the shortcut where nothing else is said. */
export const opened = (
  look: Look = LOOK,
  desk = 1,
  from: number | null = null,
  asked = true,
): Extract<SpotTold, { kind: 'opened' }> => ({
  kind: 'opened',
  desk,
  from,
  asked,
  look,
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

/** `again`: what the shell sees as it looks again; `goes`: where it is once an app is opened by its name. */
export function shell(
  again: () => Look | null = () => null,
  goes: (app: string) => { readonly desk: number; readonly look: Look } = () => ({
    desk: 9,
    look: LOOK,
  }),
  puts: () => SpotPut = () => ({ kind: 'done' }),
) {
  const called: string[] = []
  let heard: ((told: SpotTold) => void) | null = null
  const port: SpotPort = {
    hear: (hears) => {
      heard = hears
      return () => undefined
    },
    around: () => {
      called.push('around')
      return Promise.resolve({ before: 'Do you like it?', after: '', page: '' })
    },
    again: (desk, any) => {
      called.push(`again ${desk}${any ? ' any' : ''}`)
      return Promise.resolve(again())
    },
    icon: () => Promise.resolve('data:image/png;base64,aGk='),
    commands: () => Promise.resolve([]),
    choose: (_desk, path) => {
      called.push(`choose ${path.join(' › ')}`)
      return Promise.resolve()
    },
    files: () => Promise.resolve(['prices.md']),
    shot: () => Promise.resolve({ kind: 'shot', mime: 'image/jpeg', data: 'aGk=' }),
    put: (_desk, text, how) => {
      called.push(`put ${how} ${text}`)
      return Promise.resolve(puts())
    },
    size: () => undefined,
    open: (from, asked) => void called.push(`open ${from}${asked ? '' : ' unasked'}`),
    go: (app, quiet) => {
      called.push(`go ${app}${quiet ? ' quiet' : ''}`)
      return Promise.resolve(goes(app))
    },
    where: (desk) => {
      called.push(`where ${desk}`)
      return Promise.resolve(goes('').look)
    },
    drag: () => void called.push('drag'),
    leave: (_desk, stays) => void called.push(stays ? 'folds' : 'leave'),
    release: (desk) => void called.push(`release ${desk}`),
    silent: (desk) => void called.push(`silent ${desk}`),
    bring: (desk) => void called.push(`bring ${desk}`),
    home: (session, folder, front) =>
      void called.push(`home ${session} ${folder}${front ? ' front' : ''}`),
    allow: () => undefined,
    voices: () => undefined,
    keep: () => Promise.resolve({ file: '/w/shop/ideas/2026-12/27-a.md', again: false }),
    unkeep: (file) => void called.push(`unkeep ${file}`),
    warn: (text) => void called.push(`warn ${text}`),
  }
  return { port, called, tell: (told: SpotTold) => heard?.(told) }
}

export const turns = async () => {
  for (let at = 0; at < 6; at += 1) await Promise.resolve()
}

/** The person's own words go from the window, with the chip its field has. What the page asks for as the message goes. */
export async function says(
  { of }: Pick<ReturnType<typeof machine>, 'of'>,
  talk: SpotTalk,
  words = 'What is it?',
): Promise<() => Promise<string | null>> {
  const { look, session } = talk.state()
  if (look === null || session === null) throw new Error('the window is over nothing')
  const parts: readonly DraftPart[] = [
    { kind: 'ref', ref: chipOf(look, 'own') },
    { kind: 'text', text: words },
  ]
  talk.post({ type: 'prompt', session: session, key: 'k' as never, parts })
  await turns()
  return chipText(of('prompt').at(-1), talk)
}

/** The same of a button's message. */
export async function presses(
  { of }: Pick<ReturnType<typeof machine>, 'of'>,
  talk: SpotTalk,
  id: DeedId,
): Promise<() => Promise<string | null>> {
  talk.press(id)
  await turns()
  return chipText(of('prompt').at(-1), talk)
}

/** The text of the app's chip in a message that went, as the page asks for it. */
function chipText(prompt: Intent | undefined, talk: SpotTalk): () => Promise<string | null> {
  const parts = prompt?.type === 'prompt' ? prompt.parts : []
  const [at] = parts.flatMap((part) =>
    part.kind === 'ref' && part.ref.kind === 'view' ? [part.ref.at] : [],
  )
  if (at === undefined) throw new Error('no chip of an app went')
  return () => talk.view(at)
}
