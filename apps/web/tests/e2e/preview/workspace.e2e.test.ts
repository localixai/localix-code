/** The browser's window on the preview rig, including project history and the shared Git panel. */
import { expect, test } from '@playwright/test'

test('the crumbs, the Git view and the machine menu share one window', async ({ page }) => {
  test.setTimeout(60_000)
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const menu = (name: string) => page.getByRole('menuitem', { name, exact: true })
  await page.goto('/')
  // The chat's tab, named as the crumb and the window's title name the chat.
  const chat = page.getByRole('tablist', { name: 'Chat' }).getByRole('tab')
  await expect(chat).toBeVisible({ timeout: 20000 })
  const named = (await chat.textContent())?.trim() ?? ''
  expect(await page.title()).toContain(named)
  await expect(page.locator('.lx-bar-step[data-here]')).toHaveText(named)
  const search = await button('Search').boundingBox()
  expect(search).not.toBeNull()
  if (search)
    expect(search.x + search.width / 2).toBeCloseTo((page.viewportSize()?.width ?? 0) / 2, 0)
  await page.getByRole('tab', { name: 'Git' }).click()
  const message = page.getByLabel('Commit message', { exact: true })
  await message.fill('Fix login')
  const commit = button('Commit Tracked')
  await expect(commit).toBeEnabled()
  expect((await commit.boundingBox())?.height).toBe(28)
  expect((await message.boundingBox())?.height).toBeLessThanOrEqual(28)
  const gone = page.getByRole('treeitem').filter({ hasText: 'legacy.ts' }).last()
  await expect(gone).toContainText('−1')
  await button('alpha').click()
  await menu('Open Folder…').click()
  const picker = page.getByRole('alertdialog', { name: 'Open Folder' })
  await expect(picker).toBeVisible()
  await expect(picker).toContainText('On Test machine')
  await picker
    .getByRole('tree', { name: 'Folders' })
    .getByRole('treeitem', { name: 'beta' })
    .click()
  await picker.getByRole('button', { name: 'Open', exact: true }).click()
  await expect(button('beta')).toBeVisible({ timeout: 12000 })
  await page.goBack()
  await expect(chat).toBeVisible({ timeout: 12000 })
  // The machine crumb is always first (TERM-122): its menu switches to the second machine when
  // the stand already started it, or adds it there.
  await button('Test machine').click()
  const second = page.getByRole('menuitem', { name: /^Second test machine/ })
  if (await second.count()) await second.click()
  else await menu('Add Computer…').click()
  await expect(button('Second test machine')).toBeVisible({ timeout: 15000 })
  await expect(chat).toBeVisible()
  await button('alpha').click()
  await menu('Close Project').click()
  // With no project open the window is still the workspace, never a blank page: the crumb says
  // so, the side lists the machine's projects, the status bar stays, and the new chat is the lab's
  // mark over start rows, the projects a press away.
  await expect(button('No Project')).toBeVisible({ timeout: 12000 })
  const recent = page.getByRole('list', { name: 'Recent Projects' })
  await expect(recent.getByRole('button', { name: /^alpha/ })).toBeVisible()
  await expect(page.getByRole('contentinfo', { name: 'Status' })).toBeVisible()
  await expect(page.getByRole('list', { name: 'Open a project' })).toBeVisible()
  await recent.getByRole('button', { name: /^alpha/ }).click()
  await expect(button('alpha')).toBeVisible({ timeout: 12000 })
  await expect(chat).toBeVisible()
})
