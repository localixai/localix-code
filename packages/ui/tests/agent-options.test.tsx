/**
 * The composer's row (TERM-150, owner 2026-12-17, variant 2): "+", the model, one control for how
 * the agent works, the usage ring and Send, and nothing else. The control is its glyph and caret
 * at rest; a mode that lets the agent act unasked is named in the row, in its warning glyph. It
 * opens one menu: Mode ›, the agent's own settings as it reports them, and Remote Access › where
 * the window runs its computer (signed out: Sign In to Turn On…). Each pick sends the intent the
 * old buttons sent (⌘. still opens the model's picker: `composer-keys.test.ts`).
 */
import { afterAll, beforeAll, expect, test } from 'bun:test'
import { MotionGlobalConfig } from 'motion/react'
import { act } from 'react'

import { openPage } from './support/page.ts'
import {
  SESSION,
  choice,
  control,
  draw as drawIn,
  foot,
  optionsOf,
  pressRow,
  row,
  rows,
} from './support/composer-row.tsx'

const page = openPage()
beforeAll(() => {
  Object.assign(globalThis, {
    SVGElement: page.SVGElement,
    requestAnimationFrame: page.requestAnimationFrame.bind(page),
    cancelAnimationFrame: page.cancelAnimationFrame.bind(page),
  })
  MotionGlobalConfig.skipAnimations = true
})
afterAll(() => page.happyDOM.close())

const draw = (...args: Parameters<typeof drawIn> extends [unknown, ...infer R] ? R : never) =>
  drawIn(page.document as unknown as Document, ...args)

test('the row holds +, the model, one control for how the agent works, the ring and Send', () => {
  const { element, done } = draw(row(optionsOf('auto')))
  const names = foot(element).map((one) => one.getAttribute('aria-label') ?? '')
  expect(names[0]).toBe('Add to the message')
  expect(names[1]?.startsWith('Model: ')).toBe(true)
  expect(names[2]?.startsWith('Set how the agent works')).toBe(true)
  expect(names.slice(3)).toEqual(['Usage', 'Send'])
  expect(names.some((name) => /^(Mode:|Model settings|Remote Access)/.test(name))).toBe(false)
  done()
})

test('at rest the control is its glyph and caret, its name the mode and what it opens', () => {
  const { element, done } = draw(row(optionsOf('auto')))
  const button = control(element)
  expect(button.textContent?.trim()).toBe('')
  expect(button.getAttribute('aria-label')).toBe('Set how the agent works (Mode: Auto)')
  expect(button.getAttribute('title')).toBe('Set how the agent works (Mode: Auto)')
  expect(button.getAttribute('aria-haspopup')).toBe('dialog')
  expect(button.querySelector('.lx-mode-danger')).toBeNull()
  done()
})

test('a mode that acts unasked is named in the row, in the warning glyph', () => {
  const { element, done } = draw(row(optionsOf('bypassPermissions')))
  const button = control(element)
  expect(button.textContent?.trim()).toBe('Full access')
  expect(button.querySelector('.lx-mode-danger')).not.toBeNull()
  done()
})

test('its menu: Mode, the agent’s own settings, Remote Access, in that order', async () => {
  const { element, done } = draw(row(optionsOf('auto')))
  await act(async () => control(element).click())
  expect(rows()).toEqual([
    'Mode Auto',
    'Effort High',
    'Fast mode',
    'Ultracode',
    'Agent Default',
    'Remote Access Off',
  ])
  done()
})

test('an agent with few options lists only what it reports; no Remote Access from afar', async () => {
  const { element, done } = draw(row(optionsOf('auto', true)), null)
  await act(async () => control(element).click())
  expect(rows()).toEqual(['Mode Auto'])
  done()
})

test('Mode opens the five modes with their lines, and a pick sends the option', async () => {
  const { element, posted, done } = draw(row(optionsOf('auto')))
  await act(async () => control(element).click())
  await pressRow('Mode')
  expect(choice('Full access').textContent).toContain('Never asks: edits and runs anything')
  expect(page.document.querySelectorAll('[role="option"]')).toHaveLength(5)
  await act(async () => choice('Plan').click())
  expect(posted).toEqual([{ type: 'option', session: SESSION, option: 'mode', value: 'plan' }])
  done()
})

test('a switch of the agent’s turns at once', async () => {
  const { element, posted, done } = draw(row(optionsOf('auto')))
  await act(async () => control(element).click())
  await pressRow('Fast mode')
  expect(posted).toEqual([{ type: 'option', session: SESSION, option: 'fast', value: true }])
  done()
})

test('“+” only adds: Add Context… (@) and Use a Command (/), attaching where the host does', async () => {
  const { element, posted, done } = draw(row(optionsOf('auto')))
  await act(async () => foot(element)[0]?.click())
  const items = Array.from(page.document.querySelectorAll('[role="menuitem"]'), (one) =>
    one.textContent?.trim(),
  )
  expect(items).toEqual(['Add Context…@', 'Use a Command/'])
  expect(posted).toEqual([])
  done()
})

test('the keyboard reaches every row: the first takes the focus as the menu opens', async () => {
  const { element, done } = draw(row(optionsOf('auto')))
  await act(async () => control(element).click())
  const reached = Array.from(page.document.querySelectorAll('.lx-settings-panel .lx-setting'))
  expect(reached.every((one) => one.getAttribute('tabindex') !== '-1')).toBe(true)
  expect(page.document.activeElement?.textContent).toBe('ModeAuto')
  done()
})

test('under a coarse pointer the menu opens as a bottom sheet rather than a popover', async () => {
  const previous = globalThis.matchMedia
  const previousEvent = globalThis.Event
  const previousCustomEvent = globalThis.CustomEvent
  globalThis.Event = page.Event as unknown as typeof Event
  globalThis.CustomEvent = page.CustomEvent as unknown as typeof CustomEvent
  globalThis.matchMedia = ((query: string) => ({
    matches: query === '(pointer: coarse)',
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  })) as unknown as typeof matchMedia
  try {
    const { element, done } = draw(row(optionsOf('auto')))
    await act(async () => control(element).click())
    expect(control(element).getAttribute('aria-expanded')).toBe('true')
    // A coarse pointer routes through Drawer (TouchSheet), never the floating desktop Popover.
    expect(page.document.querySelector('.lx-popover.lx-settings-pop')).toBeNull()
    done()
  } finally {
    globalThis.matchMedia = previous
    globalThis.Event = previousEvent
    globalThis.CustomEvent = previousCustomEvent
  }
})
