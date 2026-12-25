/**
 * Which screen the plugin's page shows: a refused plugin asks for a code again with its pairing
 * still kept, so that one let in anew (a device given a later day) comes back without another.
 */
import { expect, test } from 'bun:test'

import type { ReactElement } from 'react'

import type { KeptPairing, ToPlugin } from '../src/bridge.ts'
import type { Chat, ChatParts } from '../src/page/chat.ts'
import { ChatScreen } from '../src/page/chat-screen.tsx'
import { PairScreen } from '../src/page/pair-screen.tsx'
import { screens } from '../src/page/screens.tsx'

const PAIRING: KeptPairing = { machine: 'bQ==', own: { public: 'cA==', secret: 'cw==' } }

function shown() {
  const posted: ToPlugin[] = []
  const drawn: ReactElement[] = []
  const opened: { readonly parts: ChatParts; closed: boolean }[] = []
  const open = (parts: ChatParts): Chat => {
    const one = { parts, closed: false }
    opened.push(one)
    return { select: () => undefined, close: () => (one.closed = true) } as unknown as Chat
  }
  const heard = screens(
    {
      post: (message) => void posted.push(message),
      ask: () => new Promise(() => undefined),
      hear: () => () => undefined,
    },
    (screen) => void drawn.push(screen),
    open,
  )
  const start = (pairing: KeptPairing | null): void =>
    heard.start({
      type: 'start',
      kept: { pairing, folder: null, page: null },
      address: 'ws://127.0.0.1:7787',
      selection: null,
      draws: true,
      resizes: true,
    })
  return { posted, drawn, opened, start }
}

test('with no pairing the first screen asks for a code; with one the chat opens', () => {
  const { drawn, opened, start } = shown()
  start(null)
  expect(drawn.at(-1)).toMatchObject({ type: PairScreen, props: { why: 'first' } })
  start(PAIRING)
  expect(drawn.at(-1)?.type).toBe(ChatScreen)
  expect(opened.map(({ parts }) => parts.pairing)).toEqual([PAIRING])
})

test('a refused plugin says it is no longer let in, and keeps the pairing it had', () => {
  const { posted, drawn, opened, start } = shown()
  start(PAIRING)
  opened[0]?.parts.refused()
  expect(opened[0]?.closed).toBe(true)
  expect(drawn.at(-1)).toMatchObject({ type: PairScreen, props: { why: 'lost' } })
  expect(posted).toEqual([])
})
