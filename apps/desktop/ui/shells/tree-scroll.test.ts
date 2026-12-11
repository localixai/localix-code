//! The side's tree of files keeps where it was scrolled and what was picked when the window says
//! for a moment that it shows no tree, or the Files view is hidden and shown again: a click that
//! opens a file must not throw the tree back to its top. And the entry the app picks (the file a
//! tab shows, its folders just opened) is picked and scrolled into sight.
import { expect, test } from 'bun:test'
import { one, open, source } from '../test-page'

/** One folder of a tree as the window tells it: its path, folders, and files with their pictures. */
interface Dir {
  p: string
  d: string[]
  f: [string, string][]
}
/** A tree as the window tells it (tree.rs): whole, or what changed, and the entry to pick. */
interface Told {
  k: string
  root: string
  name: string
  whole?: boolean
  open: string[]
  dirs: Dir[]
  pick?: string
}

/** What the side's tree scripts (src/browser/tree.js and its parts) put on its window. */
interface TreePage {
  FO(shown: boolean): void
  TR(told: Told | null): void
  Sessions(): void
  mountGit(): { project(): void; tell(): void; visible(): void; repaint(): void }
  mountSidebarViews(): () => void
}

async function side() {
  const { window, close } = open<TreePage>()
  const { document } = window
  document.documentElement.dataset.part = 'side'
  document.body.innerHTML =
    '<div id="fp"></div><div id="side-views"></div><div id="git-view"></div>' +
    '<div id="files-view"><div id="fhn"></div><button id="fhm"></button><div id="ft"><div id="fr"></div></div></div>'
  const posted: string[] = []
  window.ipc = { postMessage: (text) => posted.push(text) }
  window.mountGit = () => ({ project() {}, tell() {}, visible() {}, repaint() {} })
  window.mountSidebarViews = () => () => {}
  // Only what the strip's own script defines: the SVG namespace is the kit's, as on the page.
  const helpers =
    'const emptied = (words) => Object.assign(document.createElement("div"), { className: "empty", textContent: words });' +
    'const glyph = () => document.createElementNS("http://www.w3.org/2000/svg", "svg");'
  // The pages' kit after the strip's own helpers, as the strip has it: its strict directive is a
  // plain statement there, and the tree runs as it does on the page.
  const scripts = [
    'page/kit.js',
    'page/across.js',
    'page/reveal.js',
    'browser/tree.js',
    'browser/tree_rows.js',
    'browser/tree_keys.js',
    'browser/tree_carry.js',
  ]
  window.eval(helpers + (await Promise.all(scripts.map(source))).join('\n'))
  return { window, document, box: one(document, '#ft'), close }
}

const files = Array.from({ length: 200 }, (_, at): [string, string] => [`f${at}.rs`, 'rust'])
const whole: Told = {
  k: 'p1',
  root: '/p',
  name: 'p',
  whole: true,
  open: [''],
  dirs: [{ p: '', d: ['src'], f: files }],
}

test('the tree is scrolled and picked where it was after a moment with no tree, or hidden', async () => {
  const { window, box, close } = await side()
  try {
    window.FO(true)
    window.TR(whole)
    box.scrollTop = 1200
    window.TR(null)
    window.TR(whole)
    expect(box.scrollTop).toBe(1200)
    // The Files view hidden (Sessions) and shown again.
    window.Sessions()
    box.scrollTop = 0
    window.FO(true)
    expect(box.scrollTop).toBe(1200)
    // Another project's tree starts at its top, and each project's comes back where it was.
    window.TR(null)
    window.TR({ ...whole, k: 'p2' })
    expect(box.scrollTop).toBe(0)
    box.scrollTop = 240
    window.TR(null)
    window.TR(whole)
    expect(box.scrollTop).toBe(1200)
    window.TR(null)
    window.TR({ ...whole, k: 'p2' })
    expect(box.scrollTop).toBe(240)
  } finally {
    await close()
  }
})

test('the entry the app picks is picked and scrolled into sight as its folders come', async () => {
  const { window, document, box, close } = await side()
  try {
    Object.defineProperty(box, 'clientHeight', { value: 240 })
    window.FO(true)
    window.TR(whole)
    const deep = Array.from({ length: 40 }, (_, at): [string, string] => [`part${at}.ts`, 'ts'])
    window.TR({
      k: 'p1',
      root: '/p',
      name: 'p',
      open: ['', 'src', 'src/ui'],
      pick: 'src/ui/part30.ts',
      dirs: [
        { p: 'src', d: ['ui'], f: [] },
        { p: 'src/ui', d: [], f: deep },
      ],
    })
    await new Promise((done) => setTimeout(done, 200))
    // src, ui, then part0..part39: part30 is the 33rd row, 24 pt each.
    const row = one(document, `#${box.getAttribute('aria-activedescendant')}`)
    expect(row.getAttribute('title')).toBe('src/ui/part30.ts')
    expect(row.getAttribute('aria-selected')).toBe('true')
    // A place the app took the person to is lit a moment, as every one is (page/reveal.ts).
    expect(row.classList.contains('revealed')).toBe(true)
    const top = 32 * 24
    expect(box.scrollTop).toBeLessThanOrEqual(top)
    expect(box.scrollTop + 240).toBeGreaterThanOrEqual(top + 24)
  } finally {
    await close()
  }
})
