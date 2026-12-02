//! The chat's context as a person meets it: the start page's rows, the editor's file as a chip,
//! a drop, the parts of a sent message, and paths in an answer that open once the host found them.
import { expect, test } from 'bun:test'
import { nth } from '../shared/nth'
import { page, ready, type Sent } from './test-page'
import { one, sure } from '../test-page'

const editor = { path: '/demo/src/a.rs', name: 'a.rs', lines: { start: 2, end: 4 }, cols: null, text: 'fn a() {}' }
const prompted = (sent: readonly Sent[]) => sure(sent.findLast((call) => call.method === 'session/prompt'), 'a prompt').params?.prompt
const llx = (sent: readonly Sent[], kind: string) => sent.filter((call) => call.llx === kind)

test('a new chat starts with the mark and the rows that apply, which fill the composer', async () => {
  await page(async (view) => {
    const { window, document, sent, flush, select } = view
    await ready(view)
    expect(select('.start-mark svg')).toBeDefined()
    window.A('editor', editor)
    window.A('sources', { changes: { count: 2, folder: 'demo' }, terminal: null, commits: [] })
    await flush()
    const rows = () => [...document.querySelectorAll<HTMLElement>('.start-row')]
    expect(rows().map((row) => one(row, '.label').textContent))
      .toEqual(['Ask About a.rs', 'Review 2 Changes', 'Add Context…', 'Commands', 'Chat History'])
    expect(rows().map((row) => row.querySelector('kbd')?.textContent ?? '')).toEqual(['', '', '@', '/', ''])
    const input = select<HTMLTextAreaElement>('#input')
    nth(rows(), 2).click()
    await flush(150)
    expect(input.value).toBe('@')
    expect(sent.at(-1)).toMatchObject({ method: '_ai.localix/files/search', params: { query: '' } })
    expect(select('.start-rows').hasAttribute('data-quiet')).toBe(true)
    expect(nth(rows(), 0).tabIndex).toBe(-1)
  })
})

test('Review N Changes attaches the changes with its request, and Ask About the editor\'s selection', async () => {
  await page(async (view) => {
    const { window, document, flush, select, actions } = view
    await ready(view)
    window.A('editor', editor)
    window.A('sources', { changes: { count: 1, folder: 'demo' }, terminal: null, commits: [] })
    await flush()
    select('.start-row').click()
    await flush()
    expect([...document.querySelectorAll('#surface .refs .ref')]).toHaveLength(1)
    expect(select('#surface .refs .ref-rest').textContent).toBe(':2-4')
    const review = sure([...document.querySelectorAll<HTMLElement>('.start-row')].find((row) => row.textContent.includes('Review')), 'Review')
    review.click()
    await flush()
    expect(select<HTMLTextAreaElement>('#input').value).toBe('Review these changes.')
    expect([...document.querySelectorAll('#surface .refs .ref-name')].map((name) => name.textContent))
      .toEqual(['a.rs', 'Changes'])
    const history = sure([...document.querySelectorAll<HTMLElement>('.start-row')].at(-1), 'Chat History')
    history.click()
    expect(sure(actions.at(-1), 'an action').startsWith('m ')).toBe(true)
  })
})

test('the editor\'s selection goes with a message unless left out, and the message shows it', async () => {
  await page(async (view) => {
    const { window, document, sent, flush, reply, select, type, key } = view
    await ready(view)
    window.A('editor', editor)
    await flush()
    expect(select('#surface .refs .ref-name').textContent).toBe('a.rs')
    expect(select('#surface .refs .ref-open').title).toBe('From the editor: src/a.rs:2-4')
    const input = select('#input')
    type(input, 'Explain')
    key(input, 'Enter')
    await flush()
    expect(prompted(sent)).toEqual([{ type: 'text', text: 'Explain' },
      { type: 'resource', resource: { uri: 'file:///demo/src/a.rs#L2-L4', text: 'fn a() {}' } }])
    expect(select('#log .you .refs .ref-name').textContent).toBe('a.rs')
    select('#log .you .refs .ref-open').click()
    expect(llx(sent, 'open').at(-1)).toEqual({ llx: 'open', path: '/demo/src/a.rs', line: 2 })
    view.finish('end_turn')
    await flush()
    select('#surface .refs [aria-label="Leave Out"]').click()
    await flush()
    expect(select('#surface .refs .ref').hasAttribute('data-skipped')).toBe(true)
    type(input, 'Again')
    key(input, 'Enter')
    await flush()
    expect(prompted(sent)).toEqual([{ type: 'text', text: 'Again' }])
    expect(sure([...document.querySelectorAll('#log .turn')].at(-1), 'the last turn').querySelector('.refs')).toBeNull()
  })
})

