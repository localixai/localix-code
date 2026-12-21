/**
 * Each geometry check catches what it is for and lets pass what is meant (TERM-119, TERM-123):
 * parts made on purpose are laid into a frame, one faulty and one fine for each check, so a check
 * that went blind would fail here, not pass every frame of `geometry.e2e.test.ts` unseen. The
 * faulty parts are named `probe-*`, the fine ones `fine-*`.
 */
import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'

import { clippedText, overlappingControls, sticking } from './support/geometry.ts'
import { brokenWords, rowsDisagree, twoOwners } from './support/geometry-rows.ts'
import { browserIndent, crowded, cutLetters, offCentre } from './support/geometry-shape.ts'

/** A frame with the given parts laid in after its own. */
async function withParts(page: Page, html: string): Promise<void> {
  await page.goto('/?story=list&width=380&height=720')
  await page.locator('#root > *').first().waitFor()
  await page.evaluate((parts) => {
    document.getElementById('root')?.firstElementChild?.insertAdjacentHTML('beforeend', parts)
  }, html)
}

/** What a check found among the made parts: the faulty ones, never the fine ones. */
function among(found: readonly string[]): { probes: string[]; fine: string[] } {
  return {
    probes: found.filter((each) => each.includes('probe-')),
    fine: found.filter((each) => each.includes('fine-')),
  }
}

test('a part wider than its room is caught, one inside a scroller is not', async ({ page }) => {
  await withParts(
    page,
    '<div class="probe-wide" style="width:600px"></div>' +
      '<div class="fine-scroller" style="overflow-x:auto"><div class="fine-inside" style="width:900px"></div></div>',
  )
  const found = among(await page.evaluate(sticking, '#root'))
  expect(found.probes).toHaveLength(1)
  expect(found.fine).toEqual([])
})

test('text cut across or at its foot is caught; an ellipsis, a scroller and screen-reader words are not', async ({
  page,
}) => {
  await withParts(
    page,
    '<div class="probe-cut" style="width:40px;overflow:hidden;white-space:nowrap">cut words here</div>' +
      '<div class="probe-low" style="height:8px;overflow:hidden;text-overflow:ellipsis">Try Again</div>' +
      '<div class="fine-ellipsis" style="width:40px;overflow:hidden;white-space:nowrap;text-overflow:ellipsis">said words</div>' +
      '<span class="fine-sr" style="position:absolute;width:1px;height:1px;overflow:hidden">Done:</span>',
  )
  const found = among(await page.evaluate(clippedText, '#root'))
  expect(found.probes.toSorted()).toEqual([
    'div.probe-cut "cut words here"',
    'div.probe-low "Try Again"',
  ])
  expect(found.fine).toEqual([])
})

test('two crossed controls are caught; one scrolled out of sight, in an overlay or in a closed fold is not', async ({
  page,
}) => {
  await withParts(
    page,
    '<div style="position:relative;height:40px"><button class="probe-a" style="position:absolute;left:0;width:80px">A</button><button style="position:absolute;left:40px;width:80px">B</button></div>' +
      '<div style="height:20px;overflow:hidden"><div style="height:20px"></div><button class="fine-under" style="width:80px">under</button></div>' +
      '<button style="position:fixed;top:0;left:0;width:80px">Page</button>' +
      '<div style="position:fixed;top:0;left:0;z-index:5"><button style="width:80px">Overlay</button></div>' +
      '<details style="height:20px"><summary>More</summary><button style="width:80px;height:40px">Folded</button></details><button style="width:80px">Below</button>',
  )
  const crossed = await page.evaluate(overlappingControls, '#root')
  expect(crossed).toHaveLength(1)
  expect(crossed[0]).toContain('button "A" × button "B"')
})

test("letters a box cuts at their foot are caught; a fold's and a scroller's are not", async ({
  page,
}) => {
  await withParts(
    page,
    '<div class="probe-foot" style="overflow:hidden;font-size:14px;line-height:10px;height:10px">Try Again gyp</div>' +
      '<div class="fine-roomy" style="overflow:hidden;font-size:14px;line-height:20px">Fine words</div>' +
      '<div class="fine-fold" style="overflow:hidden;height:0">Folded away</div>' +
      '<div class="fine-scroll" style="overflow:auto;height:10px;line-height:20px">Scrolled</div>',
  )
  const found = among(await page.evaluate(cutLetters, '#root'))
  expect(found.probes).toHaveLength(1)
  expect(found.fine).toEqual([])
})

