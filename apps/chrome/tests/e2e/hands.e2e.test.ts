/**
 * The agent's hands in a real Chrome, on the pages that are hard for them (`tests/site/`), as a
 * person's Chrome has them: with the tab in view, and with the person on another tab, where a page
 * draws nothing by itself. Every case is judged by what the page saw happen and by what the agent
 * was told. Run by `bun run --cwd apps/chrome test:e2e`, which builds the extension first.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'

import { Browser } from '../support/chrome.ts'
import type { HardCase } from '../support/hard-cases.ts'
import { FAR, FIELDS, LATE, POINTER } from '../support/hard-cases.ts'
import { FILES, INSIDE, OUTSIDE } from '../support/hard-cases-around.ts'
import { serveSite } from '../support/site.ts'

/** How long one case may take, on a laptop that is busy with other work too. */
const CASE_MS = 30_000

const GROUPS: Readonly<Record<string, readonly HardCase[]>> = {
  'answers that come late': LATE,
  'what is out of view': FAR,
  fields: FIELDS,
  'the pointer': POINTER,
  'frames and components': INSIDE,
  'files given': FILES,
  'dialogs, tabs and files': OUTSIDE,
}

let browser: Browser
const site = serveSite()

beforeAll(async () => {
  browser = await Browser.start()
}, CASE_MS)

afterAll(async () => {
  await browser.close()
  site.stop()
}, CASE_MS)

let callers = 0

async function run(hard: HardCase, behind: boolean): Promise<void> {
  const tab = await browser.openWindow(site.at(hard.page), behind)
  callers += 1
  const call = await browser.caller(`caller-${callers}`, tab)
  const said: string[] = []
  for (const step of hard.steps) {
    const input = JSON.parse(JSON.stringify(step).replaceAll('SITE', site.at('').slice(0, -1)))
    said.push((await call(input)).text)
  }
  try {
    if (hard.saw !== undefined) expect(await browser.saw(tab)).toMatchObject(hard.saw)
    for (const words of hard.first ?? []) expect(said[0]).toMatch(words)
    for (const words of hard.says ?? []) expect(said.at(-1)).toMatch(words)
  } catch (error) {
    throw new Error(`${String(error)}\n\nThe agent read:\n${said.join('\n\n>>>\n\n')}`, {
      cause: error,
    })
  } finally {
    await browser.closeWindowOf(tab)
  }
}

for (const [where, behind] of [
  ['in view', false],
  ['behind another tab', true],
] as const) {
  describe(where, () => {
    for (const [group, cases] of Object.entries(GROUPS)) {
      describe(group, () => {
        for (const hard of cases) test.concurrent(hard.what, () => run(hard, behind), CASE_MS)
      })
    }
  })
}
