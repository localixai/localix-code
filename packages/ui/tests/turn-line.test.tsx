/** The turn's line stays one row while the turn is under way, whatever its state flips to. */
import { describe, expect, test } from 'bun:test'
import type { TurnView } from '@localix-code/contracts'
import { renderToStaticMarkup } from 'react-dom/server'

import { TurnLine } from '../src/session/turn-line.tsx'

const turn = (state: TurnView['state']): TurnView => ({
  state,
  since: Date.now(),
  stopReason: null,
})

const line = (state: TurnView['state'], asking = false) =>
  renderToStaticMarkup(<TurnLine turn={turn(state)} asking={asking} />)

describe('turn line', () => {
  test('a moment of requires_action between calls keeps the line', () => {
    expect(line('running')).toContain('Working')
    expect(line('waiting')).toContain('Working')
    expect(line('waiting', true)).toContain('Waiting for you')
  })

  test('an ended turn has no working line', () => {
    expect(line('idle')).not.toContain('lx-turn-line')
  })
})
