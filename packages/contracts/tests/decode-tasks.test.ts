/**
 * The pages' acts on the tasks as the bridge takes them (TERM-118 E6.1): each intent with its
 * links, and an operation id the daemon would refuse refused here first.
 */
import { describe, expect, test } from 'bun:test'

import { decodeIntent } from '../src/index.ts'

describe('a task intent', () => {
  test('is taken with its links', () => {
    const intent = {
      type: 'task.link',
      operation: 'op_1-a',
      task: 'w1',
      add: [
        { kind: 'file', path: 'src/a.ts' },
        { kind: 'gitBranch', repo: null, branch: 'main' },
      ],
      remove: [{ kind: 'terminal', terminal: 't1' }],
    } as const
    expect(decodeIntent(intent) as unknown).toEqual(intent)
    expect(decodeIntent({ type: 'tasks.follow', root: '/a', shelf: 'archived' })).toEqual({
      type: 'tasks.follow',
      root: '/a',
      shelf: 'archived',
    })
  })

  test('to make a task takes its chat as null when none is named', () => {
    expect(decodeIntent({ type: 'task.create', operation: 'op1', root: '/a', title: 'T' })).toEqual(
      {
        type: 'task.create',
        operation: 'op1',
        root: '/a',
        title: 'T',
        chat: null,
        column: null,
      },
    )
  })

  test('takes the person’s acts on the board, and refuses what localixd would', () => {
    const move = { type: 'task.move', operation: 'o', task: 'w', column: 'review', before: null }
    expect(decodeIntent(move) as unknown).toEqual(move)
    expect(decodeIntent({ ...move, column: 'later' })).toBeNull()
    const back = { type: 'task.sendBack', operation: 'o', task: 'w', text: 'The test fails' }
    expect(decodeIntent(back) as unknown).toEqual(back)
    expect(decodeIntent({ ...back, text: '  ' })).toBeNull()
    expect(
      decodeIntent({ type: 'task.comment', operation: 'o', task: 'w', text: 'x'.repeat(2001) }),
    ).toBeNull()
    expect(decodeIntent({ type: 'task.note', operation: 'o', task: 'w', note: '' })).not.toBeNull()
    const limit = { type: 'task.limit', operation: 'o', root: '/a', doing: 3 }
    expect(decodeIntent(limit) as unknown).toEqual(limit)
    for (const doing of [0, 10, 1.5]) expect(decodeIntent({ ...limit, doing })).toBeNull()
  })

  test('is refused with an operation id the daemon would refuse, or an unknown shelf or link', () => {
    expect(decodeIntent({ type: 'task.delete', operation: '', task: 'w1' })).toBeNull()
    expect(decodeIntent({ type: 'task.delete', operation: 'a b', task: 'w1' })).toBeNull()
    expect(decodeIntent({ type: 'task.delete', operation: 'x'.repeat(65), task: 'w1' })).toBeNull()
    expect(decodeIntent({ type: 'tasks.follow', root: '/a', shelf: 'trash' })).toBeNull()
    const ticket = { kind: 'ticket', url: 'u' }
    expect(
      decodeIntent({ type: 'task.link', operation: 'o', task: 'w', add: [ticket], remove: [] }),
    ).toBeNull()
  })
})
