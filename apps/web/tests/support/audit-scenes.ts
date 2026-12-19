/**
 * The Web's scenes for the design audit and its board: each a place the person reaches on the
 * preview rig, driven from a fresh load.
 */
import type { Page } from '@playwright/test'

export interface Scene {
  readonly name: string
  /** From a loaded workspace to the place. */
  readonly go: (page: Page) => Promise<void>
}

const crumb = (page: Page, nth: number) =>
  page.getByRole('navigation', { name: 'Where you are' }).getByRole('button').nth(nth).click()

const side = (page: Page, tab: string) => page.getByRole('tab', { name: tab, exact: true }).click()

const foot = (page: Page, name: RegExp) => page.getByRole('button', { name }).last().click()

const row = (page: Page, name: string) =>
  page
    .getByRole('button', { name: new RegExp(`^${name}`) })
    .first()
    .click()

export const SCENES: readonly Scene[] = [
  { name: 'new chat', go: () => Promise.resolve() },
  { name: 'sessions', go: (page) => side(page, 'Sessions') },
  { name: 'files', go: (page) => side(page, 'Files') },
  { name: 'git', go: (page) => side(page, 'Git') },
  { name: 'machine menu', go: (page) => crumb(page, 0) },
  { name: 'project menu', go: (page) => crumb(page, 1) },
  { name: 'chat menu', go: (page) => crumb(page, 2) },
  {
    name: 'side shut',

    go: (page) => page.getByRole('button', { name: 'Hide the sidebar' }).first().click(),
  },
  {
    name: 'localixd',
    go: async (page) => {
      await foot(page, /^Settings$/)
      await row(page, 'Computers')
    },
  },
  {
    name: 'agents',

    go: async (page) => {
      await foot(page, /^Settings$/)
      await row(page, 'Agents')
    },
  },
  {
    name: 'usage',

    go: async (page) => {
      await foot(page, /^Settings$/)
      await row(page, 'Plan Usage')
    },
  },
  { name: 'settings', go: (page) => foot(page, /^Settings$/) },
  {
    name: 'search',

    go: (page) => page.getByRole('button', { name: 'Search', exact: true }).click(),
  },
]
