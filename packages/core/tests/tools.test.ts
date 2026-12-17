/**
 * Tool calls: created and merged by id with ACP's open sets mapped onto the view's closed ones,
 * raw input cut to its bound, terminals streamed into the tool and bounded, a diff parsed into
 * files, and the editor's diff view built from the file now, forward or back.
 */
import { describe, expect, test } from 'bun:test'

import { itemId } from '@localix-code/contracts'

import { Driver, must, SID } from './support/driver.ts'
import { REPLAY_COMPLETE, RESUME_RESULT, update } from './support/fixtures.ts'

const TOOL = must(itemId('call-1'))

/** Bytes as ACP sends a terminal's output: base64. */
const b64 = (bytes: readonly number[]): string => Buffer.from(bytes).toString('base64')
const said = (text: string): string => b64([...new TextEncoder().encode(text)])
const PATCH =
  'diff --git a/src/a.ts b/src/a.ts\n--- a/src/a.ts\n+++ b/src/a.ts\n@@ -1,2 +1,2 @@\n one\n-two\n+TWO\n'

function opened(): Driver {
  const driver = new Driver().ready()
  driver.intent({ type: 'session.open', id: SID })
  driver.line(REPLAY_COMPLETE)
  driver.answer('session/resume', RESUME_RESULT)
  return driver
}

const tool = (driver: Driver) => driver.view.open[SID]?.items.find((item) => item.id === TOOL)

function edit(driver: Driver, status: string): void {
  driver.line(
    update({
      sessionUpdate: 'tool_call_update',
      toolCallId: 'call-1',
      title: 'Edit a.ts',
      kind: 'edit',
      status,
      content: [
        {
          type: 'diff',
          changes: [{ operation: 'modify', path: '/w/src/a.ts' }],
          patch: { format: 'git_patch', text: PATCH },
        },
      ],
    }),
  )
}

describe('tools', () => {
  test('created, then merged; unknown kind and status read other and running', () => {
    const driver = opened()
    driver.line(
      update(
        {
          sessionUpdate: 'tool_call_update',
          toolCallId: 'call-1',
          title: 'Look',
          kind: 'teleport',
          status: 'warping',
          rawInput: { q: 'x'.repeat(9000) },
          capabilities: { cancel: {} },
        },
        { 'ai.localix/at': 5 },
      ),
    )
    const first = tool(driver)
    expect(first).toMatchObject({
      kind: 'tool',
      title: 'Look',
      tool: 'other',
      status: 'running',
      cancellable: true,
      startedAt: 5,
    })
    expect(first && 'input' in first ? first.input?.length : 0).toBeLessThan(8300)
    driver.line(
      update(
        { sessionUpdate: 'tool_call_update', toolCallId: 'call-1', status: 'completed' },
        { 'ai.localix/at': 9 },
      ),
    )
    expect(tool(driver)).toMatchObject({
      title: 'Look',
      status: 'completed',
      cancellable: false,
      endedAt: 9,
    })
  })
})

describe('terminals and diffs', () => {
  test('a terminal streams into the tool and keeps its last 256 KiB', () => {
    const driver = opened()
    driver.line(update({ sessionUpdate: 'terminal_update', terminalId: 't1', command: 'ls' }))
    driver.line(
      update({
        sessionUpdate: 'tool_call_update',
        toolCallId: 'call-1',
        content: [{ type: 'terminal', terminalId: 't1' }],
      }),
    )
    driver.line(
      update({ sessionUpdate: 'terminal_output_chunk', terminalId: 't1', data: said('a.ts\n') }),
    )
    driver.line(
      update({ sessionUpdate: 'terminal_update', terminalId: 't1', exitStatus: { exitCode: 0 } }),
    )
    const body = tool(driver)
    expect(body && 'body' in body ? body.body : null).toEqual([
      {
        kind: 'terminal',
        terminal: 't1',
        command: 'ls',
        cwd: null,
        output: 'a.ts\n',
        exit: { code: 0, signal: null },
      },
    ])
    driver.line(
      update({
        sessionUpdate: 'terminal_output_chunk',
        terminalId: 't1',
        data: said('z'.repeat(300 * 1024)),
      }),
    )
    const big = tool(driver)
    const output =
      big && 'body' in big && big.body[0] && 'output' in big.body[0] ? big.body[0].output : ''
    expect(output.length).toBe(256 * 1024)
  })
})

