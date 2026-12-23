/**
 * An input the page never says it heard: a move is made once more, a press only once, and either
 * way the agent's call ends and says so.
 */
import { expect, test } from 'bun:test'

import type { Send } from '../src/hands/debug.ts'
import { heardInput, UNHEARD } from '../src/hands/heard-input.ts'
import { failure } from './support/fake-debug.ts'

/** A tab that answers by `answers`, in turn: `false` never comes. */
const tab = (...answers: boolean[]) => {
  const sent: string[] = []
  const send = (async (method: string, params?: { type?: string }) => {
    sent.push(params?.type ?? method)
    if (answers.shift() === false) await new Promise(() => undefined)
    return {}
  }) as unknown as Send
  return { sent, send: heardInput(send, 10) }
}
const at = { x: 1, y: 1 }

test('a move the page did not hear is made once more', async () => {
  const { sent, send } = tab(false, true)
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', ...at })
  expect(sent).toEqual(['mouseMoved', 'mouseMoved'])
})

test('a press is never made twice: the call ends and says what is not known', async () => {
  const { sent, send } = tab(false)
  const press = send('Input.dispatchMouseEvent', { type: 'mousePressed', button: 'left', ...at })
  expect(await failure(press)).toBe(UNHEARD)
  expect(sent).toEqual(['mousePressed'])
})

test('a move never heard ends too, and what is no input waits as long as it takes', async () => {
  const silent = tab(false, false)
  const move = silent.send('Input.dispatchMouseEvent', { type: 'mouseMoved', ...at })
  expect(await failure(move)).toBe(UNHEARD)
  const picture = tab(false).send('Page.captureScreenshot')
  const first = await Promise.race([picture, new Promise((done) => setTimeout(done, 40, 'waits'))])
  expect(first).toBe('waits')
})
