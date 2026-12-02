//! Find in the chat's page: the window's Find opens the one find row above the chat, what is
//! typed in it is found in the conversation and counted, Return walks it and Escape closes it.
import { expect, test } from 'bun:test'
import { page, ready } from './test-page'

test('the window\'s Find opens the row, typing finds and counts, Escape closes it', async () => {
  await page(async ({ window, document, update, flush, reply, select, type, key }) => {
    await ready({ window, flush, reply })
    update('agent_message_chunk', { content: { type: 'text', text: 'Free delivery from $30. ' } })
    update('agent_message_chunk', { content: { type: 'text', text: 'The cart says **free** too.' } })
    await flush()
    const row = select('#find')
    const field = select<HTMLInputElement>('#find-q')
    expect(row.hidden).toBe(true)
    window.findText('open')
    expect(row.hidden).toBe(false)
    expect(document.activeElement).toBe(field)
    type(field, 'free')
    expect(select('#find-n').textContent).toBe('1 of 2')
    key(field, 'Enter')
    expect(select('#find-n').textContent).toBe('2 of 2')
    window.findText('next')
    expect(select('#find-n').textContent).toBe('1 of 2')
    type(field, 'basket')
    expect(select('#find-n').textContent).toBe('No results')
    key(field, 'Escape')
    expect(row.hidden).toBe(true)
    expect(select('#find-n').textContent).toBe('')
  })
})