describe('terminal output and diffs', () => {
  test('a terminal reads its output from base64, a character cut between chunks kept whole', () => {
    const driver = opened()
    const bytes = [...new TextEncoder().encode('ok — ✓\n')]
    driver.line(
      update({
        sessionUpdate: 'tool_call_update',
        toolCallId: 'call-1',
        content: [{ type: 'terminal', terminalId: 't2' }],
      }),
    )
    driver.line(
      update({
        sessionUpdate: 'terminal_update',
        terminalId: 't2',
        output: { data: b64([0x24, 0x20]) },
      }),
    )
    driver.line(
      update({
        sessionUpdate: 'terminal_output_chunk',
        terminalId: 't2',
        data: b64(bytes.slice(0, 4)),
      }),
    )
    driver.line(
      update({
        sessionUpdate: 'terminal_output_chunk',
        terminalId: 't2',
        data: b64(bytes.slice(4)),
      }),
    )
    const item = tool(driver)
    const body = item && 'body' in item ? item.body[0] : undefined
    expect(body && 'output' in body ? body.output : null).toBe('$ ok — ✓\n')
  })

  test('a diff is parsed into files with counts and numbered lines', () => {
    const driver = opened()
    edit(driver, 'pending')
    const item = tool(driver)
    const diff = item && 'body' in item ? item.body[0] : undefined
    expect(diff && 'files' in diff ? diff.files[0] : null).toMatchObject({
      path: '/w/src/a.ts',
      op: 'modify',
      added: 1,
      removed: 1,
    })
  })
})

describe('the diff view', () => {
  test('diff.open of a pending change: now → patch applied', () => {
    const driver = opened()
    edit(driver, 'pending')
    const read = driver.intent({
      type: 'diff.open',
      session: SID,
      tools: [TOOL],
      path: '/w/src/a.ts',
    })
    const request = read.find((effect) => effect.kind === 'read')
    expect(request).toMatchObject({ kind: 'read', path: '/w/src/a.ts' })
    const effects = driver.event({
      kind: 'file',
      request: request && 'request' in request ? request.request : -1,
      text: 'one\ntwo\n',
    })
    expect(effects.find((effect) => effect.kind === 'diff')).toEqual({
      kind: 'diff',
      path: '/w/src/a.ts',
      title: 'a.ts (Edit a.ts)',
      before: 'one\ntwo\n',
      after: 'one\nTWO\n',
    })
  })

  test('diff.open of a landed change: patch undone → now; a stale file shows the hunks', () => {
    const driver = opened()
    edit(driver, 'completed')
    const ask = (text: string) => {
      const read = driver
        .intent({ type: 'diff.open', session: SID, tools: [TOOL], path: '/w/src/a.ts' })
        .find((effect) => effect.kind === 'read')
      return driver
        .event({ kind: 'file', request: read && 'request' in read ? read.request : -1, text })
        .find((effect) => effect.kind === 'diff')
    }
    expect(ask('one\nTWO\n')).toMatchObject({ before: 'one\ntwo\n', after: 'one\nTWO\n' })
    expect(ask('something else\n')).toMatchObject({ before: 'one\ntwo\n', after: 'one\nTWO\n' })
  })
})

describe('tool images', () => {
  test('ACP image tool content folds into an image body alongside text', () => {
    const driver = opened()
    driver.line(
      update({
        sessionUpdate: 'tool_call_update',
        toolCallId: 'call-1',
        title: 'window',
        status: 'completed',
        content: [
          { type: 'content', content: { type: 'text', text: 'p:1: Screenshot of the page.' } },
          { type: 'content', content: { type: 'image', mimeType: 'image/jpeg', data: '/9j/4AAQ' } },
        ],
      }),
    )
    const item = tool(driver)
    expect(item && 'body' in item ? item.body : null).toEqual([
      { kind: 'text', markdown: 'p:1: Screenshot of the page.' },
      { kind: 'image', mime: 'image/jpeg', data: '/9j/4AAQ' },
    ])
  })

  test('image chunks append and empty image payloads do not emit image bodies', () => {
    const driver = opened()
    driver.line(
      update({
        sessionUpdate: 'tool_call_update',
        toolCallId: 'call-1',
        title: 'window',
        status: 'in_progress',
        content: [{ type: 'content', content: { type: 'image', mimeType: 'image/png', data: '' } }],
      }),
    )
    driver.line(
      update({
        sessionUpdate: 'tool_call_content_chunk',
        toolCallId: 'call-1',
        content: {
          type: 'content',
          content: { type: 'image', mimeType: 'image/png', data: 'iVBORw0=' },
        },
      }),
    )
    const item = tool(driver)
    expect(item && 'body' in item ? item.body : null).toEqual([
      { kind: 'text', markdown: '' },
      { kind: 'image', mime: 'image/png', data: 'iVBORw0=' },
    ])
  })
})
