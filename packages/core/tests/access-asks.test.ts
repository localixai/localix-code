/**
 * A device asking this machine's owner for what its grant leaves to them
 * (`_ai.localix/access/ask`: a browser of the account asking for a shell): the ask stands among
 * the machine's devices until the person answers it here (this once, for the asking device's
 * connection, or for good, which localixd keeps in `access.toml`; Deny is "deny"), or until
 * localixd withdraws it (another device answered, its time ran out, the asking device left).
 */
import { expect, test } from 'bun:test'

import { Driver } from './support/driver.ts'

const ASK = {
  jsonrpc: '2.0',
  id: 77,
  method: '_ai.localix/access/ask',
  params: {
    device: { id: '4c769ca19f77fc7b0d96762d31be401f', name: 'Chrome on Mac' },
    capability: 'terminals.shell',
    target: { folder: '/work/alpha' },
    method: '_ai.localix/terminal/open',
  },
}

const SHOWN = {
  id: '77',
  device: 'Chrome on Mac',
  capability: 'terminals.shell',
  folder: '/work/alpha',
}

test('an ask stands among the machine’s devices until the person answers it', () => {
  const driver = new Driver().ready()
  driver.line(ASK)
  expect(driver.view.devices.asks).toEqual([SHOWN])
  driver.intent({ type: 'devices.answer', ask: '77', answer: 'always' })
  expect(driver.sent().at(-1)).toEqual({ jsonrpc: '2.0', id: 77, result: { answer: 'always' } })
  expect(driver.view.devices.asks).toEqual([])
})

/** What localixd is sent for an answer to the ask. */
function said(answer: 'once' | 'connection' | 'always' | 'deny') {
  const driver = new Driver().ready()
  driver.line(ASK)
  driver.intent({ type: 'devices.answer', ask: '77', answer })
  return driver.sent().at(-1)
}

test('each answer is said to localixd in its own word: once, the connection, for good', () => {
  expect(said('once')).toEqual({ jsonrpc: '2.0', id: 77, result: { answer: 'once' } })
  expect(said('connection')).toEqual({ jsonrpc: '2.0', id: 77, result: { answer: 'session' } })
  expect(said('deny')).toEqual({ jsonrpc: '2.0', id: 77, result: { answer: 'deny' } })
})

test('Deny says no; an ask localixd withdrew goes, and a late answer sends nothing', () => {
  const driver = new Driver().ready()
  driver.line(ASK)
  driver.intent({ type: 'devices.answer', ask: '77', answer: 'deny' })
  expect(driver.sent().at(-1)).toEqual({ jsonrpc: '2.0', id: 77, result: { answer: 'deny' } })
  driver.line({ ...ASK, id: 78 })
  driver.line({ jsonrpc: '2.0', method: '$/cancel_request', params: { requestId: 78 } })
  expect(driver.view.devices.asks).toEqual([])
  const before = driver.sent().length
  driver.intent({ type: 'devices.answer', ask: '78', answer: 'always' })
  expect(driver.sent().length).toBe(before)
})
