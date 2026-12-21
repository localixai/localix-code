/**
 * The sheet of where to work on a phone (`where-sheet.tsx`): the drawer's top line and the
 * project's pill over the composer both open it, at once at most of the screen's height; the
 * computers are tabs across its top, the one in use chosen, with + and the gear after them; under
 * them one list: Open Folder, then its projects, the open one first. Open Folder opens the folders
 * as the Files tree on the sheet's next page, the sheet keeping its height: a folder opens in
 * place, Open <folder> stands at the foot, and Back finds the projects as they were; a project
 * picked opens it and shuts the sheet; a row's Remove takes it off the list; the gear opens the
 * computer's own page as the sheet's next page, with Back to the projects.
 */
import type { Page } from '@playwright/test'
import { expect, test } from '@playwright/test'

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true })

const sheet = (page: Page) => page.getByRole('dialog', { name: 'Projects' })

async function ready(page: Page) {
  await page.goto('/')
  await expect(page.getByRole('textbox', { name: 'Message', exact: true })).toBeVisible({
    timeout: 20000,
  })
}

/** Opens the sheet from the drawer's top line, as a person does. */
async function fromDrawer(page: Page) {
  await ready(page)
  await page.getByRole('button', { name: 'Show the sidebar', exact: true }).click()
  await page.getByRole('button', { name: /, Test machine$/ }).click()
  await expect(sheet(page)).toBeVisible()
}

/** The projects' rows, by their names. */
const projects = (page: Page) =>
  sheet(page).getByRole('region', { name: 'Projects' }).locator('.lx-places-row .lx-places-name')

/** The sheet's height once it has come to rest. */
async function height(page: Page): Promise<number> {
  const box = sheet(page)
  await expect(box).toHaveCSS('transform', 'none')
  return (await box.boundingBox())?.height ?? 0
}

test('the drawer’s top line opens the sheet: the computers as tabs, the projects under', async ({
  page,
}) => {
  await fromDrawer(page)
  const tabs = sheet(page).getByRole('tablist', { name: 'Computers' })
  await expect(tabs.getByRole('tab', { name: 'Test machine', exact: true })).toHaveAttribute(
    'aria-selected',
    'true',
  )
  await expect(sheet(page).getByRole('button', { name: 'Add Computer' })).toBeVisible()
  await expect(sheet(page).getByRole('button', { name: 'Manage Test machine' })).toBeVisible()
  await expect(projects(page)).toHaveText(['alpha', 'beta'])
  await expect(
    sheet(page).getByRole('region', { name: 'Projects' }).locator('.lx-places-row').first(),
  ).toHaveAttribute('aria-current', 'true')
  // Most of the screen at once, whatever it holds.
  expect(Math.abs((await height(page)) - 844 * 0.8)).toBeLessThan(2)
  // Back shuts it.
  await page.goBack()
  await expect(sheet(page)).toHaveCount(0)
})

test('the project’s pill over the composer opens the same sheet', async ({ page }) => {
  await ready(page)
  const pill = page.getByRole('button', { name: 'Project alpha, change' })
  await expect(pill).toHaveAttribute('aria-haspopup', 'dialog')
  await pill.click()
  await expect(sheet(page)).toBeVisible()
  await expect(projects(page)).toHaveText(['alpha', 'beta'])
})

test('Open Folder opens the tree as the next page; a folder opens in place; Back returns', async ({
  page,
}) => {
  await fromDrawer(page)
  const before = await height(page)
  await sheet(page).getByRole('button', { name: 'Open Folder' }).click()
  const folders = sheet(page).getByRole('group', { name: 'Open Folder' })
  await expect(sheet(page).getByRole('button', { name: 'Choose a Folder' })).toBeDisabled()
  const tree = folders.getByRole('tree', { name: 'Folders' })
  const folder = tree.locator('[role="treeitem"][aria-expanded="false"]').first()
  const name = (await folder.locator('.truncate').first().textContent()) ?? ''
  await folder.click()
  await expect(tree.locator('[role="treeitem"][aria-expanded="true"]')).toHaveCount(1)
  await expect(sheet(page).getByRole('button', { name: `Open ${name}` })).toBeVisible()
  expect(await height(page)).toBe(before)
  // Back: the projects again, the sheet as tall as it was.
  await folders.getByRole('button', { name: 'Back' }).click()
  await expect(folders).toHaveCount(0)
  await expect(projects(page)).toHaveText(['alpha', 'beta'])
  expect(await height(page)).toBe(before)
})

test('the gear opens the computer’s own page in the sheet, Back the projects', async ({ page }) => {
  await fromDrawer(page)
  const before = await height(page)
  await sheet(page).getByRole('button', { name: 'Manage Test machine' }).click()
  const own = sheet(page).getByRole('group', { name: 'Test machine' })
  await expect(own.getByRole('status').filter({ hasText: 'Running' })).toBeVisible()
  await expect(own.locator('.lx-sheet-name')).toHaveText('Test machine')
  expect(await height(page)).toBe(before)
  // Its Log is a step of the same head; the browser's Back takes that step first.
  await own.getByText('Advanced', { exact: true }).click()
  await own.getByRole('button', { name: /^Log/ }).click()
  await expect(own.locator('.lx-sheet-name')).toHaveText('Log')
  await page.goBack()
  await expect(own.locator('.lx-sheet-name')).toHaveText('Test machine')
  await own.getByRole('button', { name: 'Back', exact: true }).click()
  await expect(own).toHaveCount(0)
  await expect(projects(page)).toHaveText(['alpha', 'beta'])
})

test('a project picked is the one open, and the sheet shuts', async ({ page }) => {
  await fromDrawer(page)
  await sheet(page)
    .getByRole('button', { name: /^beta / })
    .click()
  await expect(sheet(page)).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Project beta, change' })).toBeVisible()
})

test('a project’s Remove takes it off the list; its address brings it back', async ({ page }) => {
  await fromDrawer(page)
  // beta's address, to open it again after.
  await sheet(page)
    .getByRole('button', { name: /^beta / })
    .click()
  await expect(page.getByRole('button', { name: 'Project beta, change' })).toBeVisible()
  const beta = page.url()
  await page.getByRole('button', { name: 'Project beta, change' }).click()
  await sheet(page)
    .getByRole('button', { name: /^alpha / })
    .click()
  await page.getByRole('button', { name: 'Project alpha, change' }).click()
  const list = sheet(page).getByRole('region', { name: 'Projects' })
  // A row's actions (a long press, or its button for assistive tools): the open one has Pin
  // and no Remove.
  await list.getByRole('button', { name: 'Actions for alpha' }).dispatchEvent('click')
  await expect(page.getByRole('menuitem', { name: 'Pin' })).toHaveCount(1)
  await expect(page.getByRole('menuitem', { name: 'Remove from Projects' })).toHaveCount(0)
  await page.keyboard.press('Escape')
  await list.getByRole('button', { name: 'Actions for beta' }).dispatchEvent('click')
  await page.getByRole('menuitem', { name: 'Remove from Projects' }).click()
  await expect(projects(page)).toHaveText(['alpha'])
  // Opened again by its address, it is back on the list, as the other tests expect it.
  await page.goto('about:blank')
  await page.goto(beta)
  await expect(page.getByRole('textbox', { name: 'Message', exact: true })).toBeVisible({
    timeout: 20000,
  })
  await page.getByRole('button', { name: 'Project beta, change' }).click()
  await expect(projects(page)).toHaveText(['beta', 'alpha'])
})
