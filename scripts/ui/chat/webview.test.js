//! The release bundle runs against the same page kit and ACP frames as the embedded WebView.
import { expect, test } from 'bun:test'
import { Window } from 'happy-dom'

const source = (path) => Bun.file(new URL(path, import.meta.url)).text()

async function page(use) {
  const window = new Window({ settings: {
    disableJavaScriptEvaluation: false, disableCSSFileLoading: true, disableJavaScriptFileLoading: true,
  } })
  const document = window.document
  const errors = []
  window.addEventListener('error', (event) => errors.push(event.error ?? event.message))
  const sent = []
  const actions = []
  window.ipc = { postMessage(text) {
    if (text.startsWith('k{')) sent.push(JSON.parse(text.slice(1)))
    actions.push(text)
  } }
  const flush = async () => {
    await new Promise((resolve) => setTimeout(resolve, 12))
    if (errors.length) throw errors[0]
  }
  function reply(method, result) {
    const request = sent.findLast((message) => message.method === method)
    expect(request).toBeDefined()
    window.A('recv', { id: request.id, result })
  }
  function fail(method, error) {
    const request = sent.findLast((message) => message.method === method)
    expect(request).toBeDefined()
    window.A('recv', { id: request.id, error })
  }
  function update(sessionUpdate, body = {}, sessionId = 'fresh') {
    window.A('recv', { method: 'session/update', params: { sessionId, update: { sessionUpdate, ...body } } })
  }
  const select = (selector) => {
    const element = document.querySelector(selector)
    expect(element, selector).not.toBeNull()
    return element
  }
  const type = (node, value) => {
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(node), 'value').set.call(node, value)
    node.setSelectionRange(value.length, value.length)
    node.dispatchEvent(new window.Event('input', { bubbles: true }))
  }
  const key = (node, value) => node.dispatchEvent(new window.KeyboardEvent('keydown',
    { key: value, bubbles: true, cancelable: true }))
  try {
    document.body.innerHTML = '<div id="chat"></div>'
    const scripts = await Promise.all(['../../../src/page/kit.js', '../../../src/page/across.js',
      '../../../src/acp/chat.bundle.js'].map(source))
    window.eval(scripts.join(''))
    await flush()
    await use({ window, document, sent, actions, flush, reply, fail, update, select, type, key })
  } finally {
    await window.happyDOM.close()
  }
}

