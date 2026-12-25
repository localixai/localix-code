/**
 * The dev page's fake answers about sessions and the composer: options, the queue, mentions from
 * a made-up workspace (`fake-mentions.ts`), older history, a new chat (with its first prompt, or
 * failing to start with `?launch=fail`), opening a listed one, attaching a file and the editor's
 * context picker.
 */
import type { Intent, SessionId } from '@localix-code/contracts'

import type { FakeContext, Handlers } from './fake-context.ts'
import { withValue } from './fake-models.ts'
import { CWD, session } from '@localix-code/fixtures'
import { mentionsFor } from '@localix-code/fixtures'
import { turn } from '@localix-code/fixtures'

/** `?launch=fail`: a new chat's first prompt fails to start it, to see the error. */
const FAIL_LAUNCH = new URLSearchParams(location.search).get('launch') === 'fail'
const LAUNCH_ERROR =
  'Claude Code could not start: it is not signed in. Run claude login, then retry.'

/** A new chat: made at once, or, with a first prompt, made and sent to (or failing to start). */
function newChat(
  context: FakeContext,
  intent: Extract<Intent, { type: 'session.new' }>,
  sendPrompt: (intent: Extract<Intent, { type: 'prompt' }>) => void,
): void {
  const first = intent.prompt
  if (first && FAIL_LAUNCH) {
    context.later(900, () =>
      context.send({
        type: 'launch',
        key: first.key,
        session: null,
        error: LAUNCH_ERROR,
        signIn: false,
      }),
    )
    return
  }
  context.later(first ? 700 : 0, () => {
    const fresh = session(`new-${Date.now()}`, [], { title: 'New chat', usage: null })
    context.ops([{ op: 'session.open', session: fresh }])
    if (first) {
      sendPrompt({ type: 'prompt', session: fresh.id, key: first.key, parts: first.parts })
      context.send({
        type: 'launch',
        key: first.key,
        session: fresh.id,
        error: null,
        signIn: false,
      })
    }
    context.send({ type: 'route', route: { kind: 'session', session: fresh.id } })
  })
}

/** The queue's intents: a prompt taken out, taken back to edit, sent now (first), a held queue
 *  resumed. */
function queueHandlers(context: FakeContext): Handlers {
  const open = (id: SessionId) => context.read().open[id]
  return {
    'queue.remove': (intent) => {
      const queue = open(intent.session)?.queue.filter((entry) => entry.key !== intent.key) ?? []
      context.ops([{ op: 'session.meta', id: intent.session, meta: { queue } }])
    },
    'queue.edit': (intent) => {
      const queue = open(intent.session)?.queue ?? []
      const chosen = queue.find((entry) => entry.key === intent.key)
      const rest = queue.filter((entry) => entry !== chosen)
      context.ops([{ op: 'session.meta', id: intent.session, meta: { queue: rest } }])
      const parts = (chosen?.parts ?? []).flatMap((part) =>
        'text' in part ? [{ kind: 'text' as const, text: part.text }] : [],
      )
      context.send({ type: 'insert', parts, into: intent.session })
    },
    'queue.now': (intent) => {
      const queue = open(intent.session)?.queue ?? []
      const chosen = queue.filter((entry) => entry.key === intent.key)
      const rest = queue.filter((entry) => entry.key !== intent.key)
      context.ops([
        { op: 'session.meta', id: intent.session, meta: { queue: [...chosen, ...rest] } },
      ])
    },
    'queue.resume': (intent) =>
      context.ops([{ op: 'session.meta', id: intent.session, meta: { queueHeld: null } }]),
  }
}

export function sessionHandlers(
  context: FakeContext,
  sendPrompt: (intent: Extract<Intent, { type: 'prompt' }>) => void,
): Handlers {
  let older = 0
  const open = (id: SessionId) => context.read().open[id]
  return {
    ...queueHandlers(context),
    option: (intent) => {
      const options =
        open(intent.session)?.options.map((o) => withValue(o, intent.option, intent.value)) ?? []
      context.ops([{ op: 'session.meta', id: intent.session, meta: { options } }])
    },
    mentions: (intent) =>
      context.later(intent.text === '' ? 40 : 220, () =>
        context.send({
          type: 'mentions',
          query: intent.query,
          ...mentionsFor(intent.text, intent.scope),
          partial: intent.text.length > 3,
        }),
      ),
    'history.older': (intent) => {
      older += 1
      const items = Array.from({ length: 8 }, (_, n) => turn(-older * 10 - n, Date.now())).flat()
      context.later(500, () =>
        context.ops([
          { op: 'items.prepend', session: intent.session, items },
          {
            op: 'session.meta',
            id: intent.session,
            meta: { history: older < 3 ? 'more' : 'complete' },
          },
        ]),
      )
    },
    'session.new': (intent) => newChat(context, intent, sendPrompt),
    'session.open': (intent) => {
      if (open(intent.id)) return
      const title = context.read().sessions.find((row) => row.id === intent.id)?.title ?? 'Chat'
      context.later(400, () =>
        context.ops([
          { op: 'session.open', session: { ...session(intent.id, turn(1, Date.now())), title } },
        ]),
      )
    },
    attach: () =>
      context.send({
        type: 'insert',
        parts: [{ kind: 'ref', ref: { kind: 'file', path: `${CWD}/docs/sync.md`, lines: null } }],
      }),
    'context.pick': () =>
      context.later(300, () =>
        context.send({
          type: 'insert',
          parts: [
            {
              kind: 'ref',
              ref: {
                kind: 'selection',
                path: `${CWD}/src/sync/queue.ts`,
                lines: { start: 10, end: 42 },
              },
            },
            { kind: 'ref', ref: { kind: 'problems', path: `${CWD}/src/sync/retry.ts` } },
          ],
        }),
      ),
  }
}
