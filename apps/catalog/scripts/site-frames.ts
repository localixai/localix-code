/**
 * The site's live frames: the shop's story (`shop-stories.ts` in the fixtures) drawn by the real
 * ui in a browser and written down as plain HTML, so the page shows the product itself, in text
 * that stays sharp at any size, without its scripts (over half a megabyte). A frame is one file
 * holding its moments one over another (`site-moments.ts`); a press, or the page around it
 * (`postMessage`), turns to another (`site-turn.js`). Only the styles that a moment uses are kept.
 *
 *   bun run site-frames        (in apps/catalog; writes site/public/live/*.html)
 */
import { chromium } from '@playwright/test'
import type { Page } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createServer } from 'vite'

import type { Frame, Moment } from './site-moments.ts'
import { FRAMES } from './site-moments.ts'
import { stylesOf } from './site-styles.ts'

const APP = join(import.meta.dirname, '..')
const OUT = join(APP, '..', '..', 'site', 'public', 'live')

/** The button that puts the composer's tip away (`dock/alert-line.tsx`). */
const TIP_AWAY = 'Hide'

/** A moment as it stands: its markup, the glyphs its icons draw, and the page's own marks. */
function freeze() {
  const root = document.getElementById('root') as HTMLElement
  // Menus and sheets hang beside the app in the page, not in it.
  const over = [...document.body.children].filter(
    (one) => one !== root && !one.matches('script, style, vite-error-overlay'),
  )
  // The clock stands still, so what was arriving has arrived nowhere: it is put where it rests.
  for (const one of document.body.querySelectorAll<HTMLElement>(
    '.lx-popover, .lx-drawer-layer, .lx-drawer, .lx-dialog, .lx-dialog > *',
  )) {
    one.style.removeProperty('opacity')
    if (!one.matches('.lx-popover') || !one.style.transform.includes('translateX'))
      one.style.removeProperty('transform')
  }
  // A chat keeps where it stands: a finger going over it moves the page it is shown on, not it.
  // Only what is opened to be read, the changes and the models, scrolls on its own.
  for (const one of root.querySelectorAll<HTMLElement>('*')) {
    const { overflowY } = getComputedStyle(one)
    if (!['auto', 'scroll'].includes(overflowY) || one.closest('.lx-popover, .lx-drawer')) continue
    one.style.setProperty('overflow-y', 'hidden', 'important')
    if (one.scrollTop > 0) one.dataset['rest'] = ''
  }
  const glyphs = [...document.body.querySelectorAll('.codicon')].map((icon) =>
    getComputedStyle(icon, '::before').content.replaceAll('"', ''),
  )
  const marks = [...document.documentElement.attributes].map(
    (mark) => `${mark.name}="${mark.value}"`,
  )
  return {
    html: `<div class="${root.className}">${root.innerHTML}</div>${over.map((one) => one.outerHTML).join('')}`,
    glyphs: glyphs.join(''),
    marks: marks.join(' '),
  }
}

async function moment(page: Page, base: string, one: Moment, frame: Frame) {
  await page.setViewportSize({ width: frame.width, height: frame.height })
  const asked = new URLSearchParams(
    one.spot
      ? { spot: one.story, appearance: 'dark' }
      : { window: 'chat', story: one.story, appearance: 'dark' },
  )
  if (one.changes) asked.set('changes', '')
  if (one.beside) asked.set('beside', one.beside)
  await page.goto(`${base}?${asked}`)
  await page.locator('[data-pressed]').waitFor({ state: 'attached' })
  await page.evaluate(async () => document.fonts.ready)
  // The one-time tip over the field is a person's to dismiss: it is, before the picture.
  const tip = page.getByRole('button', { name: TIP_AWAY, exact: true })
  if ((await tip.count()) > 0) await tip.first().click()
  const folded = one.beside ? ['Hide the sidebar'] : []
  for (const name of [...folded, ...(one.press ?? [])])
    await page.getByRole('button', { name }).first().click()
  // Drawn at rest: no pointer over a row, no control in focus, every arrival over.
  await page.mouse.move(0, 0)
  await page.waitForTimeout(frame.clear ? 2500 : 900)
  return { ...(await page.evaluate(freeze)), css: await stylesOf(page) }
}

