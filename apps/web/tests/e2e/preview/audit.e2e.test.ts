/**
 * The Web's design audit and its board (`bun run audit:web`): every scene of
 * `audit-scenes.ts` on the preview rig, wide in dark and light and as a phone, measured
 * (`audit-facts.ts`) and pictured. It writes `target/web-audit/report.md`, the counts that are
 * the list of work, and `board.html`, each scene's pictures side by side.
 * It measures and never fails on a count: what drifts is read, then fixed in the code.
 */
import type { Browser, BrowserContextOptions, Page } from '@playwright/test'
import { expect, test } from '@playwright/test'
import { mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'

import {
  controlFacts,
  edgeFacts,
  motionFacts,
  spaceFacts,
  surfaceFacts,
  tokenColours,
  typeFacts,
} from '../../support/audit-facts.ts'
import type { Seen } from '../../support/audit-report.ts'
import { writeBoard, writeReport } from '../../support/audit-report.ts'
import { SCENES } from '../../support/audit-scenes.ts'

const TARGET = resolve(import.meta.dirname, '../../../../../target')
const OUT = join(TARGET, 'web-audit')

const VARIANTS: Readonly<Record<string, BrowserContextOptions>> = {
  'wide-dark': { viewport: { width: 1440, height: 900 }, colorScheme: 'dark' },
  'wide-light': { viewport: { width: 1440, height: 900 }, colorScheme: 'light' },
  'phone-dark': {
    viewport: { width: 390, height: 844 },
    colorScheme: 'dark',
    hasTouch: true,
    isMobile: true,
    deviceScaleFactor: 3,
  },
}

async function loaded(page: Page): Promise<void> {
  await page.goto('/')
  await expect(page.getByRole('textbox').first()).toBeVisible({ timeout: 60_000 })
  // The machine's answers settle (the Git chips, the account) before anything is measured.
  await page.waitForTimeout(1500)
}

async function measure(page: Page): Promise<Seen['facts']> {
  return {
    type: await page.evaluate(typeFacts),
    space: await page.evaluate(spaceFacts),
    surfaces: await page.evaluate(surfaceFacts, await page.evaluate(tokenColours)),
    controls: await page.evaluate(controlFacts),
    edges: await page.evaluate(edgeFacts),
    motion: await page.evaluate(motionFacts),
  }
}

async function variant(browser: Browser, name: string, seen: Seen[]): Promise<void> {
  const context = await browser.newContext({ ...VARIANTS[name], reducedMotion: 'reduce' })
  const page = await context.newPage()
  for (const scene of SCENES) {
    await loaded(page)
    try {
      await scene.go(page)
      await page.waitForTimeout(400)
    } catch (error) {
      seen.push({
        scene: scene.name,
        variant: name,
        facts: { failed: [{ k: 'not reached', at: String(error).slice(0, 120) }] },
      })
      continue
    }
    await page.screenshot({ path: join(OUT, `${scene.name.replace(/\s+/g, '-')}-${name}.png`) })
    seen.push({ scene: scene.name, variant: name, facts: await measure(page) })
  }
  await context.close()
}

test('the Web measured and pictured beside Desktop', async ({ browser }) => {
  test.setTimeout(15 * 60_000)
  mkdirSync(OUT, { recursive: true })
  const seen: Seen[] = []
  for (const name of Object.keys(VARIANTS)) await variant(browser, name, seen)
  const summary = writeReport(OUT, seen)
  writeBoard(OUT, SCENES, Object.keys(VARIANTS))
  process.stdout.write(`${summary}\n${OUT}/report.md\n${OUT}/board.html\n`)
  expect(seen.length).toBeGreaterThan(0)
})
