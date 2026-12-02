//! The chat page sends, renders streamed Markdown and activity, and keeps its history.
import { expect, test } from 'bun:test'
import { page } from './test-page'
import { nth } from '../shared/nth'
import { one, sure } from '../test-page'
import { hello, used } from './test-acp'

/** A row of the window's menu as the page posts it. */
interface MenuRow {
  readonly label: string
  readonly marked?: boolean
  readonly items?: readonly MenuRow[]
}

test('the chat sends commands and files, renders streamed Markdown, and answers permissions', async () => {
  await page(async ({ window, document, sent, actions, flush, reply, update, finish, select, type, key }) => {
    expect(actions[0]).toBe('r 0 0')
    expect(select<HTMLButtonElement>('#send').disabled).toBe(true)
    window.A('begun', { folder: '/demo', version: 'test' })
    reply('initialize', hello())
    await flush()
    const model = { configId: 'model', name: 'Model', type: 'select', category: 'model', currentValue: 'old',
      options: [{ value: 'old', name: 'Old' }, { value: 'new', name: 'New' }] }
    reply('session/new', { sessionId: 'fresh', configOptions: [model] })
    await flush()
    // The model chip opens the window's menu above it: the models, the one in use checked.
    select('.pickers .chip.model').click()
    const asked = sure(actions.at(-1), 'a menu')
    expect(asked.startsWith('a ')).toBe(true)
    const rows: readonly MenuRow[] = JSON.parse(asked.slice(asked.indexOf('[')))
    expect(rows.map((row) => row.label)).toEqual(['Model: Old'])
    expect(sure(nth(rows, 0).items, 'its models').map((row) => [row.label, row.marked])).toEqual([['Old', true], ['New', false]])
    // A submenu's items are counted in place: New is the second item.
    window.chosen(1)
    expect(sent.at(-1)).toMatchObject({
      method: 'session/set_config_option', params: { value: 'new' },
    })
    reply('session/set_config_option', { configOptions: [{ ...model, currentValue: 'new' }] })
    update('available_commands_update', { availableCommands: [{ type: 'command', name: 'review', description: 'Review changes' }] })
    const input = select<HTMLTextAreaElement>('#input')
    input.focus()
    type(input, '/re')
    await flush()
    expect(select('#inline [aria-selected=true]').textContent).toContain('/review')
    expect(select('#inline').getAttribute('aria-label')).toBe('Commands')
    expect(select('#inline').parentElement).toBe(select('#surface'))
    key(input, 'Tab')
    await flush()
    expect(input.value).toBe('/review ')
    type(input, '/review @re')
    await flush(100)
    reply('_ai.localix/files/search', { matches: [
      { path: 'reports', kind: 'dir' }, { path: 'readme.md', kind: 'file' },
    ], truncated: false })
    await flush()
    expect(select('#inline').getAttribute('aria-label')).toBe('Files')
    expect(select('#inline [aria-selected=true] .name').textContent).toBe('reports')
    expect(select('#inline [aria-selected=true] .name b').textContent).toBe('re')
    const folder = select('#inline #opt0 svg path').getAttribute('d')
    const documentIcon = select('#inline #opt1 svg path').getAttribute('d')
    expect(folder).not.toBe(documentIcon)
    // → opens the folder as a level of its own; the crumbs lead back.
    key(input, 'ArrowRight')
    await flush()
    expect(input.value).toBe('/review @')
    expect(sent.at(-1)).toMatchObject({ method: '_ai.localix/files/list', params: { root: '/demo', path: 'reports' } })
    reply('_ai.localix/files/list', { entries: [{ name: 'q1.md', kind: 'file', modified: 0 }], truncated: false })
    await flush()
    expect([...document.querySelectorAll('#inline .crumb')].map((crumb) => crumb.textContent)).toEqual(['@', 'reports'])
    expect(select('#inline [aria-selected=true] .name').textContent).toBe('q1.md')
    // Backspace with nothing typed after the @ goes back up; a file picked is a chip, not words.
    key(input, 'Backspace')
    await flush(100)
    reply('_ai.localix/files/search', { matches: [{ path: 'readme.md', kind: 'file' }], truncated: false })
    await flush()
    expect(document.querySelector('#inline .crumbs')).toBeNull()
    key(input, 'Tab')
    await flush()
    expect(input.value).toBe('/review ')
    expect(select('#surface .refs .ref-name').textContent).toBe('readme.md')
    key(input, 'Enter')
    await flush()
    expect(sent.at(-1)).toMatchObject({ method: 'session/prompt', params: { prompt: [
      { type: 'text', text: '/review ' },
      { type: 'resource_link', name: 'readme.md', uri: 'file:///demo/readme.md' },
    ] } })
    expect(select('#log .you .refs .ref-name').textContent).toBe('readme.md')
    expect(select('#surface .refs').hidden).toBe(true)
    const draft = select('#log .you')
    update('agent_message_chunk', { content: { type: 'text', text: '## Heading\n\n' } })
    update('agent_message_chunk', { content: { type: 'text', text: '**Bold**' } })
    update('tool_call_update', { toolCallId: 'edit', title: 'Edit document', status: 'pending',
      locations: [{ path: 'readme.md' }] })
    await flush()
    expect(select('.say h2').textContent).toBe('Heading')
    expect(select('.say strong').textContent).toBe('Bold')
    expect(select('#log .you')).toBe(draft)
    // The chain is one line; pressed, its steps show in place of the chat (Activity).
    select('.tool-line').click()
    await flush()
    expect(select('.sub-trail .sub-here').textContent).toBe('Activity')
    update('tool_call_update', { toolCallId: 'edit', status: 'completed', content: [
      { type: 'diff', changes: [{ operation: 'modify', path: '/demo/readme.md' }],
        patch: { format: 'git_patch', text: '--- a/readme.md\n+++ b/readme.md\n@@ -1 +1 @@\n-old\n+new\n' } },
    ] })
    window.A('recv', { jsonrpc: '2.0', method: 'session/request_permission', id: 99, params: {
      sessionId: 'fresh', title: 'Edit document', options: [{ kind: 'allow_once', name: 'Allow', optionId: 'allow' }],
    } })
    await flush()
    select('.activity-log .tool-row > button').click()
    await flush()
    // The diff's lines: the removed one and the added one, each with its number and sign.
    expect(select('.activity-log .dl-del code').textContent).toBe('old')
    expect(select('.activity-log .dl-add code').textContent).toBe('new')
    expect([...select('.activity-log .dl-add').querySelectorAll('.dn')].map((n) => n.textContent)).toEqual(['', '1'])
    select('.ask button').click()
    await flush()
    expect(sent.at(-1)).toMatchObject({ id: 99, result: { outcome: { optionId: 'allow' } } })
    finish('end_turn', used(3))
    await flush()
    expect(select('#send').getAttribute('aria-label')).toBe('Send')
  })
})

