/** No agent's program touches an app before the person has let its chat: asked once, a yes lets the call that waited go on, a no holds. */
import { afterEach, expect, test } from 'bun:test'

import { dropHandsAsk, followHandsAsks, handsAskNow, letMac, macSaid } from '@localix-code/ui'

import { withLeave } from '../src/host/spot/app-leave.ts'
import { APP_TOOL } from '../src/host/spot/app-programs.ts'

let chats = 0
let chat = ''
afterEach(() => dropHandsAsk(chat))

function tool(isOver = false) {
  chat = `leave-${(chats += 1)}`
  const ran: unknown[] = []
  const own = {
    info: APP_TOOL,
    call: async (input: Readonly<Record<string, unknown>>) => {
      ran.push(input['program'])
      return { text: 'done', isError: false }
    },
  }
  const { call } = withLeave(own, chat, () => () => isOver)
  return { ran, call: () => call({ program: 'open("Notes")' }) }
}

/** The question, once it stands and is past the moment in which a yes is not heard. */
const asked = async () => {
  await new Promise<void>((resolve) => {
    const look = () => {
      if (handsAskNow(chat) === null) return
      unfollow()
      resolve()
    }
    const unfollow = followHandsAsks(look)
    look()
  })
  await Bun.sleep(600)
  return handsAskNow(chat)
}

test('a yes lets the call that waited go on, and is not asked again', async () => {
  const { ran, call } = tool()
  const first = call()
  const ask = await asked()
  expect([ask?.words.split('\n')[0], ran]).toEqual(['Let this chat use the apps on this Mac?', []])
  ask?.allow()
  expect((await first).text).toBe('done')
  await call()
  expect([ran.length, handsAskNow(chat)]).toEqual([2, null])
})

test('a no holds, with nothing done and nothing asked anew, until the button lets it', async () => {
  const { ran, call } = tool()
  const first = call()
  ;(await asked())?.refuse()
  expect((await first).isError).toBe(true)
  expect([(await call()).isError, handsAskNow(chat), ran]).toEqual([true, null, []])
  letMac(chat, true)
  expect((await call()).text).toBe('done')
})

test('a question that goes with its turn is no answer', async () => {
  const { ran, call } = tool(true)
  const first = call()
  await asked()
  dropHandsAsk(chat)
  expect([(await first).isError, macSaid(chat), ran]).toEqual([true, null, []])
})