test("a control's content off its middle is caught; a centred glyph and centred words are not", async ({
  page,
}) => {
  const square = 'width:24px;height:24px;padding:0;border:0;display:flex'
  const glyph = '<span style="display:block;width:14px;height:14px;background:gray"></span>'
  await withParts(
    page,
    `<button class="probe-glyph" aria-label="Left" style="${square}">${glyph}</button>` +
      '<button class="probe-words" style="display:flex;align-items:flex-start;height:40px">Up</button>' +
      `<button class="fine-glyph" aria-label="Middle" style="${square};align-items:center;justify-content:center">${glyph}</button>` +
      '<button class="fine-words" style="display:flex;align-items:center;justify-content:center;height:40px">Middle</button>',
  )
  const found = among(await page.evaluate(offCentre, '#root'))
  expect(found.probes).toHaveLength(2)
  expect(found.fine).toEqual([])
})

test('a glyph touching its words is caught; one a step apart is not', async ({ page }) => {
  const mark = 'display:inline-block;width:14px;height:14px'
  await withParts(
    page,
    `<div><span class="lx-icon probe-touch" style="${mark}"></span><span>Touching</span></div>` +
      `<div><span class="lx-icon fine-apart" style="${mark};margin-right:8px"></span><span>Apart</span></div>`,
  )
  const found = among(await page.evaluate(crowded, '#root'))
  expect(found.probes).toHaveLength(1)
  expect(found.fine).toEqual([])
})

test('words a scroller hides are not beside a glyph; words it shows are', async ({ page }) => {
  const mark = 'display:inline-block;width:14px;height:14px'
  // A bar with a glyph, over a list scrolled so its first lines sit hidden behind the bar's row.
  const lines = Array.from({ length: 30 }, (_, at) => `<li>line ${at} of a long log</li>`).join('')
  await withParts(
    page,
    `<div style="display:flex;flex-direction:column;width:200px">` +
      `<div class="fine-bar"><span class="lx-icon" style="${mark}"></span></div>` +
      `<ol class="fine-scrolled" style="height:60px;overflow:auto;margin:0;padding:0">${lines}</ol>` +
      `</div>` +
      `<div><span class="lx-icon probe-near" style="${mark}"></span><span>Near</span></div>`,
  )
  await page.evaluate(() => {
    const list = document.querySelector('.fine-scrolled')
    if (list) list.scrollTop = list.scrollHeight
  })
  const found = among(await page.evaluate(crowded, '#root'))
  expect(found.probes).toHaveLength(1)
  expect(found.fine).toEqual([])
})

test('a short word broken over lines is caught; a long address and words wrapped apart are not', async ({
  page,
}) => {
  await withParts(
    page,
    '<div class="probe-squeezed" style="width:12px;overflow-wrap:anywhere">bash</div>' +
      '<div class="fine-address" style="width:80px;overflow-wrap:anywhere">https://example.com/a/very/long/path</div>' +
      '<div class="fine-words" style="width:60px">two words here</div>',
  )
  const found = among(await page.evaluate(brokenWords, '#root'))
  expect(found.probes).toHaveLength(1)
  expect(found.fine).toEqual([])
})

test('rows whose actions stand in different places are caught; names of different lengths are not', async ({
  page,
}) => {
  const wrap = 'display:flex;flex-wrap:wrap;width:200px'
  const grid = 'display:grid;grid-template-columns:1fr auto;width:200px'
  await withParts(
    page,
    `<ul class="probe-rows"><li style="${wrap}"><span style="width:180px">A long name</span><button>Act</button></li>` +
      `<li style="${wrap}"><span style="width:20px">N</span><button>Act</button></li></ul>` +
      `<ul class="fine-rows"><li style="${grid}"><span>A long name</span><button>Act</button></li>` +
      `<li style="${grid}"><span>N</span><button>Act</button></li></ul>`,
  )
  const found = among(await page.evaluate(rowsDisagree, '#root'))
  expect(found.probes.length).toBeGreaterThan(0)
  expect(found.fine).toEqual([])
})

test('two classes laying one element out their own ways are caught; a modifier on its owner is not', async ({
  page,
}) => {
  await withParts(
    page,
    '<style>.lx-probe-a{display:flex}.lx-probe-b{display:grid}.lx-probe-a.lx-probe-c{display:grid}.lx-probe-a-wide{display:grid}</style>' +
      '<div class="lx-probe-a lx-probe-b probe-two">two</div>' +
      '<div class="lx-probe-a lx-probe-c fine-modifier">modified</div>' +
      '<div class="lx-probe-a lx-probe-a-wide fine-variant">variant</div>',
  )
  const found = among(await page.evaluate(twoOwners, '#root'))
  expect(found.probes).toHaveLength(1)
  expect(found.fine).toEqual([])
})

test('a list drawn as rows left with the browser indent is caught; bullets and a reset list are not', async ({
  page,
}) => {
  await withParts(
    page,
    '<ul class="probe-indent"><li style="display:flex">Row</li></ul>' +
      '<ul class="fine-bullets"><li>Point</li></ul>' +
      '<ul class="fine-reset" style="padding:0;list-style:none"><li style="display:flex">Row</li></ul>',
  )
  const found = among(await page.evaluate(browserIndent, '#root'))
  expect(found.probes).toHaveLength(1)
  expect(found.fine).toEqual([])
})
