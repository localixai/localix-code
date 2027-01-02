/**
 * What stands under the small window on the site's first screen: the apps' own pictures (`site/public/shots/`) with this product's panel cut off, and the
 * ground there drawn on to the right, as the app is without it.
 *
 *   bun run site-desk        (in apps/catalog; writes site/public/desk/*.webp)
 */
import { chromium } from '@playwright/test'
import { mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const PUBLIC = join(import.meta.dirname, '..', '..', '..', 'site', 'public')
const WIDTH = 1600
/** Each app, and how much of its picture is its own. */
const APPS = [
  { name: 'obsidian', own: 1262 },
  { name: 'chrome', own: 1400 },
] as const

const browser = await chromium.launch()
try {
  mkdirSync(join(PUBLIC, 'desk'), { recursive: true })
  const page = await browser.newPage()
  for (const { name, own } of APPS) {
    const shot = readFileSync(join(PUBLIC, 'shots', `${name}.webp`)).toString('base64')
    const webp = await page.evaluate(
      async ([data, cut, width]) => {
        const image = new Image()
        image.src = `data:image/webp;base64,${data}`
        await image.decode()
        const canvas = document.createElement('canvas')
        canvas.width = width
        canvas.height = Math.round((image.height * width) / image.width)
        const share = width / image.width
        const paint = canvas.getContext('2d')
        paint?.drawImage(image, 0, 0, cut, image.height, 0, 0, cut * share, canvas.height)
        const rest = [cut * share - 1, 0, width - cut * share + 1, canvas.height] as const
        paint?.drawImage(image, cut - 3, 0, 1, image.height, ...rest)
        return canvas.toDataURL('image/webp', 0.86).split(',')[1] ?? ''
      },
      [shot, own, WIDTH] as const,
    )
    const file = join(PUBLIC, 'desk', `${name}.webp`)
    writeFileSync(file, Buffer.from(webp, 'base64'))
    console.log(`${name}: ${statSync(file).size >> 10} KB`)
  }
} finally {
  await browser.close()
}
