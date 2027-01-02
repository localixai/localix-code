/**
 * Short steps (`click e12`): words split as a shell splits them, a tab first only when what the
 * verb needs still follows it, each verb one `window` action.
 */
import { describe, expect, test } from 'bun:test'

import { words } from '../src/short-words.ts'
import { commandsGuide, stepOf } from '../src/short.ts'

describe('words', () => {
  test('quotes keep spaces, a backslash keeps the next character, nothing is substituted', () => {
    expect(words(`fill e4 "it's me" 'a "b"' c\\ d $HOME ""`)).toEqual([
      'fill',
      'e4',
      "it's me",
      'a "b"',
      'c d',
      '$HOME',
      '',
    ])
    expect(() => words('click "Create')).toThrow('a quote is not closed in `click "Create`')
  })
})

describe('stepOf', () => {
  test('each verb is one action', () => {
    expect(stepOf('open localhost:3000')).toEqual({ action: 'open', url: 'localhost:3000' })
    expect(stepOf('goto w2 example.com')).toEqual({
      action: 'interact',
      tab: 'w2',
      url: 'example.com',
    })
    expect(stepOf('click e6')).toEqual({ action: 'interact', click: 'e6' })
    expect(stepOf('click w1 e6 "Create account"')).toEqual({
      action: 'interact',
      tab: 'w1',
      click: ['e6', 'Create account'],
    })
    expect(stepOf('fill w1 e4 ada@example.com e5 secret')).toEqual({
      action: 'interact',
      tab: 'w1',
      fill: { e4: 'ada@example.com', e5: 'secret' },
    })
    expect(stepOf('select w1 e7 Extra Large')).toEqual({
      action: 'interact',
      tab: 'w1',
      select: { e7: 'Extra Large' },
    })
    expect(stepOf('press w1 Tab Enter --delay 20')).toEqual({
      action: 'interact',
      tab: 'w1',
      keys: ['Tab', 'Enter'],
      key_delay_ms: 20,
    })
    expect(stepOf('wait Welcome back --ms 3000')).toEqual({
      action: 'interact',
      wait_for: 'Welcome back',
      yield_ms: 3000,
    })
    expect(stepOf('read --text --from 8000')).toEqual({
      action: 'interact',
      read: true,
      offset: 8000,
    })
    expect(stepOf('shot w2 --of main')).toEqual({
      action: 'screenshot',
      tab: 'w2',
      selector: 'main',
    })
  })

  test('a first word that looks like a tab is a tab only when what the verb needs follows', () => {
    expect(stepOf('wait w3 ready')).toEqual({ action: 'interact', tab: 'w3', wait_for: 'ready' })
    expect(stepOf('wait w3')).toEqual({ action: 'interact', wait_for: 'w3' })
    expect(stepOf('click e3')).toEqual({ action: 'interact', click: 'e3' })
    expect(stepOf('fill -- w1 text')).toEqual({ action: 'interact', fill: { w1: 'text' } })
  })

  test('what is wrong says how the step is written', () => {
    expect(() => stepOf('fill e4')).toThrow('fill: e4 has no text: fill [TAB] REF TEXT [REF TEXT]…')
    expect(() => stepOf('press Enter --wait')).toThrow('press: no option `--wait`')
    expect(() => stepOf('press submit Enter')).toThrow(
      'press: `submit` is no key and none of the tabs',
    )
    expect(stepOf('press down enter')).toEqual({ action: 'interact', keys: ['down', 'enter'] })
    expect(() => stepOf('wait ready --ms soon')).toThrow('`--ms` takes a number, not `soon`')
    expect(() => stepOf('show w2')).toThrow('no command `show`')
    expect(() => stepOf('close w2')).toThrow('no command `close`')
    expect(() => stepOf('clik e3')).toThrow('no command `clik`, did you mean `click`?')
    expect(() => stepOf('eval 1+1')).toThrow('no command `eval`')
    expect(() => stepOf('list')).toThrow('no command `list`')
    expect(() => stepOf('')).toThrow('a step is empty')
  })
})

describe('a step under a prefix', () => {
  test('takes a tab keyed with it first, and a bare key too, to be refused by name', () => {
    expect(stepOf('wait c:w3 ready', 'c:')).toEqual({
      action: 'interact',
      tab: 'c:w3',
      wait_for: 'ready',
    })
    expect(stepOf('click c:w1 e6', 'c:')).toEqual({
      action: 'interact',
      tab: 'c:w1',
      click: 'e6',
    })
    expect(stepOf('click w1 e6', 'c:')).toEqual({
      action: 'interact',
      tab: 'w1',
      click: 'e6',
    })
    expect(stepOf('wait c:w3', 'c:')).toEqual({ action: 'interact', wait_for: 'c:w3' })
  })

  test('with none, a prefixed word is no tab', () => {
    expect(stepOf('click c:w1 e6')).toEqual({ action: 'interact', click: ['c:w1', 'e6'] })
  })
})

describe('commandsGuide', () => {
  test('lists every verb from the one table', () => {
    const guide = commandsGuide()
    for (const verb of [
      'open',
      'goto',
      'click',
      'fill',
      'select',
      'press',
      'wait',
      'read',
      'shot',
    ]) {
      expect(guide).toContain(`- \`${verb} `)
    }
    expect(guide).not.toContain('eval')
  })
})