test('a failed reply exposes its cause once in the transcript and offers one retry', async () => {
  await page(async ({ window, document, sent, flush, reply, fail, select, type, key }) => {
    window.A('begun', { folder: '/demo', version: 'test' })
    reply('initialize', hello())
    await flush()
    reply('session/new', { sessionId: 'fresh' })
    await flush()
    const input = select<HTMLTextAreaElement>('#input')
    input.focus()
    type(input, 'Hello')
    await flush()
    key(input, 'Enter')
    await flush()
    const reason = `The agent is not signed in. See https://example.test/${'long-path'.repeat(18)} for details.`
    fail('session/prompt', { code: -32603, message: 'Internal error', data: { reason } })
    await flush()
    const error = select('.end[role=note]')
    expect(error.textContent).toContain(reason)
    expect(document.querySelector('.lx-toast')).toBeNull()
    expect(error.querySelectorAll('.act')).toHaveLength(1)
    expect(document.activeElement).toBe(input)
    one(error, '.act').click()
    await flush()
    expect(sent.filter((message) => message.method === 'session/prompt')).toHaveLength(2)
    expect(!!document.querySelector('.end .act')).toBe(false)
  })
})

test('nothing sits under the composer; the corner has New Conversation and History, and the usage shows when known', async () => {
  await page(async ({ window, document, actions, flush, reply, update, select }) => {
    expect(document.querySelector('.chat-footer, footer')).toBeNull()
    // Only the drop's outline follows it: a layer over the page, of no row's height.
    expect(select('#dock').nextElementSibling?.className).toBe('drop-line')
    expect(select('#dock').nextElementSibling?.nextElementSibling).toBeNull()
    expect(select('#usage').hidden).toBe(true)
    expect([...select('.chat-actions .chat-tools').children].map((button) => button.getAttribute('aria-label')))
      .toEqual(['New Conversation', 'Chat History'])
    // The corner sits on the chat's ground: no line under it.
    expect(select('.chat-actions').classList.contains('pane-seam')).toBe(false)
    window.A('begun', { folder: '/demo', version: 'test' })
    reply('initialize', hello())
    await flush()
    reply('session/new', { sessionId: 'fresh' })
    await flush()
    update('usage_update', { size: 1000, used: 230 })
    await flush()
    expect(select('#usage').textContent).toBe('23%')
    select('#usage').click()
    await flush()
    expect(select('.panel.card').textContent).toContain('23% · 230 / 1K tokens')
  })
})

