/**
 * A chat too low for all it holds: a phone on its side, an unfolded one over its keyboard, an
 * editor's low panel. An agent's question is read first and a swipe brings each of its answers;
 * the prompts waiting over the field, and what a new chat starts with, are scrolled to as well;
 * and the folder's chips keep their height over all of it. What a box only cuts, a person cannot
 * reach, so everything here is moved by a finger or a wheel, never by code.
 */
import { expect, test } from '@playwright/test'
import type { Locator, Page } from '@playwright/test'

import { carry, handsOn, lift, settled } from './support/fingers.ts'

const LOW = {
  'a phone on its side': { width: 844, height: 390 },
  'a phone unfolded, over its keyboard': { width: 750, height: 532 },
  'a phone over its keyboard': { width: 390, height: 430 },
} as const

/** Phones low under what the system keeps at their top, the title line floating under that. */
const UNDER_THE_LINE = [
  { width: 390, height: 430, top: 47 },
  { width: 375, height: 407, top: 20 },
  { width: 360, height: 400, top: 24 },
] as const

const WHOLE = { ratio: 1 }

async function open(page: Page, story: string): Promise<void> {
  await page.goto(`/?window=chat&story=${story}&appearance=dark`)
  await page.locator('html[data-pressed]').waitFor({ state: 'attached' })
  await settled(page)
}

/** A finger's swipes over `part`, up it (or down), until it has nowhere left to go. */
async function swiped(page: Page, part: Locator, way: 'up' | 'down' = 'up'): Promise<void> {
  const hands = await handsOn(page)
  for (let swipe = 0; swipe < 8; swipe += 1) {
    const box = await part.boundingBox()
    if (box === null) return
    const [x, top] = [box.x + box.width / 2, box.y + 6]
    const foot = Math.min(box.y + box.height, page.viewportSize()?.height ?? 0) - 6
    const [from, to] = way === 'up' ? [foot, top] : [top, foot]
    await carry(hands, [[x, from]], [[x, to]])
    await lift(hands)
    await settled(page)
  }
}

test.describe('under a finger', () => {
  test.use({ hasTouch: true, isMobile: true })

  for (const [room, viewport] of Object.entries(LOW))
    test(`a question is read, then answered, on ${room}`, async ({ page }) => {
      await page.setViewportSize(viewport)
      for (const story of ['run-ask', 'long-run-ask', 'questions', 'form', 'subagent-ask']) {
        await open(page, story)
        const ask = page.locator('.lx-ask')
        await expect(ask.locator('.lx-ask-title'), story).toBeInViewport(WHOLE)
        const answers = ask.locator('.lx-choice, .lx-ask-footer .lx-button')
        await swiped(page, page.locator('.lx-composer'))
        await expect(answers.last(), story).toBeInViewport(WHOLE)
        await expect(page.locator('.lx-git-chip').first(), story).toBeInViewport(WHOLE)
      }
    })

  test('a question and the chips over it stand clear of the title line', async ({ page }) => {
    const hand = await handsOn(page)
    for (const { top, ...viewport } of UNDER_THE_LINE) {
      const at = `${viewport.width} × ${viewport.height}, ${top} at the top`
      await page.setViewportSize(viewport)
      await hand.send('Emulation.setSafeAreaInsetsOverride', { insets: { top } })
      await open(page, 'run-ask')
      const line = await page.locator('.lx-title-line').boundingBox()
      const chips = await page.locator('.lx-git-chips').boundingBox()
      const chip = await page.locator('.lx-git-chip').first().boundingBox()
      if (line === null || chips === null || chip === null) throw new Error(`not drawn, ${at}`)
      expect(line.height, at).toBeGreaterThan(top)
      expect(chip.y, at).toBeGreaterThanOrEqual(line.y + line.height)
      await swiped(page, page.locator('.lx-composer'))
      const answers = page.locator('.lx-choice, .lx-ask-footer .lx-button')
      await expect(answers.last(), at).toBeInViewport(WHOLE)
    }
  })

  test('the command a question is about is read before its answers', async ({ page }) => {
    for (const viewport of Object.values(LOW)) {
      await page.setViewportSize(viewport)
      await open(page, 'run-ask')
      const lines = await page.locator('.lx-ask-subject').evaluate((subject) => {
        const frame = subject.closest('.lx-composer')?.getBoundingClientRect()
        const [box, body] = [subject, subject.parentElement ?? subject].map((each) =>
          each.getBoundingClientRect(),
        )
        if (!frame || !box || !body) return 0
        const seen = Math.min(box.bottom, body.bottom, frame.bottom) - Math.max(box.top, body.top)
        return seen / Number.parseFloat(getComputedStyle(subject).lineHeight)
      })
      expect(lines, `${viewport.width} × ${viewport.height}`).toBeGreaterThan(2)
    }
  })

  test('the prompts waiting over the field are scrolled to', async ({ page }) => {
    await page.setViewportSize(LOW['a phone on its side'])
    await open(page, 'queue-held')
    const head = page.locator('.lx-composer-head')
    await swiped(page, head)
    await expect(head.locator('.lx-queue-row').last()).toBeInViewport(WHOLE)
  })

  test('a new chat starts from its first row and is scrolled to its last', async ({ page }) => {
    await page.setViewportSize(LOW['a phone on its side'])
    await open(page, 'list')
    const rows = page.locator('.lx-start-row')
    const body = page.locator('.lx-draft-body')
    await swiped(page, body, 'down')
    await expect(rows.first()).toBeInViewport(WHOLE)
    await swiped(page, body)
    await expect(rows.last()).toBeInViewport(WHOLE)
  })
})

test('a question in a low panel is answered by a wheel', async ({ page }) => {
  await page.setViewportSize({ width: 700, height: 300 })
  await open(page, 'run-ask')
  await expect(page.locator('.lx-ask-title')).toBeInViewport(WHOLE)
  await page.locator('.lx-ask-title').hover()
  await page.mouse.wheel(0, 2000)
  await expect(page.locator('.lx-choice').last()).toBeInViewport(WHOLE)
})

/** How far the middle of `part` is from the middle of what `room` leaves inside its padding. */
const offMiddle = (page: Page, room: string, part: string) =>
  page.locator(room).evaluate((box, inner) => {
    const held = box.querySelector(inner)?.getBoundingClientRect()
    if (held === undefined) return Infinity
    const [whole, style] = [box.getBoundingClientRect(), getComputedStyle(box)]
    const top = whole.top + Number.parseFloat(style.paddingTop)
    const bottom = whole.bottom - Number.parseFloat(style.paddingBottom)
    return Math.abs(held.top + held.bottom - top - bottom) / 2
  }, part)

test('why a new chat has nothing yet stands in its middle', async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 768 })
  await page.goto('/?window=project-remote-off&appearance=dark')
  await page.locator('html[data-pressed]').waitFor({ state: 'attached' })
  expect(await offMiddle(page, '.lx-draft-body', '.lx-wait-why')).toBeLessThan(4)
})

test('an opened session with nothing said has its start in its middle', async ({ page }) => {
  for (const viewport of [
    { width: 390, height: 844 },
    { width: 750, height: 832 },
    { width: 1280, height: 800 },
  ]) {
    await page.setViewportSize(viewport)
    await open(page, 'chat-new')
    const off = await offMiddle(page, '.lx-log', '.lx-empty-draft')
    expect(off, `${viewport.width} × ${viewport.height}`).toBeLessThan(12)
  }
})
