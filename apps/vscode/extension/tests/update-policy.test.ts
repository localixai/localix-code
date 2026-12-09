/**
 * Keeping localixd and the extension current: a check at most every six hours (a clock set back
 * checks again), the protocol decision for an older, equal or newer daemon, ours or not, whether
 * the extension was updated (a first install is not), and whether the latest release can help a
 * daemon that is too old (only a newer one can).
 */
import { describe, expect, test } from 'bun:test'

import {
  CHECK_EVERY_MS,
  checkDue,
  installTarget,
  protocolMove,
  releaseHelps,
  wasUpdated,
} from '../src/daemon/install/update-policy.ts'

describe('update policy', () => {
  test('a check is due at most every six hours', () => {
    const at = 1_000_000_000
    expect(checkDue(null, at)).toBe(true)
    expect(checkDue(at, at + CHECK_EVERY_MS - 1)).toBe(false)
    expect(checkDue(at, at + CHECK_EVERY_MS)).toBe(true)
    expect(checkDue(at, at - 1)).toBe(true)
  })

  test('the protocol decision table', () => {
    const table = [
      [3, 'ours', 'update'],
      [3, 'npm', 'npm'],
      [3, 'other', 'foreign'],
      [null, 'ours', 'update'],
      [null, 'other', 'foreign'],
      [4, 'ours', 'none'],
      [4, 'npm', 'none'],
      [4, 'other', 'none'],
      [5, 'ours', 'client'],
      [5, 'npm', 'client'],
      [5, 'other', 'client'],
    ] as const
    for (const [daemon, kind, move] of table) expect(protocolMove(daemon, 4, 4, kind)).toBe(move)
  })

  // A daemon from the oldest this extension works with to its own number is spoken to.
  test('a daemon inside the protocol window needs nothing', () => {
    for (const daemon of [5, 6, 7]) expect(protocolMove(daemon, 7, 5, 'ours')).toBe('none')
    expect(protocolMove(4, 7, 5, 'ours')).toBe('update')
    expect(protocolMove(8, 7, 5, 'ours')).toBe('client')
  })

  // A client installs at least the daemon of its SDK's version: the latest release when it is
  // that or newer, else that version itself, also when the latest cannot be read.
  test('the daemon installed is the latest release, never older than the one needed', () => {
    expect(installTarget('0.8.0', '0.7.0')).toBe('0.8.0')
    expect(installTarget('0.7.0', '0.7.0')).toBe('0.7.0')
    expect(installTarget('0.6.1', '0.7.0')).toBe('0.7.0')
    expect(installTarget(null, '0.7.0')).toBe('0.7.0')
  })

  test('the extension was updated only from an older version', () => {
    expect(wasUpdated(null, '0.1.0')).toBe(false)
    expect(wasUpdated('0.1.0', '0.1.0')).toBe(false)
    expect(wasUpdated('0.1.0', '0.1.1')).toBe(true)
    expect(wasUpdated('0.2.0', '0.1.9')).toBe(false)
  })

  test('only a newer release helps a daemon that is too old; an unknown latest is tried', () => {
    expect(releaseHelps('0.2.0', '0.1.9')).toBe(true)
    expect(releaseHelps('0.1.9', '0.1.9')).toBe(false)
    expect(releaseHelps('0.1.8', '0.1.9')).toBe(false)
    expect(releaseHelps(null, '0.1.9')).toBe(true)
  })
})