/** The icon font with only the glyphs a frame draws, ready to stand in its sheet. */
function icons(glyphs: string): string {
  const font = createRequire(join(APP, '..', '..', 'packages', 'ui', 'package.json')).resolve(
    '@vscode/codicons/dist/codicon.ttf',
  )
  const dir = mkdtempSync(join(tmpdir(), 'site-frames-'))
  try {
    const out = join(dir, 'icons.woff2')
    const codes = [...new Set(glyphs)].map(
      (glyph) => `U+${(glyph.codePointAt(0) ?? 0).toString(16)}`,
    )
    execFileSync('uvx', [
      '--from',
      'fonttools[woff]==4.61.1',
      'pyftsubset',
      font,
      `--unicodes=${codes.join(',')}`,
      '--flavor=woff2',
      `--output-file=${out}`,
    ])
    const data = readFileSync(out).toString('base64')
    return `@font-face{font-family:codicon;src:url(data:font/woff2;base64,${data}) format('woff2')}`
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

const TURN = readFileSync(join(import.meta.dirname, 'site-turn.js'), 'utf8')

/** The product's mark, a file beside the frames: the styles name it by its place on this disk. */
const MARK = join(APP, '..', '..', 'packages', 'ui', 'src', 'styles', 'localix-mark.svg')
const beside = (rule: string) =>
  rule.replaceAll(/url\((['"]?)[^)'"]*\/localix-mark\.svg\1\)/g, 'url(mark.svg)')
/** The iPhone's screens, files beside the frames too (`shop-desk.ts`). */
const SCREENS = ['iphone-before.webp', 'iphone-after.webp']
const screens = (html: string) =>
  html.replaceAll(/url\([^)]*\/shop-(iphone-\w+\.webp)[^)]*\)/g, 'url($1)')

function pageOf(frame: Frame, moments: readonly Awaited<ReturnType<typeof moment>>[]): string {
  const [first] = moments
  if (!first) throw new Error(`${frame.name} has no moment`)
  const rules = new Set(moments.flatMap((each) => each.css.map(beside)))
  // The page is drawn whole at once: a row out of sight is not left for later.
  const own = `*{content-visibility:visible!important}*{overscroll-behavior:auto!important;touch-action:auto!important;user-select:none!important;-webkit-tap-highlight-color:transparent}html,body{margin:0;overflow:hidden;background:#000}.moment{position:absolute;inset:0;opacity:0;visibility:hidden;transition:opacity .2s,visibility .2s}.moment[data-on]{opacity:1;visibility:visible}.moment :is(button,a,[role=tab],[role=option],[role=menuitem]){cursor:pointer}.hint{border-radius:8px;animation:hint 1.1s ease-out}@keyframes hint{25%{box-shadow:0 0 0 2px #fff}}@media(prefers-reduced-motion:reduce){*{animation:none!important;transition:none!important}}`
  // Nothing of the page is behind what stands over another app.
  const clear = frame.clear
    ? ':root{color-scheme:dark}html,body,.moment>div{background:transparent!important}'
    : ''
  const bodies = moments.map((each) => `<div class="moment">${screens(each.html)}</div>`)
  return `<!doctype html><html lang="en" ${first.marks}><head><meta charset="utf-8"><meta name="robots" content="noindex"><meta name="viewport" content="width=device-width"><title>${frame.title}</title><style>${[...rules].join('\n')}${icons(moments.map((each) => each.glyphs).join(''))}${own}${clear}</style></head><body><div id="root">${bodies.join('')}</div><script>const MOMENTS=${JSON.stringify(frame.moments)}\n${TURN}</script></body></html>`
}

const server = await createServer({
  configFile: join(APP, 'vite.config.ts'),
  server: { port: 0, strictPort: false },
})
await server.listen()
const base = server.resolvedUrls?.local[0] ?? ''
const browser = await chromium.launch()
try {
  mkdirSync(OUT, { recursive: true })
  copyFileSync(MARK, join(OUT, 'mark.svg'))
  for (const name of SCREENS) copyFileSync(join(APP, 'src', `shop-${name}`), join(OUT, name))
  const page = await browser.newPage({ deviceScaleFactor: 2 })
  // The clock stands still, so a run changes nothing that did not change in the product.
  const moving = await browser.newPage({ deviceScaleFactor: 2 })
  await page.clock.setFixedTime(new Date('2026-12-21T10:04:00'))
  for (const frame of FRAMES) {
    const moments = []
    // What opens by a spring comes to rest by the clock, which goes on for it.
    const at = frame.clear ? moving : page
    for (const one of frame.moments) moments.push(await moment(at, base, one, frame))
    const file = join(OUT, `${frame.name}.html`)
    const html = pageOf(frame, moments)
    // An address of this computer would be nothing on the site.
    if (html.includes('/@fs/')) throw new Error(`${frame.name} names a file of this computer`)
    writeFileSync(file, html)
    // What stands in its place until it comes: its first moment as a picture.
    await page.setViewportSize({ width: frame.width, height: frame.height })
    await page.goto(`file://${file}#${frame.still}`)
    await page.waitForTimeout(500)
    await page.screenshot({
      path: join(OUT, `${frame.name}.${frame.clear ? 'png' : 'jpg'}`),
      ...(frame.clear
        ? { type: 'png' as const, omitBackground: true }
        : { type: 'jpeg' as const, quality: 60 }),
      scale: 'css',
    })
    console.log(
      `${frame.name}: ${Math.round(html.length / 1024)} KB, ${Bun.gzipSync(Buffer.from(html)).length >> 10} KB sent`,
    )
  }
} finally {
  await browser.close()
  await server.close()
}