test('a growing chain stays one line, its steps in Activity, and the plan marks the active step', async () => {
  await page(async ({ window, document, flush, reply, update, select, key }) => {
    window.A('begun', { folder: '/demo', version: 'test' })
    reply('initialize', hello())
    await flush()
    reply('session/new', { sessionId: 'fresh' })
    await flush()
    update('tool_call_update', { toolCallId: 'read', kind: 'read', status: 'completed', rawOutput: 'read result' })
    await flush()
    select('.tool-line').click()
    await flush()
    update('agent_thought_chunk', { content: { type: 'text', text: 'Check the result.' } })
    update('tool_call_update', { toolCallId: 'run', kind: 'execute', status: 'completed', rawInput: { command: 'bun test' } })
    update('plan_update', { plan: { type: 'items', planId: 'plan', entries: [
      { status: 'completed', priority: 'medium', content: 'Read the source' },
      { status: 'in_progress', priority: 'high', content: 'Verify it' },
      { status: 'pending', priority: 'medium', content: 'Report back' },
    ] } })
    await flush()
    // Activity follows the chain as it grows, and says what it did.
    expect(select('.sub-trail .sub-task').textContent).toBe('Read 1 file, ran 1 command')
    select('.chain-thought > button').click()
    await flush()
    expect(select('.tool-thought').textContent).toBe('Check the result.')
    // Escape is the chat again, the chain one line in it.
    key(window, 'Escape')
    await flush()
    expect(document.querySelector('.activity-log')).toBeNull()
    expect(select('.tool-line').textContent).toContain('Read 1 file, ran 1 command')
    expect(select('.plan [aria-current=step]').textContent).toContain('Verify it')
    expect(select('.plan [aria-current=step] [title="High priority"]')).toBeDefined()
    expect(select('.lx-step-progress > :first-child span').style.getPropertyValue('--step-fill')).toBe('1')
  })
})

test("history is the window's menu of the chats, and localixd being installed or failing to install says so with a retry", async () => {
  await page(async ({ window, actions, flush, reply, note, select }) => {
    window.A('installing', { version: '0.1.0' })
    await flush()
    expect(select('#status b').textContent).toBe('Installing localixd 0.1.0…')
    const command = 'curl -fsSL https://dl.localix.ai/install.sh | sh'
    window.A('failed', { missing: true, why: 'the host was out of reach', command })
    await flush()
    expect(select('#status b').textContent).toBe('localixd could not be installed.')
    expect(select('#status .words').textContent).toContain('the host was out of reach')
    // One line that scrolls sideways, as a row of chips does: never wrapped.
    expect(select('#status .words').classList.contains('across')).toBe(true)
    expect(select('#status code').textContent).toBe(command)
    select('#status .act:last-child').click()
    expect(actions.at(-1)).toBe('k"relink"')
    window.A('begun', { folder: '/demo', version: 'test' })
    reply('initialize', hello())
    await flush()
    reply('session/list', { sessions: [{ sessionId: 'saved', cwd: '/demo', title: 'Saved' }] })
    reply('session/new', { sessionId: 'fresh' })
    await flush()
    note('_ai.localix/sessions/changed', { op: 'created', sessionId: 'another',
      session: { sessionId: 'another', cwd: '/demo', title: 'Other chat' } })
    await flush()
    select('#history').click()
    // The window's menu, under the button: the chats as its rows, and no panel of the page's.
    const asked = sure(actions.at(-1), 'a menu')
    expect(asked.startsWith('m ')).toBe(true)
    const rows: readonly MenuRow[] = JSON.parse(asked.slice(asked.indexOf('[')))
    expect(rows.map((row) => row.label).sort()).toEqual(['Other chat', 'Saved'])
    expect(window.document.querySelector('.panel')).toBeNull()
    window.chosen(rows.findIndex((row) => row.label === 'Saved'))
    await flush()
    reply('session/resume', {})
    await flush()
    expect(window.document.title).toBe('Saved')
  })
})

