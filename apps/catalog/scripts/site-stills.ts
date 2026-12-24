/**
 * The docs' pictures of the window, taken from the site's live frames (`site-frames.ts`, which
 * write them down from the real ui): a moment of the shop's story each, twice as dense. Made
 * after the frames, so the landing, the docs and the READMEs show one story, as the ui is now.
 *
 *   bun run site-stills        (in apps/catalog; writes site/public/shots/*.webp)
 */
import { chromium } from '@playwright/test'
import { statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { FRAMES } from './site-moments.ts'

const PUBLIC = join(import.meta.dirname, '..', '..', '..', 'site', 'public')
const QUALITY = 0.92

/** Each picture: its name in `shots/`, the frame and the moment it shows. */
const STILLS = [
  { name: 'web', frame: 'window', moment: 'done' },
  { name: 'web-changes', frame: 'window', moment: 'changes' },
  { name: 'web-ask', frame: 'window', moment: 'ask' },
] as const

const browser = await chromium.launch()
try {
  for (const { name, frame, moment } of STILLS) {
    const size = FRAMES.find((each) => each.name === frame)
    if (size === undefined) throw new Error(`no frame ${frame}`)
    const page = await browser.newPage({
      viewport: { width: size.width, height: size.height },
      deviceScaleFactor: 2,
      reducedMotion: 'reduce',
    })
    await page.goto(`file://${join(PUBLIC, 'live', `${frame}.html`)}#${moment}`)
    await page.evaluate(async () => document.fonts.ready)
    await page.waitForTimeout(500)
    const taken = (await page.screenshot({ type: 'png' })).toString('base64')
    // The browser's own encoder: nothing more to install.
    const webp = await page.evaluate(
      async ([png, quality]) => {
        const image = new Image()
        image.src = `data:image/png;base64,${png}`
        await image.decode()
        const canvas = document.createElement('canvas')
        canvas.width = image.width
        canvas.height = image.height
        canvas.getContext('2d')?.drawImage(image, 0, 0)
        return canvas.toDataURL('image/webp', quality).split(',')[1] ?? ''
      },
      [taken, QUALITY] as const,
    )
    const file = join(PUBLIC, 'shots', `${name}.webp`)
    writeFileSync(file, Buffer.from(webp, 'base64'))
    console.log(`${name}: ${statSync(file).size >> 10} KB`)
    await page.close()
  }
} finally {
  await browser.close()
}
