//! The side's tree of files keeps where it was scrolled and what was picked when the window says
//! for a moment that it shows no tree, or the Files view is hidden and shown again: a click that
//! opens a file must not throw the tree back to its top.
import { expect, test } from 'bun:test'
import { Window } from 'happy-dom'

async function side() {
  const window = new Window({ settings: { disableJavaScriptEvaluation: false } })
  const { document } = window
  document.documentElement.dataset.part = 'side'
  document.body.innerHTML = '<div id="fp"></div><div id="side-views"></div><div id="git-view"></div>' +
    '<div id="files-view"><div id="fhn"></div><button id="fhm"></button><div id="ft"><div id="fr"></div></div></div>'
  const posted = []
  window.ipc = { postMessage: (text) => posted.push(text) }
  window.mountGit = () => ({ project() {}, tell() {}, visible() {}, repaint() {} })
  window.mountSidebarViews = () => () => {}
  const helpers = 'const SVG = "http://www.w3.org/2000/svg";' +
    'const emptied = (words) => Object.assign(document.createElement("div"), { className: "empty", textContent: words });' +
    'const glyph = () => document.createElementNS(SVG, "svg");'
  const tree = await Bun.file(new URL('../../../src/browser/tree.js', import.meta.url)).text()
  window.eval(helpers + tree)
  return { window, document, box: document.getElementById('ft') }
}

const files = Array.from({ length: 200 }, (_, at) => [`f${at}.rs`, 'rust'])
const whole = { k: 'p1', root: '/p', name: 'p', whole: true, open: [''], dirs: [{ p: '', d: ['src'], f: files }] }

test('the tree is scrolled and picked where it was after a moment with no tree, or hidden', async () => {
  const { window, box } = await side()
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
})
