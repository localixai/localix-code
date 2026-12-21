/**
 * An HTML file opened on the phone (390×844) is drawn as its page in the file's sheet, in a frame
 * that runs none of its scripts and stays in place when a link in it is pressed, and its head's
 * turn shows its text and back (`packages/ui/src/files/page-view.tsx`). The page is written into the preview machine's project
 * through the rig, as an agent would write it, and taken away after, so the project's Git stays
 * as the other pages' tests find it.
 */
import type { Page } from '@playwright/test'
import { expect, test } from '@playwright/test'

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, deviceScaleFactor: 3 })

const PAGE = [
  '<!doctype html><html><body style="background:#123;color:#eee;font:20px sans-serif">',
  '<h1 id="said">Drawn as a page</h1><a href="https://localix.ai">Away</a>',
  '<script>document.getElementById("said").textContent = "a script ran"</script>',
  '</body></html>',
].join('')

/** Passes one command to the preview machine's rig. */
async function scene(page: Page, command: Record<string, unknown>) {
  const origin = new URL(page.url()).origin
  const answer = await page.request.post('/rig/scene', { headers: { origin }, data: command })
  expect(answer.ok()).toBe(true)
}

/** Writes `page.html` into the project `alpha` on the preview machine. */
const writePage = (page: Page) =>
  scene(page, { writeFile: { root: 'alpha', path: 'page.html', text: PAGE } })

test.afterEach(async ({ page }) => {
  await scene(page, { git: { root: 'alpha', args: ['clean', '-q', '-f', '--', 'page.html'] } })
})

test('an html file opens drawn, runs nothing, and turns to its text', async ({ page }) => {
  test.setTimeout(60_000)
  await page.goto('/')
  await expect(page.getByRole('textbox', { name: 'Message' })).toBeVisible({ timeout: 20000 })
  await writePage(page)
  await page.getByRole('button', { name: 'Show the sidebar', exact: true }).click()
  await page.getByRole('tab', { name: 'Files' }).click()
  const row = page.locator('[data-tree-path="page.html"]')
  await expect(row).toBeVisible({ timeout: 15000 })
  // The pages' row settles on Files before a row in it is pressed.
  await page.waitForTimeout(600)
  await row.click()
  const frame = page.frameLocator('iframe.lx-file-page')
  await expect(frame.getByRole('heading', { name: 'Drawn as a page' })).toBeVisible({
    timeout: 15000,
  })
  await expect(page.locator('iframe.lx-file-page')).toHaveAttribute('sandbox', '')
  // A link would load in the frame, which the app's policy refuses and the page went blank.
  await frame.getByRole('link', { name: 'Away' }).click()
  await page.waitForTimeout(500)
  await expect(frame.getByRole('heading', { name: 'Drawn as a page' })).toBeVisible()
  expect(page.context().pages()).toHaveLength(1)
  await page.getByRole('button', { name: 'Show Text' }).click()
  await expect(page.locator('iframe.lx-file-page')).toHaveCount(0)
  await expect(page.getByText('<h1 id="said">', { exact: false }).first()).toBeVisible()
  await page.getByRole('button', { name: 'Show Preview' }).click()
  await expect(frame.getByRole('heading', { name: 'Drawn as a page' })).toBeVisible()
})
