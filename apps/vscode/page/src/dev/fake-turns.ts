/**
 * The dev page's fake turns: a prompt is echoed (sent, then confirmed) and answered by a reply
 * streamed a word at a time; cancel stops it; an answer clears the question and lets the turn end.
 */
import type { Intent, SessionId } from '@localix-code/contracts'
import { itemId } from '@localix-code/contracts'

import type { FakeContext, Handlers } from './fake-context.ts'
import { promptPartsOf } from '@localix-code/fixtures'
import { iid, text } from '@localix-code/fixtures'

const REPLY =
  'Sure. Here is what I would do: read the module, make the smallest change that fixes it, and run the tests to be sure nothing else moved.'

const idle = (stopReason: string) => ({ state: 'idle' as const, since: Date.now(), stopReason })
const running = () => ({ state: 'running' as const, since: Date.now(), stopReason: null })

function streamReply(context: FakeContext, session: SessionId, reply: string) {
  const words = REPLY.match(/\S+\s*/g) ?? []
  context.later(900, () => context.ops([{ op: 'item.put', session, item: text(reply, '', true) }]))
  words.forEach((word, index) =>
    context.later(1000 + index * 60, () =>
      context.ops([{ op: 'item.append', session, id: iid(reply), text: word, terminal: null }]),
    ),
  )
  context.later(1100 + words.length * 60, () =>
    context.ops([
      { op: 'item.put', session, item: text(reply, REPLY, false) },
      { op: 'session.meta', id: session, meta: { turn: idle('end_turn') } },
    ]),
  )
}

function prompt(context: FakeContext, intent: Extract<Intent, { type: 'prompt' }>, n: number) {
  const id = itemId(`p-${intent.key}`)
  if (!id) return
  const echo = (state: 'sent' | 'confirmed') => ({
    op: 'item.put' as const,
    session: intent.session,
    item: {
      kind: 'user' as const,
      subagent: null,
      id,
      parts: promptPartsOf(intent.parts),
      at: Date.now(),
      echo: state,
    },
  })
  context.ops([
    echo('sent'),
    { op: 'session.meta', id: intent.session, meta: { turn: running(), suggestions: [] } },
  ])
  context.later(500, () => context.ops([echo('confirmed')]))
  streamReply(context, intent.session, `reply-${n}`)
}

export function turnHandlers(context: FakeContext): Handlers {
  let replies = 0
  return {
    prompt: (intent) => {
      replies += 1
      prompt(context, intent, replies)
    },
    cancel: (intent) => {
      context.stopAll()
      context.ops([{ op: 'session.meta', id: intent.session, meta: { turn: idle('cancelled') } }])
    },
    answer: (intent) => {
      const session = intent.session
      // The stories' sign-in asks nothing; a chat's question is answered and the turn goes on.
      if (session === null) return
      const asks = context.read().open[session]?.asks ?? []
      context.ops([
        {
          op: 'session.meta',
          id: session,
          meta: { asks: asks.filter((ask) => ask.id !== intent.ask), turn: running() },
        },
      ])
      context.later(1500, () =>
        context.ops([{ op: 'session.meta', id: session, meta: { turn: idle('end_turn') } }]),
      )
    },
  }
}
