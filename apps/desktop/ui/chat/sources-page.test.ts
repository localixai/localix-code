//! The sources a person attaches besides files, as they meet them: Review N Changes puts the
//! changes' chip in the field, the `@` list offers the changes, the terminal and the commits, what
//! a source holds is asked of the host as the message goes, and the message shows it as a chip.
import { expect, test } from 'bun:test'
import { nth } from '../shared/nth'
import { page, ready, type Sent } from './test-page'
import { one, sure } from '../test-page'

const sources = {
  changes: { count: 2, folder: 'demo' }, terminal: { title: 'zsh' },
  commits: [{ sha: '0123456789abcdef', subject: 'Fix the tree', when: 1764460800 },
    { sha: 'fedcba9876543210', subject: 'Add the list', when: 1764374400 }],
}
const prompted = (sent: readonly Sent[]) => sent.findLast((call) => call.method === 'session/prompt')?.params?.prompt
const llx = (sent: readonly Sent[], kind: string) => sent.filter((call) => call.llx === kind)
const names = (document: Document, where: string) => [...document.querySelectorAll(`${where} .ref-name`)].map((name) => name.textContent)

test('Review N Changes puts the changes in the field, and they go with what they hold as the message goes', async () => {
  await page(async (view) => {
    const { window, document, sent, flush, select, key } = view
    await ready(view)
    window.A('sources', sources)
    await flush()
    const review = sure([...document.querySelectorAll<HTMLElement>('.start-row')].find((row) => row.textContent.includes('Review')), 'Review')
    expect(review.textContent).toContain('Review 2 Changes')
    review.click()
    await flush()
    const input = select<HTMLTextAreaElement>('#input')
    expect(input.value).toBe('Review these changes.')
    expect(document.activeElement).toBe(input)
    expect(input.selectionStart).toBe(input.value.length)
    expect(names(document, '#surface .refs')).toEqual(['Changes'])
    expect(select('#surface .refs .ref-rest').textContent).toBe(' demo')
    expect(prompted(sent)).toBeUndefined()
    // A press on the chip shows the changes where Git does.
    select('#surface .refs .ref-open').click()
    expect(llx(sent, 'show').at(-1)).toEqual({ llx: 'show', what: 'git' })
    key(input, 'Enter')
    await flush()
    const asked = sure(llx(sent, 'context').at(-1), 'a context ask')
    expect(asked).toMatchObject({ llx: 'context', source: 'changes' })
    expect(prompted(sent)).toBeUndefined()
    window.A('context', { id: asked.id, text: 'diff --git a/a.rs b/a.rs', truncated: false })
    await flush()
    expect(prompted(sent)).toEqual([{ type: 'text', text: 'Review these changes.' },
      { type: 'resource', resource: { uri: 'localix-context://changes/demo', mimeType: 'text/x-diff',
        text: 'diff --git a/a.rs b/a.rs' } }])
    expect(names(document, '#log .you .refs')).toEqual(['Changes'])
    select('#log .you .refs .ref-open').click()
    expect(llx(sent, 'show').at(-1)).toEqual({ llx: 'show', what: 'git' })
  })
})

test('the @ list offers the context first, and the commits as a level with its crumbs', async () => {
  await page(async (view) => {
    const { window, document, sent, flush, reply, select, type, key } = view
    await ready(view)
    window.A('sources', sources)
    const input = select<HTMLTextAreaElement>('#input')
    type(input, '@')
    await flush(100)
    reply('_ai.localix/files/search', { matches: [{ path: 'src/a.rs', kind: 'file' }], truncated: false })
    await flush()
    const rows = () => [...document.querySelectorAll('#inline .item .name')].map((name) => name.textContent)
    expect(rows()).toEqual(['Changes', 'Terminal', 'Commits', 'a.rs'])
    expect([...document.querySelectorAll('#inline .group')].map((group) => group.textContent))
      .toEqual(['Context', 'Files'])
    // One key a frame, as a person presses them: each moves from where the last one left it.
    key(input, 'ArrowDown')
    await flush()
    key(input, 'ArrowDown')
    await flush()
    key(input, 'Enter')
    await flush()
    expect([...document.querySelectorAll('#inline .crumb')].map((crumb) => crumb.textContent)).toEqual(['@', 'Commits'])
    expect(rows()).toEqual(['Fix the tree', 'Add the list'])
    key(input, 'ArrowDown')
    await flush()
    key(input, 'Tab')
    await flush()
    expect(input.value).toBe('')
    expect(names(document, '#surface .refs')).toEqual(['fedcba9'])
    expect(select('#surface .refs .ref-rest').textContent).toBe(' Add the list')
    // The terminal by its name, from the top again.
    type(input, '@term')
    await flush(100)
    reply('_ai.localix/files/search', { matches: [], truncated: false })
    await flush()
    expect(rows()).toEqual(['Terminal'])
    key(input, 'Enter')
    await flush()
    expect(names(document, '#surface .refs')).toEqual(['fedcba9', 'Terminal'])
    select('#surface .refs [data-source="terminal"] .ref-open').click()
    expect(llx(sent, 'show').at(-1)).toEqual({ llx: 'show', what: 'terminal' })
    type(input, 'What failed?')
    key(input, 'Enter')
    await flush()
    const asked = llx(sent, 'context').slice(-2)
    expect(asked.map((ask) => [ask.source, ask.ref])).toEqual([['commit', 'fedcba9876543210'], ['terminal', undefined]])
    window.A('context', { id: nth(asked, 1).id, text: '$ cargo test\nerror', truncated: false })
    window.A('context', { id: nth(asked, 0).id, text: 'commit fedcba98', truncated: false })
    await flush()
    expect(sure(prompted(sent), 'the prompt').slice(1).map((block) => [block.resource?.uri, block.resource?.mimeType, block.resource?.text]))
      .toEqual([['localix-context://commit/fedcba9876543210?detail=Add%20the%20list', 'text/x-diff', 'commit fedcba98'],
        ['localix-context://terminal/zsh', 'text/plain', '$ cargo test\nerror']])
  })
})

test('a source the host could not read keeps the message from going, and says why', async () => {
  await page(async (view) => {
    const { window, document, sent, flush, select, key } = view
    await ready(view)
    window.A('sources', sources)
    await flush()
    const review = sure([...document.querySelectorAll<HTMLElement>('.start-row')].find((row) => row.textContent.includes('Review')), 'Review')
    review.click()
    await flush()
    key(select('#input'), 'Enter')
    await flush()
    const asked = sure(llx(sent, 'context').at(-1), 'a context ask')
    window.A('context', { id: asked.id, error: 'Git is not installed where the login shell looks' })
    await flush()
    expect(prompted(sent)).toBeUndefined()
    expect(document.body.textContent).toContain('Changes could not be attached: Git is not installed')
  })
})

test('a chat opened again shows a source it sent as the same chip', async () => {
  await page(async (view) => {
    const { document, flush, update } = view
    await ready(view)
    update('user_message_chunk', { content: { type: 'text', text: 'Look' } }, 'fresh')
    update('user_message_chunk', { content: { type: 'resource', resource: {
      uri: 'localix-context://commit/0123456789abcdef?detail=Fix%20the%20tree', mimeType: 'text/x-diff', text: 'x' } } }, 'fresh')
    await flush()
    expect(names(document, '#log .you .refs')).toEqual(['0123456'])
    expect(one(document, '#log .you .refs .ref-rest').textContent).toBe(' Fix the tree')
  })
})
