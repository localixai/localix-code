//! Sidebar modes are real tabs, and the Git view never reads a checkout before it is opened.
import { expect, test } from 'bun:test'
import { Window } from 'happy-dom'

test('sidebar tabs preserve focus, and Git ignores replies for another project', async () => {
  const window = new Window({ settings: { disableJavaScriptEvaluation: false } })
  try {
    const asset = (name) => Bun.file(new URL(`../../../src/browser/${name}`, import.meta.url)).text()
    const [bundle, page] = await Promise.all([asset('strip.bundle.js'), asset('strip.html')])
    window.eval(bundle)
    const { document } = window
    const style = document.createElement('style')
    style.textContent = page.split('<style>')[1].split('</style>')[0]
    document.head.append(style)
    const tabs = document.createElement('div')
    tabs.id = 'side-views'
    const body = document.createElement('div')
    document.body.append(tabs, body)
    let reads = 0
    const opened = []
    const git = window.mountGit(body, () => reads++, (path) => opened.push(path), (name) => `#fi-${name}`)
    git.project('a')
    expect(reads).toBe(0)
    const choose = (view) => {
      show(view)
      git.visible(view === 'git')
    }
    const show = window.mountSidebarViews(tabs, choose)
    const [sessions, files, checkout] = tabs.querySelectorAll('[role=tab]')
    expect(window.getComputedStyle(sessions.querySelector('span')).cursor).toBe('default')
    expect(window.getComputedStyle(sessions.querySelector('span')).userSelect).toBe('none')
    expect([sessions.tabIndex, files.tabIndex, checkout.tabIndex]).toEqual([0, -1, -1])
    sessions.focus()
    const press = (node, key) => node.dispatchEvent(new window.KeyboardEvent('keydown', { key, bubbles: true }))
    press(sessions, 'ArrowRight')
    expect(document.activeElement).toBe(files)
    expect(files.getAttribute('aria-selected')).toBe('true')
    press(files, 'End')
    expect(document.activeElement).toBe(checkout)
    expect(reads).toBe(1)
    git.tell('somewhere-else', { branch: 'wrong', changed: 0, entries: [] })
    expect(body.textContent).toContain('Reading Git Status')
    git.tell('a', { branch: 'main', changed: 1, entries: [{ path: 'src/ui/<img>', code: 'M', picture: 'file' }] })
    expect(body.textContent).toContain('<img>')
    expect(body.querySelector('img')).toBeNull()
    expect(body.querySelector('ul').getAttribute('aria-label')).toBe('1 changed entry')
    const folder = body.querySelector('.git-folder')
    expect(folder.textContent).toBe('src/ui')
    expect(folder.querySelector('use').getAttribute('href')).toBe('#fi-folder-open')
    folder.click()
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(folder.getAttribute('aria-expanded')).toBe('false')
    expect(folder.querySelector('use').getAttribute('href')).toBe('#fi-folder')
    expect(body.textContent).not.toContain('<img>')
    folder.click()
    await new Promise((resolve) => setTimeout(resolve, 0))
    const changed = body.querySelector('.git-file')
    expect(changed.getAttribute('aria-label')).toContain('Modified')
    expect(changed.querySelector('use').getAttribute('href')).toBe('#fi-file')
    changed.click()
    expect(opened).toEqual(['src/ui/<img>'])
    press(checkout, 'Home')
    expect(document.activeElement).toBe(sessions)
    expect(sessions.getAttribute('aria-selected')).toBe('true')
    expect(reads).toBe(1)
  } finally {
    await window.happyDOM.close()
  }
})
