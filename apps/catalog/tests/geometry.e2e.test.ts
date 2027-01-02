/**
 * Every frame the catalogue shows keeps its geometry (TERM-123), in every room it is drawn in:
 * nothing past the room's edge, no text cut (across without an ellipsis, or at its letters' foot),
 * no two controls over each other, every control's content in its middle, no glyph touching its
 * words, no word broken over lines, the rows of a list with their like parts in one place, no
 * element two classes lay out their own way, no part a scroller squeezed, no field shorter
 * than its line, and no list drawn as rows left with the browser's indent (its reset lost). The frames are the catalogue's own list, so a frame
 * added to it is held to all of this with no change here; what each check catches and lets pass
 * is proven on purpose-made parts in `geometry-checks.e2e.test.ts`.
 */
import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'

import { frames, rooms, unfoldedRooms } from './support/entries.ts'
import type { Frame, Room } from './support/entries.ts'
import { clippedText, overlappingControls, sticking } from './support/geometry.ts'
import { brokenWords, rowsDisagree, squeezed, twoOwners } from './support/geometry-rows.ts'
import {
  browserIndent,
  crowded,
  cutLetters,
  offCentre,
  shortFields,
} from './support/geometry-shape.ts'

/** Each check by the word its faults are said with. */
const CHECKS = {
  'past the edge': sticking,
  cut: clippedText,
  over: overlappingControls,
  'letters cut': cutLetters,
  'off centre': offCentre,
  crowded,
  'broken word': brokenWords,
  'rows disagree': rowsDisagree,
  'two owners': twoOwners,
  squeezed,
  'short field': shortFields,
  'browser indent': browserIndent,
} as const

/** A frame is drawn once its first part (or its dialog, drawn over the page) is there, its fonts
 *  have loaded (a fallback font's lines would be measured instead) and every motion that ends has
 *  ended (a part rising in is measured where it rests); one that never ends (a spinner) is not
 *  waited for. */
async function open(page: Page, room: Room): Promise<boolean> {
  await page.setViewportSize(room.viewport)
  await page.goto(room.url)
  // A story, a window, an editor or a toast over a story is drawn once it has pressed, pointed at
  // and typed what it names (`frame.tsx`).
  const drawn = /[?&](story|window|editor|toast)=/.test(room.url)
    ? 'html[data-pressed]'
    : '#root > *, [role="dialog"], [role="alertdialog"]'
  const there = await page
    .locator(drawn)
    .first()
    .waitFor({ state: 'attached', timeout: 15_000 })
    .then(() => true)
    .catch(() => false)
  if (!there) return false
  await page.evaluate(async () => {
    await document.fonts.ready
    const ending = document
      .getAnimations()
      .filter((motion) => motion.effect?.getComputedTiming().endTime !== Infinity)
    await Promise.all(ending.map(async (motion) => motion.finished.catch(() => motion)))
  })
  return true
}

/** What each check finds in one room of every frame. */
async function faults(page: Page, roomOf: (frame: Frame) => Room | undefined): Promise<string[]> {
  const found: string[] = []
  for (const frame of await frames(page)) {
    const room = roomOf(frame)
    if (room === undefined) continue
    if (!(await open(page, room))) {
      const unpressed = await page.evaluate(() => document.documentElement.dataset['unpressed'])
      found.push(`${room.name}: never drawn${unpressed ? `, no control "${unpressed}"` : ''}`)
      continue
    }
    for (const [said, check] of Object.entries(CHECKS))
      for (const each of await page.evaluate(check, room.scope))
        found.push(`${room.name}: ${said} ${each}`)
  }
  return found
}

/** The rooms, split so the two workers share them: each test one slot of every frame's rooms. */
const SLOTS = [0, 1, 2, 3] as const

for (const slot of SLOTS) {
  test(`every frame keeps its geometry, room ${slot + 1}`, async ({ page }) => {
    test.setTimeout(600_000)
    expect(await faults(page, (frame) => rooms(frame)[slot])).toEqual([])
  })
}

test.describe('on a phone unfolded, under a finger', () => {
  test.use({ hasTouch: true, isMobile: true })
  for (const [slot, room] of ['whole', 'over its keyboard'].entries())
    test(`every frame keeps its geometry, ${room}`, async ({ page }) => {
      test.setTimeout(600_000)
      expect(await faults(page, (frame) => unfoldedRooms(frame)[slot])).toEqual([])
    })
})
