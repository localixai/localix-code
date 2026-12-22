/**
 * The agent's hold on the browser follows the person's words and the chat's turns: a message goes
 * on, Stop ends it before the turn is cancelled, and the last turn's end lets go once.
 */
import { expect, test } from 'bun:test'

import type { Intent } from '@localix-code/contracts'

import { turnsHeard, withTurns } from '../src/panel/turn-hands.ts'

function hands() {
  const said: string[] = []
  return {
    said,
    rest: () => void said.push('rest'),
    stop: () => void said.push('stop'),
    resume: () => void said.push('resume'),
  }
}

test('a message goes on, Stop ends the work first, and nothing else speaks of it', () => {
  const held = hands()
  const act = withTurns(held, (intent) => void held.said.push(intent.type))
  for (const type of ['prompt', 'cancel', 'queue.now', 'ready']) act({ type } as unknown as Intent)
  expect(held.said).toEqual(['resume', 'prompt', 'stop', 'cancel', 'resume', 'queue.now', 'ready'])
})

test('the browser is let go once as the last turn ends', () => {
  const held = hands()
  const heard = turnsHeard(held)
  heard([{ turn: 'idle' }])
  heard([{ turn: 'running' }, { turn: 'running' }])
  heard([{ turn: 'waiting' }, { turn: 'idle' }])
  expect(held.said).toEqual([])
  heard([{ turn: 'idle' }, { turn: 'idle' }])
  heard([{ turn: 'idle' }])
  expect(held.said).toEqual(['rest'])
})