test('the corner actions start a fresh conversation without opening another pane', async () => {
  await page(async ({ window, document, sent, flush, reply, finish, select, type, key }) => {
    const add = select<HTMLButtonElement>('[aria-label="New Conversation"]')
    const made = () => sent.filter((call) => call.method === 'session/new')
    expect(add.disabled).toBe(true)
    expect(document.querySelector('#title')).toBeNull()
    window.A('begun', { folder: '/demo', version: 'test' })
    reply('initialize', hello())
    await flush()
    reply('session/new', { sessionId: 'first' })
    await flush()
    expect([...document.querySelectorAll('.start-row .label')].map((row) => row.textContent))
      .toEqual(['Add Context…', 'Commands', 'Chat History'])
    // A new chat not sent to yet is the new chat: New Conversation only takes the field.
    select('#send').focus()
    add.click()
    await flush()
    expect(made()).toHaveLength(1)
    expect(document.activeElement).toBe(select('#input'))
    type(select('#input'), 'hello')
    key(select('#input'), 'Enter')
    await flush()
    // The turn ends with the idle state of this chat's own session.
    finish('end_turn', undefined, 'first')
    await flush()
    add.click()
    await flush()
    expect(made()).toHaveLength(2)
    expect(add.disabled).toBe(true)
    reply('session/new', { sessionId: 'next' })
    await flush()
    expect(add.disabled).toBe(false)
    expect(document.activeElement).toBe(select('#input'))
  })
})

test('activity reveals steps, then results and raw details without opening unrelated rows', async () => {
  await page(async ({ window, document, flush, reply, update, finish, select, type, key }) => {
    window.A('begun', { folder: '/demo', version: 'test' })
    reply('initialize', hello())
    await flush()
    reply('session/new', { sessionId: 'fresh' })
    await flush()
    const input = select<HTMLTextAreaElement>('#input')
    type(input, 'Review the changes')
    key(input, 'Enter')
    await flush()
    update('tool_call_update', { toolCallId: 'read', kind: 'read', title: 'Read', status: 'completed',
      locations: [{ path: '/demo/readme.md' }],
      content: [{ type: 'content', content: { type: 'text', text: 'Long file contents' } }],
      rawInput: { path: '/demo/readme.md', limit: 50 } })
    update('agent_thought_chunk', { content: { type: 'text', text: 'A long internal note.' } })
    update('tool_call_update', { toolCallId: 'run', kind: 'execute', title: 'Check', status: 'completed',
      rawInput: { command: 'check' }, rawOutput: 'All passed' })
    finish('end_turn')
    await flush()
    const chain = select('.tool-line')
    expect(chain.textContent).toContain('Read 1 file, ran 1 command')
    expect(chain.getAttribute('aria-haspopup')).toBe('dialog')
    expect(document.querySelector('.chain-steps')).toBeNull()
    chain.click()
    await flush()
    const read = select('.tool-row > button')
    expect(read.getAttribute('aria-expanded')).toBe('false')
    expect(document.querySelector('.tool-body')).toBeNull()
    expect(select('.chain-thought > button').getAttribute('aria-expanded')).toBe('false')
    read.click()
    await flush()
    // A file the agent read is its code, numbered, under the row that names it.
    expect(select('.tool-body .dl-code code').textContent).toBe('Long file contents')
    expect(select('.tool-body .dl-code .dn').textContent).toBe('1')
    expect(document.querySelector('.tool-body .code-head')).toBeNull()
    expect([...document.querySelectorAll('.tool-row > button')].map((b) => b.getAttribute('aria-expanded')))
      .toEqual(['true', 'false'])
  })
})

