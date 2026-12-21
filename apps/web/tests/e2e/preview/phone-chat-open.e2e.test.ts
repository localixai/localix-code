/**
 * A long chat opened cold on a phone opens at its end and stands still (TERM-160): its newest row
 * sits at the foot over the composer from the first frame it shows, older history read in above
 * never moves it, and nothing read in rises in or fades. Its history comes whole in the answer
 * that opens it (TERM-161): a chat open while the link drops keeps every row it shows, takes only
 * what came since, and shows nothing twice.
 */
import type { Page } from '@playwright/test'
import { expect, test } from '@playwright/test'

test.use({
  // Tall enough that the newest turns alone do not fill it, as a long turn folded to a line does not.
  viewport: { width: 390, height: 1400 },
  hasTouch: true,
  deviceScaleFactor: 3,
})

/** Turns enough that the chat opens on its newest few and reads the rest in above. */
const TURNS = 14

interface Frame {
  readonly id: string
  readonly bottom: number
  readonly foot: number
  readonly fresh: number
  readonly users: number
  readonly rows: number
}

/** Each frame from the page's start: the newest row, where it stands, and what rises in. */
function sample() {
  const frames: Frame[] = []
  Object.assign(window, { lxFrames: frames })
  // Read after the frame is painted: a task queued from the frame's callback runs after paint.
  const channel = new MessageChannel()
  const read = () => {
    const rows = document.querySelectorAll<HTMLElement>('.lx-log [data-row-id]')
    const last = rows.item(rows.length - 1)
    const scroller = document.querySelector('.lx-scroller')
    if (last && scroller) {
      frames.push({
        id: last.dataset['rowId'] ?? '',
        bottom: last.getBoundingClientRect().bottom,
        foot: scroller.getBoundingClientRect().bottom,
        fresh: document.querySelectorAll('.lx-row[data-fresh]').length,
        users: document.querySelectorAll('.lx-log .lx-user').length,
        rows: rows.length,
      })
    }
  }
  channel.port1.addEventListener('message', read)
  channel.port1.start()
  const tick = () => {
    channel.port2.postMessage(null)
    requestAnimationFrame(tick)
  }
  requestAnimationFrame(tick)
}

/** A new chat with `turns` turns, each the person's message and the agent's reply. */
async function chatOf(page: Page, turns: number, from = 1): Promise<void> {
  const message = page.getByRole('textbox', { name: 'Message', exact: true })
  await expect(message).toBeVisible({ timeout: 20000 })
  for (let turn = from; turn < from + turns; turn += 1) {
    await message.fill(`say reply ${turn}`)
    await page.getByRole('button', { name: /^Send/ }).click()
    await expect(page.getByText(`reply ${turn}`, { exact: true })).toBeVisible({ timeout: 20000 })
  }
}

/** The frames sampled since the page started. */
const framesOf = (page: Page) =>
  page.evaluate(() => (window as unknown as { lxFrames: Frame[] }).lxFrames)

test('a long chat opens at its end and nothing moves while its history comes', async ({ page }) => {
  test.setTimeout(120_000)
  await page.goto('/')
  const fresh = page.url()
  await chatOf(page, TURNS)
  await expect(page).not.toHaveURL(fresh)
  // The last turn has ended (its foot shows): what the page then draws comes from the history
  // alone, with no turn still ending live under it.
  await expect(page.locator('.lx-turn-footer')).toBeVisible({ timeout: 20000 })
  // Cold: the page starts again and asks the daemon for the chat.
  await page.addInitScript(sample)
  await page.reload()
  await expect(page.getByText(`reply ${TURNS}`, { exact: true })).toBeVisible({ timeout: 20000 })
  await expect
    .poll(() => page.evaluate(() => document.querySelectorAll('.lx-log .lx-user').length), {
      timeout: 20000,
    })
    .toBe(TURNS)
  await page.waitForTimeout(500)
  const frames = await framesOf(page)
  const last = frames.at(-1)
  expect(last).toBeDefined()
  // From its first frame the chat shows its newest row, and that row never moves.
  expect(frames[0]?.id).toBe(last?.id)
  const bottoms = frames.map((frame) => frame.bottom)
  expect(Math.max(...bottoms) - Math.min(...bottoms)).toBeLessThanOrEqual(1)
  // It stands at the foot, over the composer, not at the top with the screen empty below.
  expect((last?.foot ?? 0) - (last?.bottom ?? 0)).toBeLessThan(160)
  // Older history came in above, and none of it rose in.
  expect(frames[0]?.users ?? TURNS).toBeLessThan(TURNS)
  expect(frames.every((frame) => frame.fresh === 0)).toBe(true)
})

/** Turns enough for more than sixty rows: the chat fills a phone's screen many times. */
const LONG = 32

test('a long chat open while the link drops keeps its rows, takes what came since, and shows nothing twice', async ({
  page,
}) => {
  test.setTimeout(240_000)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.addInitScript(sample)
  await page.goto('/')
  await chatOf(page, LONG)
  // The chat holds more rows than the screen draws: its window draws the newest sixty.
  const rows = await page.locator('.lx-log [data-row-id]').count()
  expect(rows).toBe(60)
  const origin = new URL(page.url()).origin
  const before = (await framesOf(page)).length
  const dropped = await page.request.post('/rig/scene', {
    headers: { origin },
    data: { dropAll: 1012 },
  })
  expect(dropped.ok()).toBe(true)
  // Back on the link, the next turn is answered and shown once, at the end.
  await chatOf(page, 1, LONG + 1)
  await page.waitForTimeout(500)
  const replies = page.getByText(/^reply \d+$/)
  const said = await replies.allTextContents()
  expect(said).toEqual(Array.from(new Set(said)))
  expect(said.at(-1)).toBe(`reply ${LONG + 1}`)
  // While it came back, the chat never emptied to its placeholder or lost its rows.
  const away = (await framesOf(page)).slice(before)
  expect(away.length).toBeGreaterThan(0)
  expect(away.every((frame) => frame.rows >= rows)).toBe(true)
  await expect(page.locator('.lx-session-opening')).toHaveCount(0)
})