test('the chat sends commands and files, renders streamed Markdown, and answers permissions', async () => {
  await page(async ({ window, sent, actions, flush, reply, update, select, type, key }) => {
    expect(actions[0]).toBe('r 0 0')
    expect(select('#send').disabled).toBe(true)
    window.A('begun', { folder: '/demo', version: 'test' })
    reply('initialize', {})
    await flush()
    reply('session/new', { sessionId: 'fresh', configOptions: [{
      id: 'model', name: 'Model', category: 'model', currentValue: 'old',
      options: [{ value: 'old', name: 'Old' }, { value: 'new', name: 'New' }],
    }] })
    await flush()
    select('#model .model').click()
    await flush()
    expect(select('#model-values .row[aria-pressed=true]').textContent).toBe('Old')
    select('#model-values .row[aria-pressed=false]').click()
    expect(sent.at(-1)).toMatchObject({
      method: 'session/set_config_option', params: { value: 'new' },
    })
    reply('session/set_config_option', {})
    update('available_commands_update', { availableCommands: [{ name: 'review', description: 'Review changes' }] })
    const input = select('#input')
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
    await flush()
    reply('_ai.localix/files/search', { matches: [
      { path: 'reports', kind: 'dir' }, { path: 'readme.md', kind: 'file' },
    ] })
    await flush()
    expect(select('#inline').getAttribute('aria-label')).toBe('Files')
    expect(select('#inline [aria-selected=true] .caption b').textContent).toBe('reports')
    const folder = select('#inline #opt0 svg path').getAttribute('d')
    const documentIcon = select('#inline #opt1 svg path').getAttribute('d')
    expect(folder).not.toBe(documentIcon)
    key(input, 'Tab')
    await flush()
    expect(input.value).toBe('/review @reports/')
    expect(sent.at(-1)).toMatchObject({ method: '_ai.localix/files/search', params: { query: 'reports/' } })
    type(input, '/review @re')
    await flush()
    reply('_ai.localix/files/search', { matches: [{ path: 'readme.md', kind: 'file' }] })
    await flush()
    key(input, 'Tab')
    await flush()
    expect(input.value).toBe('/review @readme.md ')
    key(input, 'Enter')
    await flush()
    expect(sent.at(-1)).toMatchObject({ method: 'session/prompt', params: { prompt: [
      { type: 'text', text: '/review @readme.md ' },
      { type: 'resource_link', uri: 'file:///demo/readme.md' },
    ] } })
    const draft = select('#log .you')
    update('agent_message_chunk', { content: { type: 'text', text: '## Heading\n\n' } })
    update('agent_message_chunk', { content: { type: 'text', text: '**Bold**' } })
    update('tool_call', { toolCallId: 'edit', title: 'Edit document', status: 'pending',
      locations: [{ path: 'readme.md' }] })
    await flush()
    expect(select('.say h2').textContent).toBe('Heading')
    expect(select('.say strong').textContent).toBe('Bold')
    expect(select('#log .you')).toBe(draft)
    const activity = select('.tool-chain > button')
    activity.click()
    update('tool_call_update', { toolCallId: 'edit', status: 'completed', content: [
      { type: 'diff', path: 'readme.md', oldText: 'old', newText: 'new' },
    ] })
    window.A('recv', { method: 'session/request_permission', id: 99, params: {
      sessionId: 'fresh', options: [{ kind: 'allow_once', name: 'Allow', optionId: 'allow' }],
    } })
    await flush()
    expect(select('.tool-chain > button')).toBe(activity)
    expect(activity.getAttribute('aria-expanded')).toBe('true')
    expect(select('.tool-chain .add').textContent).toBe('+ new')
    select('.ask button').click()
    expect(sent.at(-1)).toMatchObject({ id: 99, result: { outcome: { optionId: 'allow' } } })
    reply('session/prompt', { stopReason: 'end_turn', usage: { totalTokens: 3 } })
    await flush()
    expect(select('#send').getAttribute('aria-label')).toBe('Send')
  })
})

test('a failed reply exposes its cause once in the transcript and offers one retry', async () => {
  await page(async ({ window, document, sent, flush, reply, fail, select, type, key }) => {
    window.A('begun', { folder: '/demo', version: 'test' })
    reply('initialize', {})
    await flush()
    reply('session/new', { sessionId: 'fresh' })
    await flush()
    const input = select('#input')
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
    error.querySelector('.act').click()
    await flush()
    expect(sent.filter((message) => message.method === 'session/prompt')).toHaveLength(2)
    expect(!!document.querySelector('.end .act')).toBe(false)
  })
})

test('browsing agents does not change the model; an explicit switch loads an unlisted agent', async () => {
  await page(async ({ window, document, sent, flush, reply, select, type, key }) => {
    const claude = { group: 'alpha', name: 'Alpha', options: [{ value: 'alpha/one', name: 'Alpha One' }] }
    const beta = { group: 'beta', name: 'Beta', options: [{ value: 'beta', name: 'Beta' }] }
    const option = (currentValue, options) => ({ id: 'model', category: 'model', currentValue, options })
    window.A('begun', { folder: '/demo', version: 'test' })
    reply('initialize', {})
    await flush()
    reply('session/new', { sessionId: 'fresh', configOptions: [option('alpha/one', [claude, beta])] })
    await flush()
    select('#model .model').click()
    await flush()
    const picker = select('.model-picker')
    const betaTab = [...picker.querySelectorAll('[role=tab]')].find((tab) => tab.textContent.includes('Beta'))
    betaTab.click()
    await flush()
    expect(sent.some((call) => call.method === 'session/set_config_option')).toBe(false)
    select('#model-values .row').click()
    await flush()
    expect(sent.at(-1)).toMatchObject({ method: 'session/set_config_option', params: { value: 'beta' } })
    expect(picker.textContent).toContain('Loading models')
    const ready = { ...beta, options: [{ value: 'beta/fast', name: 'Fast' }, { value: 'beta/smart', name: 'Smart' }] }
    reply('session/set_config_option', { configOptions: [option('beta/fast', [ready, claude])] })
    await flush()
    expect(select('.model-picker')).toBe(picker)
    expect(select('.model-picker [aria-selected=true]')).toBe(betaTab)
    expect(select('#model-values').textContent).toContain('Smart')
    const search = select('[aria-label="Search models"]')
    expect(document.activeElement).toBe(search)
    type(search, 'nothing here')
    await flush()
    expect(select('#model-values .none').textContent).toBe('No matching models')
    type(search, 'smart')
    await flush()
    expect(picker.querySelectorAll('#model-values .row')).toHaveLength(1)
    key(search, 'Enter')
    await flush()
    expect(document.querySelector('.model-picker')).toBeNull()
    expect(sent.at(-1).params.value).toBe('beta/smart')
  })
})

