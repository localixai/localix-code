/**
 * A long recording on the machine opened in the page, in each engine (TERM-174): it plays before it
 * is here, goes on from a place never read, and back in what was just played without asking the machine
 * again; its player's own menu offers no download, whose address would lead nowhere. What came is
 * counted on the page's one connection, the real daemon behind the test relay. The recording is a
 * plain wave written into the machine's project, so the test needs no encoder.
 */
import type { Page } from '@playwright/test'
import { expect, test } from '@playwright/test'
import { rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const RATE = 48_000
const SECONDS = 300
const HEAD = 44

/** Five minutes of a low tone, two channels of 16 bits: 57.6 MB. */
function wave(): Buffer {
  const bytes = RATE * SECONDS * 4
  const file = Buffer.alloc(HEAD + bytes)
  file.write('RIFF', 0)
  file.writeUInt32LE(HEAD - 8 + bytes, 4)
  file.write('WAVEfmt ', 8)
  file.writeUInt32LE(16, 16)
  file.writeUInt16LE(1, 20)
  file.writeUInt16LE(2, 22)
  file.writeUInt32LE(RATE, 24)
  file.writeUInt32LE(RATE * 4, 28)
  file.writeUInt16LE(4, 32)
  file.writeUInt16LE(16, 34)
  file.write('data', 36)
  file.writeUInt32LE(bytes, 40)
  for (let at = 0; at < RATE * SECONDS; at += 1) {
    const level = Math.round(900 * Math.sin((at * 2 * Math.PI * 220) / RATE))
    file.writeInt16LE(level, HEAD + at * 4)
    file.writeInt16LE(level, HEAD + at * 4 + 2)
  }
  return file
}

let made = ''
test.afterEach(() => rmSync(made, { force: true }))

/** The recording open in the page, and how much came on the page's connections since. */
async function opened(page: Page) {
  const came = { bytes: 0 }
  page.on('websocket', (socket) =>
    socket.on('framereceived', ({ payload }) => {
      came.bytes += payload.length
    }),
  )
  await page.goto('/')
  await expect(page.getByRole('textbox', { name: 'Message' })).toBeVisible({ timeout: 30_000 })
  const headers = { origin: new URL(page.url()).origin }
  const ready = await page.request.post('/rig/ready', { headers, data: {} })
  const { root } = (await ready.json()) as { root: string }
  made = join(root, 'talk.wav')
  writeFileSync(made, wave())
  await page.getByRole('tab', { name: 'Files' }).click()
  const row = page.locator('[data-tree-path="talk.wav"]')
  await expect(row).toBeVisible({ timeout: 15_000 })
  await row.click()
  const sound = page.locator('audio.lx-media-sound')
  await expect(sound).toHaveAttribute('src', /\/film\/[0-9a-f]{48}#t=/, { timeout: 15_000 })
  return { came, sound }
}

const MB = 1_000_000

test('a long recording plays before it is here, from any place, and back for nothing', async ({
  page,
  browserName,
}) => {
  test.setTimeout(90_000)
  const { came, sound } = await opened(page)
  const goes = async (from: number) =>
    expect
      .poll(() => sound.evaluate((at: HTMLAudioElement) => at.currentTime), { timeout: 20_000 })
      .toBeGreaterThan(from)
  await sound.evaluate((at: HTMLAudioElement) => {
    at.muted = true
    return at.play()
  })
  await goes(1.5)
  expect(await sound.evaluate((at: HTMLAudioElement) => at.duration)).toBeCloseTo(SECONDS, 0)
  expect(came.bytes).toBeLessThan(16 * MB)
  await sound.evaluate((at: HTMLAudioElement) => void (at.currentTime = 240))
  await goes(241)
  // The player has what it wants of this place: nothing more comes of it.
  let before = -1
  await expect
    .poll(() => before === came.bytes || ((before = came.bytes), false), { intervals: [1_000] })
    .toBe(true)
  const jumped = came.bytes
  expect(jumped).toBeLessThan(30 * MB)
  await sound.evaluate((at: HTMLAudioElement) => void (at.currentTime = 0.5))
  await goes(1.5)
  // One engine keeps the start and goes on from its end, reading ahead there: at most what is
  // enough for a player, and none of it again (`film.test.ts` holds that).
  expect(came.bytes - jumped).toBeLessThan(browserName === 'webkit' ? 9 * MB : MB)
})

test('its player offers no download of its own', async ({ page, browserName }) => {
  const { sound } = await opened(page)
  await expect(sound).toHaveAttribute('controlslist', /nodownload/)
  // Only this engine's player has such a menu, and says it to nobody but its inspector.
  if (browserName !== 'chromium') return
  await expect
    .poll(() => sound.evaluate((at: HTMLAudioElement) => at.readyState))
    .toBeGreaterThan(0)
  const inspector = await page.context().newCDPSession(page)
  const words = async () => {
    const { nodes } = await inspector.send('Accessibility.getFullAXTree')
    return nodes.map(({ name, backendDOMNodeId }) => ({
      name: String(name?.value ?? '').toLowerCase(),
      node: backendDOMNodeId,
    }))
  }
  /** The page has a Download of its own, over the file's head. */
  const downloads = async () =>
    (await words()).filter(({ name }) => name.startsWith('download')).length
  const own = await downloads()
  const more = (await words()).find(({ name }) => name.includes('more media controls'))
  if (more?.node !== undefined) {
    const { object } = await inspector.send('DOM.resolveNode', { backendNodeId: more.node })
    await inspector.send('Runtime.callFunctionOn', {
      objectId: object.objectId ?? '',
      functionDeclaration: 'function () { this.click() }',
      userGesture: true,
    })
    await expect
      .poll(async () => (await words()).some(({ name }) => name.includes('playback speed')))
      .toBe(true)
  }
  expect(await downloads()).toBe(own)
})
