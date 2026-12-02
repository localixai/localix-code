//! A chat tab keeps the chat it shows: it opens on it again after a reload or a restart, a new
//! chat not sent to yet is kept as none, and New Chat makes no second empty one.
import { expect, test } from 'bun:test'
import { hello } from './test-acp'
import { page, prompts, ready, type Sent } from './test-page'
import { sure } from '../test-page'

const keeps = (sent: readonly Sent[]) => sent.filter((said) => said.llx === 'keep').map((said) => said.session)
const calls = (sent: readonly Sent[], method: string) => sent.filter((said) => said.method === method)

test('a tab comes back on the chat it kept, titled from the list', async () => {
  await page(async ({ window, sent, flush, reply }) => {
    window.A('begun', { folder: '/demo', version: 'test', kept: 'kept-1' })
    reply('initialize', hello())
    await flush()
    expect(calls(sent, 'session/new')).toHaveLength(0)
    expect(sure(calls(sent, 'session/resume').at(-1), 'a resume').params?.sessionId).toBe('kept-1')
    reply('session/list', { sessions: [{ sessionId: 'kept-1', cwd: '/demo', title: 'Fix the tree' }] })
    reply('session/resume', {})
    await flush()
    expect(keeps(sent)).toEqual(['kept-1'])
    expect(window.document.title === 'Fix the tree' || window.document.body.textContent.includes('Fix the tree'))
      .toBe(true)
  })
})

test('a kept chat that no longer opens leaves the tab on a new chat, quietly', async () => {
  await page(async ({ window, sent, flush, reply, fail }) => {
    window.A('begun', { folder: '/demo', version: 'test', kept: 'gone' })
    reply('initialize', hello())
    await flush()
    fail('session/resume', { code: -32002, message: 'no such session' })
    await flush()
    expect(calls(sent, 'session/new')).toHaveLength(1)
    expect(window.document.body.textContent).not.toContain('This chat did not open')
    expect(keeps(sent)).toEqual([null])
  })
})

test('a new chat is kept as none until its first message, and New Chat makes no second', async () => {
  await page(async (context) => {
    const { sent, flush, select, type, key } = context
    await ready(context)
    expect(keeps(sent)).toEqual([null])
    select('[aria-label="New Conversation"]').click()
    await flush()
    expect(calls(sent, 'session/new')).toHaveLength(1)

    const field = select('textarea')
    type(field, 'hello')
    key(field, 'Enter')
    await flush()
    expect(prompts(sent)).toEqual(['hello'])
    expect(keeps(sent)).toEqual([null, 'fresh'])
  })
})