test('model search crosses agents, pinning changes no model, and confirmed choices become recent', async () => {
  await page(async ({ window, document, sent, flush, reply, select, type, key }) => {
    const option = { id: 'model', category: 'model', currentValue: 'a/one', options: [
      { group: 'a', name: 'Alpha', options: [{ value: 'a/one', name: 'Alpha One' }, { value: 'a/two', name: 'Alpha Two' }] },
      { group: 'b', name: 'Beta', options: [{ value: 'b/deep', name: 'Deep', description: 'Long tasks' }] },
    ] }
    window.A('begun', { folder: '/demo', version: 'test' })
    reply('initialize', {})
    await flush()
    reply('session/new', { sessionId: 'fresh', configOptions: [option] })
    await flush()
    select('#model .model').click()
    await flush()
    const search = select('[aria-label="Search models"]')
    type(search, 'beta long')
    await flush()
    expect(select('.model-choice').textContent).toContain('Deep')
    select('[aria-label="Pin Deep"]').click()
    await flush()
    expect(sent.some(({ method }) => method === 'session/set_config_option')).toBe(false)
    key(search, 'Escape')
    await flush()
    expect(document.querySelector('.model-picker')).not.toBeNull()
    expect(select('#model-values').textContent).toContain('Pinned')
    expect(select('[aria-label="Unpin Deep"]').getAttribute('aria-pressed')).toBe('true')
    type(search, 'alpha two')
    await flush()
    key(search, 'Enter')
    await flush()
    expect(sent.at(-1).params.value).toBe('a/two')
    reply('session/set_config_option', { configOptions: [{ ...option, currentValue: 'a/two' }] })
    await flush()
    select('#model .model').click()
    await flush()
    expect(select('#model-values').textContent).toContain('Recent')
    expect(select('.model-choice[aria-pressed=true]').textContent).toContain('Alpha Two')
  })
})

test('the chat footer only shows usage when known and routes back to its shell', async () => {
  await page(async ({ window, actions, flush, reply, update, select }) => {
    expect(select('#usage').hidden).toBe(true)
    select('.terminal-jump').click()
    expect(actions.at(-1)).toBe('k"terminal"')
    window.A('begun', { folder: '/demo', version: 'test' })
    reply('initialize', {})
    await flush()
    reply('session/new', { sessionId: 'fresh' })
    await flush()
    update('usage_update', { size: 1000, used: 230 })
    await flush()
    expect(select('#usage').textContent).toBe('23%')
    select('#usage').click()
    await flush()
    expect(select('.panel.card').textContent).toContain('Context 23% full')
  })
})