test('files and folders let go over the chat become chips, the folder at once and the file once found', async () => {
  await page(async (view) => {
    const { window, document, sent, flush, select } = view
    await ready(view)
    const drag = (name: string, data: string) => {
      const event = new window.Event(name, { bubbles: true, cancelable: true })
      Object.defineProperty(event, 'dataTransfer', { value: { types: ['text/uri-list', 'Files'], files: [],
        getData: (type: string) => type === 'text/uri-list' ? data : '', dropEffect: 'none' } })
      window.dispatchEvent(event)
    }
    drag('dragenter', '')
    await flush()
    expect(select('.drop-line').hasAttribute('data-over')).toBe(true)
    drag('drop', 'file:///demo/src/\r\nfile:///demo/read%20me.md\r\n')
    await flush()
    expect(one(document, '.drop-line').hasAttribute('data-over')).toBe(false)
    const asked = sure(llx(sent, 'exists').at(-1), 'an exists ask')
    expect(asked.paths).toEqual(['/demo/read me.md'])
    window.A('exists', { id: asked.id, hits: { '/demo/read me.md': { path: '/demo/read me.md', kind: 'file' } } })
    await flush()
    expect([...document.querySelectorAll('#surface .refs .ref-name')].map((name) => name.textContent))
      .toEqual(['src', 'read me.md'])
    select('#surface .refs [aria-label="Remove"]').click()
    await flush()
    expect([...document.querySelectorAll('#surface .refs .ref-name')].map((name) => name.textContent))
      .toEqual(['read me.md'])
  })
})

test('a path in a settled answer becomes a link only once the host found it, and opens at its line', async () => {
  await page(async (view) => {
    const { window, document, sent, flush, reply, update, select, type, key } = view
    await ready(view)
    const input = select('#input')
    type(input, 'Where?')
    key(input, 'Enter')
    await flush()
    update('agent_message_chunk', { content: { type: 'text', text: 'In `src/a.rs:12` and ./lib/b.rs.' } })
    await flush()
    expect(llx(sent, 'exists')).toEqual([])
    view.finish('end_turn')
    await flush()
    const asked = llx(sent, 'exists')
    expect(asked.flatMap((call) => call.paths).sort()).toEqual(['./lib/b.rs', 'src/a.rs'])
    expect(document.querySelector('.say .path-link')).toBeNull()
    expect(select('.say code').textContent).toBe('src/a.rs:12')
    for (const call of asked) {
      window.A('exists', { id: call.id, hits: Object.fromEntries((call.paths ?? []).map((path) => [path,
        path === 'src/a.rs' ? { path: '/demo/src/a.rs', kind: 'file' } : null])) })
    }
    await flush()
    const link = select<HTMLAnchorElement>('.say .path-link')
    expect(link.textContent).toBe('a.rs:12')
    expect(link.title).toBe('src/a.rs:12')
    // Written as code, it stays monospaced; a path is a chip, not a link's words.
    expect(link.hasAttribute('data-code')).toBe(true)
    expect(link.hasAttribute('data-worded')).toBe(false)
    expect(document.querySelectorAll('.say .path-link')).toHaveLength(1)
    link.click()
    expect(llx(sent, 'open').at(-1)).toEqual({ llx: 'open', path: '/demo/src/a.rs', line: 12 })
  })
})
