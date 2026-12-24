/**
 * The apps' READMEs, made from the site's docs: what a person is told of an app is written once, in
 * `site/content/docs/<page>.md`, and its folder's README (and the marketplaces') is that page with
 * its links and pictures made to work where the README is read. The table of VS
 * Code's settings is made too, in the page that lists them, from the extension's own manifest. Nothing here is edited in a README.
 *
 *   bun run readmes          writes what changed
 *   bun run check:readmes    fails naming each file that is not what its page makes
 */
import { existsSync } from 'node:fs'
import { dirname, relative } from 'node:path'

import { report } from './files.ts'
import type { Reader } from './readme-page.ts'
import { asReadme, withSettings } from './readme-page.ts'

const RAW = 'https://raw.githubusercontent.com/localixai/localix-code/main'

interface App {
  readonly page: string
  readonly title: string
  /** Its README, and any made for a place that serves no files of the repository. */
  readonly readme: string
  readonly outside?: string
}

const APPS: readonly App[] = [
  {
    page: 'vscode',
    title: 'Localix Code for VS Code',
    readme: 'apps/vscode/README.md',
    outside: 'apps/vscode/extension/README.md',
  },
  { page: 'chrome', title: 'Localix Code for Chrome', readme: 'apps/chrome/README.md' },
  { page: 'obsidian', title: 'Localix Code for Obsidian', readme: 'apps/obsidian/README.md' },
  { page: 'figma', title: 'Localix Code for Figma', readme: 'apps/figma/README.md' },
  { page: 'web', title: 'Localix Code on the Web', readme: 'apps/web/README.md' },
]

/** The page with a table of settings, and the manifest that declares them. */
const SETTINGS = {
  page: 'site/content/docs/vscode-reference.md',
  manifest: 'apps/vscode/extension/package.json',
}

/** How the README in `file` reaches a file of the repository. */
function readerOf(app: App, file: string): Reader {
  const folder = dirname(file)
  const development = `${dirname(app.readme)}/DEVELOPMENT.md`
  const outside = file === app.outside
  const reach = (path: string): string => (outside ? `${RAW}/${path}` : relative(folder, path))
  return {
    title: app.title,
    page: app.page,
    picture: (name) => reach(`site/public/shots/${name}`),
    development: !outside && existsSync(development) ? relative(folder, development) : null,
  }
}

const check = process.argv.includes('--check')
const stale: string[] = []

/** Keeps `text` in `file`, or says that it is not there. */
async function keep(file: string, text: string): Promise<void> {
  const now = existsSync(file) ? await Bun.file(file).text() : ''
  if (now === text) return
  if (check) stale.push(`${file}: not what its page makes; run \`bun run readmes\``)
  else await Bun.write(file, text)
}

const listed = await Bun.file(SETTINGS.page).text()
await keep(SETTINGS.page, withSettings(listed, await Bun.file(SETTINGS.manifest).json()))
let made = 0
for (const app of APPS) {
  const page = await Bun.file(`site/content/docs/${app.page}.md`).text()
  for (const file of [app.readme, ...(app.outside ? [app.outside] : [])]) {
    await keep(file, asReadme(page, readerOf(app, file)))
    made += 1
  }
}
report('readmes', stale, `${made} READMEs, each its page of the docs`)