test('the footer groups model and reasoning beside the usage for that agent', async () => {
  await page(async ({ window, sent, flush, reply, select }) => {
    const model = { id: 'model', category: 'model', currentValue: 'alpha/fast',
      options: [{ group: 'alpha', name: 'Alpha', options: [{ value: 'alpha/fast', name: 'Fast' }] }] }
    const effort = { id: 'effort', category: 'thought_level', currentValue: 'high',
      options: [{ value: 'low', name: 'Low' }, { value: 'high', name: 'High' }] }
    window.A('begun', { folder: '/demo', version: 'test' })
    reply('initialize', { _meta: { 'ai.localix/daemon': { harnesses: [{
      id: 'alpha', name: 'Alpha', icon: '<svg viewBox="0 0 16 16"><path d="M1 1h9" /></svg>',
    }] } } })
    await flush()
    reply('session/new', { sessionId: 'fresh', configOptions: [model, effort] })
    await flush()
    const bar = select('.chat-footer')
    expect(select('#model').parentElement === bar).toBe(true)
    expect(select('#model .model').textContent).toBe('FastHigh')
    expect(select('#model .model svg path').getAttribute('d')).toBe('M1 1h9')
    expect(!!window.document.querySelector('.usage-agent')).toBe(false)
    expect(!!window.document.querySelector('#surface #model')).toBe(false)
    expect(bar.querySelector('#usage').previousElementSibling.id).toBe('model')
    const future = new Date(Date.now() + 3_600_000).toISOString()
    reply('_ai.localix/usage/list', { usage: [{ harness: 'alpha', state: 'ok', checkedAt: new Date().toISOString(),
      windows: [{ id: 'five_hour', label: '5-hour limit', usedPercent: 12, resetsAt: future },
        { id: 'weekly', label: 'Weekly limit', usedPercent: 23, resetsAt: future }] }] })
    await flush()
    expect(select('#usage').textContent).toContain('12%')
    expect(select('#usage').textContent).toContain('23%')
    select('.usage-refresh').click()
    expect(sent.at(-1).method).toBe('_ai.localix/usage/refresh')
    reply('_ai.localix/usage/refresh', { usage: [] })
    select('#model .model').click()
    await flush()
    select('.reasoning-toggle').click()
    await flush()
    select('.reasoning-choice[aria-pressed=false]').click()
    expect(sent.at(-1).params).toMatchObject({ configId: 'effort', value: 'low' })
    reply('session/set_config_option', { configOptions: [model, { ...effort, currentValue: 'low' }] })
    await flush()
    expect(select('#model .model').textContent).toBe('FastLow')
    expect(select('.reasoning-choice[aria-pressed=true]').textContent).toBe('Low')
  })
})

test('a growing chain retains its disclosure and the plan marks the actual active step', async () => {
  await page(async ({ window, flush, reply, update, select }) => {
    window.A('begun', { folder: '/demo', version: 'test' })
    reply('initialize', {})
    await flush()
    reply('session/new', { sessionId: 'fresh' })
    await flush()
    update('tool_call', { toolCallId: 'read', kind: 'read', status: 'completed', rawOutput: 'read result' })
    await flush()
    const trigger = select('.tool-chain > button')
    trigger.click()
    update('agent_thought_chunk', { content: { type: 'text', text: 'Check the result.' } })
    update('tool_call', { toolCallId: 'run', kind: 'execute', status: 'completed', rawInput: { command: 'bun test' } })
    update('plan', { entries: [
      { status: 'completed', content: 'Read the source' },
      { status: 'in_progress', priority: 'high', content: 'Verify it' },
      { status: 'pending', content: 'Report back' },
    ] })
    await flush()
    expect(select('.tool-chain > button')).toBe(trigger)
    expect(trigger.getAttribute('aria-expanded')).toBe('true')
    expect(trigger.textContent).toContain('Read 1 file, Ran 1 command')
    select('.chain-thought > button').click()
    await flush()
    expect(select('.tool-thought').textContent).toBe('Check the result.')
    expect(select('.plan [aria-current=step]').textContent).toContain('Verify it')
    expect(select('.plan [aria-current=step] [title="High priority"]')).toBeDefined()
    expect(select('.lx-step-progress > :first-child span').style.getPropertyValue('--step-fill')).toBe('1')
  })
})

test('history stays searchable during a refresh and a missing daemon offers reconnect actions', async () => {
  await page(async ({ window, actions, flush, reply, select, type, key }) => {
    window.A('failed', { missing: true })
    await flush()
    expect(select('#status code').textContent).toBe('localixd')
    select('#status .act:last-child').click()
    expect(actions.at(-1)).toBe('k"relink"')
    window.A('begun', { folder: '/demo', version: 'test' })
    reply('initialize', {})
    await flush()
    reply('session/list', { sessions: [{ sessionId: 'saved', title: 'Saved' }] })
    reply('session/new', { sessionId: 'fresh' })
    await flush()
    select('#history').click()
    await flush()
    const input = select('.panel input')
    type(input, 'saved')
    window.A('recv', { method: '_ai.localix/sessions/changed', params: {
      session: { sessionId: 'another', cwd: '/demo', title: 'Other chat' },
    } })
    await flush()
    expect(select('.panel input')).toBe(input)
    expect(input.value).toBe('saved')
    expect(select('.panel .row .n').textContent).toBe('Saved')
    key(input, 'Enter')
    await flush()
    reply('session/load', {})
    await flush()
    expect(window.document.title).toBe('desk · Saved')
  })
})