test('a long tool run keeps one row until opened and mounts none of the unused output', async () => {
  await page(async ({ window, document, flush, reply, update, finish, select, type, key }) => {
    window.A('begun', { folder: '/demo', version: 'test' })
    reply('initialize', hello())
    await flush()
    reply('session/new', { sessionId: 'fresh' })
    await flush()
    const input = select<HTMLTextAreaElement>('#input')
    type(input, 'Check the project')
    key(input, 'Enter')
    await flush()
    for (let i = 0; i < 64; i++) {
      update('tool_call_update', { toolCallId: `call-${i}`, kind: 'execute', title: `Check ${i}`, status: 'completed',
        rawOutput: 'result line\n'.repeat(800) })
    }
    finish()
    await flush()
    expect(document.querySelectorAll('.tool-line')).toHaveLength(1)
    expect(document.querySelectorAll('.chain-steps, .io-text')).toHaveLength(0)
    select('.tool-line').click()
    await flush()
    // Activity is the chain's own view: every step is a row, none of them open.
    expect(document.querySelector('.chain-more')).toBeNull()
    expect(document.querySelectorAll('.chain-steps > li')).toHaveLength(64)
    expect(document.querySelectorAll('.io-text')).toHaveLength(0)
    select('.tool-row > button').click()
    await flush()
    expect(document.querySelectorAll('.io-text')).toHaveLength(1)
    expect(select('.io[aria-label="Out"] .io-text').textContent.split('\n')).toHaveLength(200)
    select('.tool-body .tool-more').click()
    await flush()
    expect(select('.io[aria-label="Out"] .io-text').textContent.split('\n')).toHaveLength(800)
  })
})

test('a command shows what it printed and how it ended, as localixd tells its terminal', async () => {
  await page(async ({ window, flush, reply, update, finish, select, type, key, sent }) => {
    window.A('begun', { folder: '/demo', version: 'test' })
    // ACP v2 tells a command's terminal in its updates: the chat asks for nothing beside the
    // extension.
    expect(sure(sent.at(-1), 'initialize').params).toMatchObject({ protocolVersion: 2, capabilities: { _meta: { 'ai.localix/protocol': 4 } } })
    reply('initialize', hello())
    await flush()
    reply('session/new', { sessionId: 'fresh' })
    await flush()
    const input = select<HTMLTextAreaElement>('#input')
    type(input, 'List the files')
    key(input, 'Enter')
    await flush()
    update('tool_call_update', { toolCallId: 'ls', kind: 'execute', title: 'ls -la', status: 'pending',
      rawInput: { command: 'ls -la', description: 'List files' }, content: [{ type: 'terminal', terminalId: 'ls' }] })
    const terminal = (body: Record<string, unknown>) => update('terminal_update', { terminalId: 'ls', ...body })
    terminal({ command: 'ls -la' })
    terminal({ output: { data: btoa('a.txt\nsrc\n') } })
    terminal({ exitStatus: { exitCode: 1 } })
    update('tool_call_update', { toolCallId: 'ls', status: 'failed' })
    finish('end_turn')
    await flush()
    select('.tool-line').click()
    await flush()
    // The only call of a chain is open in Activity, a failed one too.
    expect(select('.tool-row > button').getAttribute('aria-expanded')).toBe('true')
    expect(select('.tool-row .what').textContent).toBe('List files')
    // In, the command; Out, what it printed; how it ended on its row.
    expect(select('.io[aria-label="In"] .io-command').textContent).toBe('ls -la')
    expect(select('.io[aria-label="Out"] .io-text').textContent).toBe('a.txt\nsrc')
    expect(select('.tool-row .exit').textContent).toBe('exit 1')
  })
})
