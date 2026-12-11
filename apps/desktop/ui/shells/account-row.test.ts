//! The Localix Account's row at the side's foot, as the strip's page draws what the app tells it
//! (`AC(row)`): who is signed in and their menu, a sign-in waiting, Sign In; and what a press posts.
import { expect, test } from 'bun:test'
import { one, open, source } from '../test-page'

interface Row {
  state: string
  name?: string | null
  detail?: string | null
  picture?: string | null
  initial?: string | null
}
interface Entry {
  label?: string
  head?: string
  line?: true
  run?: () => void
}
interface AccountPage {
  AC(row: Row | null): void
  menus: Entry[][]
}

async function page() {
  const { window, close } = open<AccountPage>()
  const html = await source('browser/strip.html')
  const from = html.indexOf("// The Localix Account's row at the side's foot")
  const to = html.indexOf('if (document.documentElement.dataset.part === "side") {\n  const list')
  const block = html.slice(from, to)
  const posted: string[] = []
  window.ipc = { postMessage: (text) => posted.push(text) }
  const { document } = window
  document.documentElement.dataset.part = 'side'
  document.body.innerHTML = '<div id="acct" hidden><button type="button" id="acb"></button></div>'
  // The page's own glyphs, ring and system menu stand in: what the row asks of them is seen.
  window.eval(`
    window.menus = [];
    function glyph(name) { const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg"); svg.dataset.glyph = name; return svg }
    function ring() { return Object.assign(document.createElement("span"), { className: "ring" }) }
    function menuAbove(anchor, entries) { window.menus.push(entries.filter(Boolean)) }
    ${block}`)
  const button = one(document, '#acb')
  return { window, document, button, posted, close }
}

test('before localixd says, there is no row', async () => {
  const { window, document, close } = await page()
  try {
    window.AC(null)
    expect(one(document, '#acct').hidden).toBe(true)
  } finally {
    await close()
  }
})

test('signed in: the picture and the name, a press opening the menu above it', async () => {
  const { window, document, button, posted, close } = await page()
  try {
    window.AC({
      state: 'signedIn',
      name: 'Rustam',
      detail: 'person@example.com',
      picture: 'data:image/png;base64,AAAA',
      initial: 'R',
    })
    expect(one(document, '#acct').hidden).toBe(false)
    expect(one(button, '.an').textContent).toBe('Rustam')
    expect(one<HTMLImageElement>(button, '.av img').getAttribute('src')).toBe(
      'data:image/png;base64,AAAA',
    )
    expect(button.getAttribute('aria-haspopup')).toBe('menu')
    expect(button.getAttribute('aria-label')).toBe('Localix Account: Rustam, person@example.com')
    button.click()
    const menu = window.menus.at(-1) ?? []
    expect(menu.map((entry) => entry.label ?? entry.head ?? '-')).toEqual([
      'person@example.com',
      'Manage Account…',
      '-',
      'Sign Out',
    ])
    menu.at(-1)?.run?.()
    expect(posted).toEqual(['account signout'])
    // No picture kept: the initial in its place.
    window.AC({ state: 'signedIn', name: 'Rustam', initial: 'R' })
    expect(one(button, '.av').textContent).toBe('R')
  } finally {
    await close()
  }
})

test('signed out, a press signs in; a sign-in waiting offers its page and Cancel', async () => {
  const { window, button, posted, close } = await page()
  try {
    window.AC({ state: 'signedOut' })
    expect(button.textContent).toBe('Sign In')
    expect(button.hasAttribute('aria-haspopup')).toBe(false)
    button.click()
    expect(posted).toEqual(['account signin'])
    expect(window.menus).toEqual([])
    window.AC({ state: 'signingIn' })
    expect(button.textContent).toBe('Signing In…')
    button.click()
    const menu = window.menus.at(-1) ?? []
    expect(menu.map((entry) => entry.label)).toEqual(['Open Sign-In Page', 'Cancel Sign-In'])
    menu[1]?.run?.()
    expect(posted.at(-1)).toBe('account cancel')
    window.AC({ state: 'needsLogin' })
    expect(button.textContent).toBe('Sign In Again')
  } finally {
    await close()
  }
})
