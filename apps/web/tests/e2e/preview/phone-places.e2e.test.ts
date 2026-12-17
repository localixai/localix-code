/**
 * The phone drawer's pages of places (`places-page.tsx` a machine's projects, `machines-over.tsx`
 * the account's machines one step up): the switch opens the projects over the drawer's pages, the
 * open one marked; ‹ goes up to the machines, Back to the page before and then the drawer as it
 * was; the machine's name leads to its own page; a project picked opens it; a row's Remove takes
 * it off the list.
 */
import type { Page } from '@playwright/test'
import { expect, test } from '@playwright/test'

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true })

const placesPage = (page: Page) => page.locator('.lx-places-page')

async function drawerOnFiles(page: Page) {
  await page.goto('/')
  await expect(page.getByRole('textbox', { name: 'Message' })).toBeVisible({ timeout: 20000 })
  await page.getByRole('button', { name: 'Show the sidebar', exact: true }).click()
  await page.getByRole('tab', { name: 'Files' }).click()
  await expect(page.getByRole('tab', { name: 'Files' })).toHaveAttribute('aria-selected', 'true')
}

/** The Projects group's rows, by their names. */
const projects = (page: Page) =>
  placesPage(page).getByRole('region', { name: 'Projects' }).locator('.lx-places-row')

test('the switch opens the machine’s projects; Back returns to the drawer, Computers opens the machines list', async ({
  page,
}) => {
  await drawerOnFiles(page)
  await page.getByRole('button', { name: 'alpha, Test machine' }).click()
  // The top line names the machine with its state; under it the Computer actions and Projects.
  await expect(placesPage(page).locator('.lx-places-title-name')).toHaveText('Test machine')
  await expect(placesPage(page).locator('.lx-places-head .lx-places-detail')).toContainText(
    /In use|Online/,
  )
  await expect(projects(page).locator('.lx-places-name')).toHaveText(['alpha', 'beta'])
  await expect(projects(page).first()).toHaveAttribute('aria-current', 'true')
  // The pages under it are out of reach while it stands over them.
  await expect(page.getByRole('tab', { name: 'Files' })).toBeHidden()
  // Computers pushes forward to the account's machines, the one in use checked.
  await placesPage(page)
    .getByRole('button', { name: /Computers|Switch Computer/ })
    .click()
  await expect(placesPage(page).locator('.lx-places-title-name')).toHaveText('Computers')
  const machine = placesPage(page)
    .getByRole('region', { name: 'Other computers' })
    .locator('.lx-places-row')
  await expect(machine.locator('.lx-places-name')).toHaveText(['Test machine'])
  await expect(machine).toHaveAttribute('aria-current', 'true')
  // Back returns to the projects page; pressing the machine in use returns there too.
  await placesPage(page).getByRole('button', { name: 'Back' }).click()
  await expect(placesPage(page).locator('.lx-places-title-name')).toHaveText('Test machine')
  await placesPage(page)
    .getByRole('button', { name: /Computers|Switch Computer/ })
    .click()
  await machine.click()
  await expect(projects(page).locator('.lx-places-name')).toHaveText(['alpha', 'beta'])
  // Back takes the page off and leaves the drawer open, on Files.
  await page.goBack()
  await expect(placesPage(page)).toHaveCount(0)
  await expect(page.locator('.lx-nav-drawer')).toHaveAttribute('data-open', 'true')
  await expect(page.getByRole('tab', { name: 'Files' })).toHaveAttribute('aria-selected', 'true')
  // Top-left Back on Projects leaves the pages of places directly.
  await page.getByRole('button', { name: 'alpha, Test machine' }).click()
  await placesPage(page).getByRole('button', { name: 'Back' }).click()
  await expect(placesPage(page)).toHaveCount(0)
})

test('the machine’s name on its projects leads to its own page', async ({ page }) => {
  await drawerOnFiles(page)
  await page.getByRole('button', { name: 'alpha, Test machine' }).click()
  await placesPage(page).getByRole('button', { name: 'Test machine, details' }).click()
  await expect(page.locator('.lx-title-line .lx-line-name')).toHaveText('Test machine')
  await expect(page.getByRole('status').filter({ hasText: 'Running' })).toBeVisible()
})

test('a project picked on Projects is the one open', async ({ page }) => {
  await drawerOnFiles(page)
  await page.getByRole('button', { name: 'alpha, Test machine' }).click()
  await placesPage(page).getByRole('button', { name: 'beta' }).click()
  await expect(placesPage(page)).toHaveCount(0)
  await expect(page.locator('.lx-title-line')).toContainText('beta')
})

test('a project’s Remove takes it off the list, and the open one has none', async ({ page }) => {
  await drawerOnFiles(page)
  await page.getByRole('button', { name: 'alpha, Test machine' }).click()
  const list = placesPage(page).getByRole('region', { name: 'Projects' })
  const open = list.getByRole('group', { name: 'alpha actions' })
  await expect(open.getByRole('button', { name: 'Pin' })).toHaveCount(1)
  await expect(open.getByRole('button', { name: 'Remove from Projects' })).toHaveCount(0)
  await list
    .getByRole('group', { name: 'beta actions' })
    .getByRole('button', { name: 'Remove from Projects' })
    .click()
  await expect(projects(page).locator('.lx-places-name')).toHaveText(['alpha'])
})
