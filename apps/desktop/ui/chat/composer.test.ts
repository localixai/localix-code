//! The composer: Send's states, the queue, drawing once a frame, and the usage card.
import { expect, test } from 'bun:test'
import { last, page, prompts, ready } from './test-page'

test('Send is off, sends, stops the agent, or queues behind it, and says which', async () => {
  await page(async (view) => {
    const { sent, flush, reply, select, type, key } = view
    await ready(view)
    const send = select<HTMLButtonElement>('#send')
    const look = () => [send.dataset.state, send.getAttribute('aria-label'), send.title, send.disabled]
    expect(look()).toEqual(['off', 'Send', 'Send', true])
    const input = select<HTMLTextAreaElement>('#input')
    expect(input.placeholder).toBe('Ask anything — / for commands, @ for files')
    type(input, 'Hello')
    await flush()
    expect(look()).toEqual(['send', 'Send', 'Send (Return)', false])
    key(input, 'Enter')
    await flush()
    expect(look()).toEqual(['stop', 'Stop', 'Stop (Esc)', false])
    expect(input.placeholder).toBe('Type to queue…')
    type(input, 'Next')
    await flush()
    expect(look()).toEqual(['queue', 'Queue', 'Queue (Return)', false])
    // Escape with words in the field does not stop the agent; with none, it does.
    key(input, 'Escape')
    expect(sent.some((call) => call.method === 'session/cancel')).toBe(false)
    type(input, '')
    await flush()
    key(input, 'Escape')
    await flush()
    expect(last(sent).method).toBe('session/cancel')
    expect(look()).toEqual(['off', 'Send', 'Send', true])
    view.finish('cancelled')
    await flush()
    expect(input.placeholder).toBe('Reply…')
    expect(look()[0]).toBe('off')
  })
})

test('a message sent while the agent works waits, goes on the turn\'s end, and Stop pauses the rest', async () => {
  await page(async (view) => {
    const { document, sent, flush, reply, select, type, key } = view
    await ready(view)
    const input = select<HTMLTextAreaElement>('#input')
    type(input, 'First')
    key(input, 'Enter')
    await flush()
    for (const text of ['Second', 'Third']) {
      type(input, text)
      key(input, 'Enter')
      await flush()
    }
    expect([...document.querySelectorAll('#queue .queued .text')].map((row) => row.textContent))
      .toEqual(['Second', 'Third'])
    expect(input.value).toBe('')
    expect(prompts(sent)).toEqual(['First'])
    view.finish('end_turn')
    await flush()
    expect(prompts(sent)).toEqual(['First', 'Second'])
    expect(document.querySelectorAll('#queue .queued')).toHaveLength(1)
    select('#send').click()
    await flush()
    expect(last(sent).method).toBe('session/cancel')
    view.finish('cancelled')
    await flush()
    expect(prompts(sent)).toEqual(['First', 'Second'])
    expect(select('#queue .queue-paused').textContent).toContain('Paused')
    select('[aria-label=Edit]').click()
    await flush()
    expect(input.value).toBe('Third')
    expect(document.querySelector('#queue')).toBeNull()
    key(input, 'Enter')
    await flush()
    type(input, 'Fourth')
    key(input, 'Enter')
    await flush()
    select('[aria-label="Send Now"]').click()
    await flush()
    expect(last(sent).method).toBe('session/cancel')
    view.finish('cancelled')
    await flush()
    expect(prompts(sent)).toEqual(['First', 'Second', 'Third', 'Fourth'])
    expect(document.querySelector('#queue')).toBeNull()
  })
})

test('a streamed reply is drawn once a frame, however many chunks the frame brought', async () => {
  await page(async (view) => {
    const { window, document, flush, update, select } = view
    await ready(view)
    const held: FrameRequestCallback[] = []
    const frame = window.requestAnimationFrame
    window.requestAnimationFrame = (run) => held.push(run)
    try {
      for (let i = 0; i < 12; i++) {
        update('agent_message_chunk', { content: { type: 'text', text: `part ${i} ` } })
        await new Promise((resolve) => setTimeout(resolve, 0))
      }
      expect(held).toHaveLength(1)
      expect(document.querySelector('.say')).toBeNull()
      held.splice(0).forEach((run) => run(0))
      await flush()
      expect(select('.say').textContent).toContain('part 11')
      expect(held).toHaveLength(0)
    } finally {
      window.requestAnimationFrame = frame
    }
  })
})

test('a usage card opened by pointing closes once the pointer leaves it and its button', async () => {
  await page(async (view) => {
    const { window, document, flush, update, select } = view
    await ready(view)
    update('usage_update', { size: 1000, used: 800 })
    await flush()
    const usage = select('#usage')
    expect(usage.dataset.tone).toBe('high')
    const over = (node: Element) => node.dispatchEvent(new window.MouseEvent('mouseover', { bubbles: true }))
    // Waited for, not timed: the card opens 200 ms after the pointer, and a busy machine draws it
    // later than that.
    const until = async (done: () => boolean) => {
      for (let tries = 0; tries < 100 && !done(); tries++) await flush(20)
    }
    const card = () => document.querySelector('.panel.card')
    over(usage)
    await until(() => card() !== null)
    over(select('.panel.card'))
    await flush(260)
    expect(card()).not.toBeNull()
    over(select('#log'))
    await until(() => card() === null)
    expect(card()).toBeNull()
  })
})