test('the corner actions start a fresh conversation without opening another pane', async () => {
  await page(async ({ window, document, sent, flush, reply, select }) => {
    const add = select('[aria-label="New Conversation"]')
    expect(add.disabled).toBe(true)
    expect(document.querySelector('#title')).toBeNull()
    window.A('begun', { folder: '/demo', version: 'test' })
    reply('initialize', {})
    await flush()
    reply('session/new', { sessionId: 'first' })
    await flush()
    expect(select('.empty-chat').textContent).toBe('No messages yet')
    select('#history').click()
    await flush()
    expect(select('.panel')).toBeDefined()
    add.click()
    await flush()
    expect(document.querySelector('.panel')).toBeNull()
    expect(sent.filter((call) => call.method === 'session/new')).toHaveLength(2)
    expect(add.disabled).toBe(true)
    reply('session/new', { sessionId: 'next' })
    await flush()
    expect(add.disabled).toBe(false)
    expect(document.activeElement).toBe(select('#input'))
  })
})

test('activity reveals steps, then results and raw details without opening unrelated rows', async () => {
  await page(async ({ window, document, flush, reply, update, select, type, key }) => {
    window.A('begun', { folder: '/demo', version: 'test' })
    reply('initialize', {})
    await flush()
    reply('session/new', { sessionId: 'fresh' })
    await flush()
    const input = select('#input')
    type(input, 'Review the changes')
    key(input, 'Enter')
    await flush()
    update('tool_call', { toolCallId: 'read', kind: 'read', title: 'Read', status: 'completed',
      locations: [{ path: '/demo/readme.md' }],
      content: [{ type: 'content', content: { type: 'text', text: 'Long file contents' } }],
      rawInput: { path: '/demo/readme.md', limit: 50 } })
    update('agent_thought_chunk', { content: { type: 'text', text: 'A long internal note.' } })
    update('tool_call', { toolCallId: 'run', kind: 'execute', title: 'Check', status: 'completed',
      rawInput: { command: 'check' }, rawOutput: 'All passed' })
    reply('session/prompt', { stopReason: 'end_turn' })
    await flush()
    const chain = select('.tool-chain > button')
    expect(chain.textContent).toContain('Read 1 file, Ran 1 command')
    expect(chain.getAttribute('aria-expanded')).toBe('false')
    expect(document.querySelector('.chain-steps')).toBeNull()
    chain.click()
    await flush()
    const read = select('.tool-row > button')
    expect(read.getAttribute('aria-expanded')).toBe('false')
    expect(document.querySelector('.tool-results')).toBeNull()
    expect(select('.chain-thought > button').getAttribute('aria-expanded')).toBe('false')
    read.click()
    await flush()
    expect(select('.tool-results').textContent).toContain('Long file contents')
    expect(select('.tool-details > button').getAttribute('aria-expanded')).toBe('false')
    expect([...document.querySelectorAll('.tool-row > button')].map((b) => b.getAttribute('aria-expanded')))
      .toEqual(['true', 'false'])
  })
})

test('a long tool run keeps one row until opened and mounts none of the unused output', async () => {
  await page(async ({ window, document, flush, reply, update, select, type, key }) => {
    window.A('begun', { folder: '/demo', version: 'test' })
    reply('initialize', {})
    await flush()
    reply('session/new', { sessionId: 'fresh' })
    await flush()
    const input = select('#input')
    type(input, 'Check the project')
    key(input, 'Enter')
    await flush()
    for (let i = 0; i < 64; i++) {
      update('tool_call', { toolCallId: `call-${i}`, kind: 'execute', title: `Check ${i}`, status: 'completed',
        rawOutput: 'result line\n'.repeat(800) })
    }
    reply('session/prompt', {})
    await flush()
    expect(document.querySelectorAll('.tool-chain > button')).toHaveLength(1)
    expect(document.querySelectorAll('.chain-steps, .tool-raw')).toHaveLength(0)
    select('.tool-chain > button').click()
    await flush()
    expect(select('.chain-more').textContent.trim()).toBe('Show 56 earlier steps')
    expect(document.querySelectorAll('.chain-steps > li')).toHaveLength(8)
    expect(document.querySelectorAll('.tool-raw')).toHaveLength(0)
    select('.tool-row > button').click()
    await flush()
    expect(document.querySelectorAll('.tool-raw')).toHaveLength(1)
  })
})
