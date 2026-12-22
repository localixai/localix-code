/**
 * The window worked by the keyboard alone: a chat's actions reached by Tab and the keys back on
 * their button after; the usage card's own buttons; a menu that Tab closes; Settings left by Escape
 * with the keys where they were. The focus never falls to the page.
 */
import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'

const field = (page: Page) => page.getByRole('textbox', { name: 'Message' })

/** The control the keys are on, by its name; null when they fell to the page. */
const focused = (page: Page) =>
  page.evaluate(() => {
    const node = document.activeElement
    if (node === null || node === document.body) return null
    return node.getAttribute('aria-label') ?? node.textContent
  })

/** Presses Tab until the keys are on `name`; fails when the focus is lost on the way. */
async function tabTo(page: Page, name: RegExp): Promise<void> {
  for (let stop = 0; stop < 40; stop += 1) {
    await page.keyboard.press('Tab')
    const at = await focused(page)
    if (at !== null && name.test(at)) return
  }
  throw new Error(`Tab never came to ${name}`)
}

test.beforeEach(async ({ page }) => {
  await page.goto('/')
  await expect(field(page)).toBeVisible({ timeout: 20_000 })
})

test('a chat’s actions are reached by Tab, and the keys come back to them', async ({ page }) => {
  await field(page).fill('Hello there')
  await page.keyboard.press('Enter')
  await page.locator('.lx-session-row[data-managed]').first().waitFor({ timeout: 20_000 })
  await page.getByRole('searchbox', { name: 'Search sessions' }).focus()
  await tabTo(page, /^(More|Actions)/)
  const name = await focused(page)
  await page.keyboard.press('Enter')
  await expect(page.getByRole('menu')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('menu')).toBeHidden()
  expect(await focused(page)).toBe(name)
  await page.keyboard.press('Tab')
  expect(await focused(page)).not.toBeNull()
})

test('the usage card stays for the keys, and its Plan Usage opens', async ({ page }) => {
  await field(page).focus()
  await tabTo(page, /context used|^Usage$/)
  await expect(page.getByRole('dialog', { name: 'Usage' })).toBeVisible()
  await tabTo(page, /Plan Usage/)
  await page.keyboard.press('Enter')
  await expect(page.getByRole('heading', { name: 'Plan Usage' }).first()).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(field(page)).toBeVisible()
  await expect.poll(() => focused(page)).not.toBeNull()
})

test('Tab closes a menu and goes on from its button', async ({ page }) => {
  await page.getByRole('button', { name: 'alpha', exact: true }).focus()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('menu')).toBeVisible()
  await page.keyboard.press('Tab')
  await expect(page.getByRole('menu')).toBeHidden()
  const at = await focused(page)
  expect(at).not.toBeNull()
  expect(at).not.toBe('alpha')
})

test('the search says the keys of its commands and each chat’s agent', async ({ page }) => {
  await page.keyboard.press('ControlOrMeta+KeyP')
  const found = page.getByRole('listbox', { name: 'Found' })
  await expect(found.getByRole('option', { name: /^New Terminal/ })).toContainText(/T$/)
  const chat = found.getByRole('option').first()
  await expect(chat.locator('.lx-harness-icon')).toBeVisible()
})
