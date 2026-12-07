/**
 * Drafted intents reach the core resolved and in arrival order: a `prompt` with its parts read,
 * a `session.new` with its first prompt's parts read (or none), a slow resolve never overtaken.
 */
import { describe, expect, test } from 'bun:test'

import type { CoreIntent, DraftPart, PromptPart } from '@localix-code/contracts'
import { promptKey, sessionId, viewId } from '@localix-code/contracts'

import { promptChain } from '../src/prompt-chain.ts'

const view = viewId('sidebar')
const session = sessionId('s1')
const first = promptKey('k1')
const second = promptKey('k2')
const silent = {
  debug: () => undefined,
  info: () => undefined,
  warn: () => undefined,
  error: () => undefined,
}

/** Resolves a text part to its upper case, after `delay` ms when the text says `slow`. */
async function resolve(parts: readonly DraftPart[]): Promise<readonly PromptPart[]> {
  const out: PromptPart[] = []
  for (const part of parts) {
    if (part.kind === 'image' || part.kind === 'ref') continue
    if (part.text.includes('slow')) await new Promise((done) => setTimeout(done, 20))
    out.push({ kind: 'text', text: part.text.toUpperCase() })
  }
  return out
}

describe('promptChain', () => {
  if (view === null || session === null || first === null || second === null) throw new Error('ids')

  test('a new session with a first prompt, then a prompt: resolved, in arrival order', async () => {
    const seen: CoreIntent[] = []
    const chain = promptChain({
      resolve,
      toCore: (_view, intent) => seen.push(intent),
      log: silent,
    })
    chain.sessionNew(view, {
      type: 'session.new',
      harness: null,
      cwd: '/w',
      prompt: { key: first, parts: [{ kind: 'text', text: 'slow start' }] },
      model: null,
    })
    chain.prompt(view, {
      type: 'prompt',
      session,
      key: second,
      parts: [{ kind: 'text', text: 'next' }],
    })
    await chain.idle()
    expect(seen).toEqual([
      {
        type: 'session.new',
        harness: null,
        cwd: '/w',
        prompt: { key: first, parts: [{ kind: 'text', text: 'SLOW START' }] },
        model: null,
      },
      { type: 'prompt', session, key: second, parts: [{ kind: 'text', text: 'NEXT' }] },
    ])
  })

  test('a new session without a prompt passes through', async () => {
    const seen: CoreIntent[] = []
    const chain = promptChain({
      resolve,
      toCore: (_view, intent) => seen.push(intent),
      log: silent,
    })
    chain.sessionNew(view, {
      type: 'session.new',
      harness: null,
      cwd: null,
      prompt: null,
      model: null,
    })
    await chain.idle()
    expect(seen).toEqual([
      { type: 'session.new', harness: null, cwd: null, prompt: null, model: null },
    ])
  })

  test('a failed resolve is logged and does not stop the next one', async () => {
    const seen: CoreIntent[] = []
    const errors: string[] = []
    const chain = promptChain({
      resolve: async (parts) => {
        if (parts.length === 0) throw new Error('boom')
        return resolve(parts)
      },
      toCore: (_view, intent) => seen.push(intent),
      log: { ...silent, error: (text) => errors.push(text) },
    })
    chain.prompt(view, { type: 'prompt', session, key: first, parts: [] })
    chain.prompt(view, {
      type: 'prompt',
      session,
      key: second,
      parts: [{ kind: 'text', text: 'ok' }],
    })
    await chain.idle()
    expect(seen).toHaveLength(1)
    expect(errors).toEqual(['sending the prompt: boom'])
  })
})
