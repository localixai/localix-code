/**
 * The film of the site's first screen: the small window over other apps, as the product itself moves. The stage (`src/film-frame.tsx`) is
 * played once in a browser with a pointer that goes where a person's would, all that changes on it is written down (`film-record.js`), and
 * the site plays that without the product's scripts (`film-play.js`): text that stays sharp, and the product's own motion. Under it the site
 * changes the apps, by the words said here.
 *
 *   bun run site-film        (in apps/catalog; writes site/public/live/film.html and film.png)
 */
import { chromium } from '@playwright/test'
import type { Page } from '@playwright/test'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createServer } from 'vite'

import { iconsOf } from './site-icons.ts'
import { stylesOf } from './site-styles.ts'

const APP = join(import.meta.dirname, '..')
const OUT = join(APP, '..', '..', 'site', 'public', 'live')
/** The desk of the site under its menu bar. */
const SIZE = { width: 1240, height: 676 }
/** The pointer's home in the app under it. */
const HOME = [470, 400] as const

const script = (name: string) => readFileSync(join(import.meta.dirname, name), 'utf8')

type Spot = readonly [x: number, y: number]
let here: Spot = HOME

const wait = async (page: Page, ms: number) => page.waitForTimeout(ms)

/** The pointer goes there as a hand does: it sets off and comes to rest slowly, and a little round. */
async function goes(page: Page, to: Spot, ms: number): Promise<void> {
  const from = here
  const began = performance.now()
  for (let part = 0; part < 1;) {
    part = Math.min(1, (performance.now() - began) / ms)
    const eased = part < 0.5 ? 4 * part ** 3 : 1 - (-2 * part + 2) ** 3 / 2
    const round = Math.sin(eased * Math.PI) * -18
    const [x, y] = [0, 1].map(
      (axis) => (from[axis] ?? 0) + ((to[axis] ?? 0) - (from[axis] ?? 0)) * eased,
    )
    await page.mouse.move(Math.round(x ?? 0), Math.round((y ?? 0) + round))
    await wait(page, 7)
  }
  here = to
}

async function middleOf(page: Page, name: RegExp, across = 0.5): Promise<Spot> {
  const box = await page.getByRole('button', { name }).first().boundingBox()
  if (box === null) throw new Error(`nothing is called ${name}`)
  return [box.x + box.width * across, box.y + box.height / 2]
}

/** The story, told once. `seen` is called where something new stands on the page. */
async function plays(page: Page, seen: () => Promise<void>): Promise<void> {
  const says = async (word: string) => page.evaluate((said) => window.says?.(said), word)
  await says('Finder')
  await wait(page, 900)
  await says('asks')
  await page.evaluate(() => window.film?.('asks'))
  await wait(page, 850)
  await seen()
  await goes(page, await middleOf(page, /^Allow/, 0.8), 620)
  await wait(page, 260)
  await page.mouse.down()
  await page.mouse.up()
  await wait(page, 420)
  await seen()
  await says('works')
  await goes(page, [520, 330], 620)
  await wait(page, 350)
  await says('Obsidian')
  await wait(page, 700)
  await goes(page, [430, 450], 520)
  await wait(page, 500)
  await says('done')
  await page.evaluate(() => window.film?.('done'))
  await wait(page, 950)
  await seen()
  await goes(page, await middleOf(page, /^SAVE10 promo code/), 620)
  await wait(page, 900)
  await seen()
  await goes(page, [1080, 330], 520)
  await wait(page, 1900)
  await seen()
  await goes(page, [560, 380], 620)
  await wait(page, 300)
  await says('Chrome')
  await wait(page, 800)
  await seen()
}

async function stage(page: Page, base: string): Promise<void> {
  await page.goto(`${base}?film=shop&appearance=dark`)
  await page.locator('[data-pressed]').waitFor({ state: 'attached' })
  await page.evaluate(async () => document.fonts.ready)
  here = HOME
  await page.mouse.move(...HOME)
  await wait(page, 1500)
}

declare global {
  interface Window {
    startFilm?: () => void
    endFilm?: () => unknown
    says?: (word: string) => void
  }
}

const HAND =
  '<svg width="22" height="22" viewBox="0 0 24 24"><path d="M5 2.5v16.2l4.1-3.9 2.5 5.9 2.9-1.2-2.5-5.8h5.7z" fill="#000" stroke="#fff" stroke-width="1.5" stroke-linejoin="round"/></svg>'

const server = await createServer({
  configFile: join(APP, 'vite.config.ts'),
  server: { port: 0, strictPort: false },
})
await server.listen()
const base = server.resolvedUrls?.local[0] ?? ''
const browser = await chromium.launch()
try {
  const page = await browser.newPage({ viewport: SIZE, colorScheme: 'dark' })
  // Once for its styles and glyphs: reading them takes time that would be seen in the film.
  await stage(page, base)
  const stood: string[] = []
  await plays(page, async () => {
    stood.push(await page.evaluate(() => document.getElementById('root')?.outerHTML ?? ''))
  })
  await page.evaluate((all) => {
    const seen = document.createElement('div')
    seen.innerHTML = all.join('')
    document.getElementById('root')?.append(seen)
  }, stood)
  const glyphs = await page.evaluate(() =>
    [...document.querySelectorAll('.codicon')]
      .map((icon) => getComputedStyle(icon, '::before').content.replaceAll('"', ''))
      .join(''),
  )
  const styles = (await stylesOf(page)).join('\n').replaceAll(/:hover(?![\w-])/g, '.is-over')
  const marks = await page.evaluate(() =>
    [...document.documentElement.attributes]
      .map(({ name, value }) => `${name}="${value}"`)
      .join(' '),
  )
  // And once for the film.
  await stage(page, base)
  await page.evaluate(script('film-record.js'))
  await page.evaluate(() => window.startFilm?.())
  await page.mouse.move(HOME[0] + 1, HOME[1])
  await plays(page, async () => undefined)
  const film = JSON.stringify(await page.evaluate(() => window.endFilm?.())).replaceAll(
    '</',
    '<\\/',
  )
  const own =
    '*{user-select:none!important;content-visibility:visible!important}:root{color-scheme:dark}html,body,#root{margin:0;overflow:hidden;background:transparent!important}#hand{position:fixed;z-index:9;top:-2px;left:-4px;filter:drop-shadow(0 1px 2px #0006);will-change:transform}#hand svg{display:block;transform-origin:20% 10%}'
  const html = `<!doctype html><html lang="en" ${marks}><head><meta charset="utf-8"><meta name="robots" content="noindex"><meta name="viewport" content="width=device-width"><title>Localix Code over other apps</title><style>${styles}${iconsOf(glyphs)}${own}</style></head><body><div id="stage"></div><div id="hand">${HAND}</div><script>const FILM=${film}\n${script('film-play.js')}</script></body></html>`
  if (html.includes('/@fs/')) throw new Error('the film names a file of this computer')
  const file = join(OUT, 'film.html')
  writeFileSync(file, html)
  const still = await browser.newPage({ viewport: SIZE, deviceScaleFactor: 2, colorScheme: 'dark' })
  await still.goto(`file://${file}#at=1700&bare`)
  await wait(still, 500)
  await still.screenshot({ path: join(OUT, 'film.png'), omitBackground: true, scale: 'css' })
  console.log(
    `film: ${Math.round(html.length / 1024)} KB, ${Bun.gzipSync(Buffer.from(html)).length >> 10} KB sent`,
  )
} finally {
  await browser.close()
  await server.close()
}
