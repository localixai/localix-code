//! Sidebar modes are real tabs; the Git view reads when seen, keeps one Tab stop in its tree, and posts what the person asks.
import { expect, test } from 'bun:test'
import { all, between, one, open, source, sure } from '../test-page'
import type { Entry, State, Status } from '@localix-code/view/git'
import type { mountGit } from './git-status'
import type { mountSidebarViews } from './sidebar-views'

/** What the strip's page puts on its window: the Git view, the side's tabs, a menu's pick. */
interface StripPage {
  mountGit: typeof mountGit
  mountSidebarViews: typeof mountSidebarViews
  chosen(index: number): void
}
/** A row of a system menu, as a page posts it. */
interface MenuRow {
  label?: string
  detail?: string
  marked?: boolean
}

const entry = (path: string, status: Status, extra: Partial<Entry> = {}): Entry => ({
  path,
  from: null,
  status,
  picture: 'rust',
  added: 2,
  removed: 1,
  ...extra,
})
const state = (seq: number, extra: Partial<State> = {}): State => ({
  seq,
  repo: 'ok',
  branch: 'feature/x',
  head: 'abc1234',
  detached: false,
  upstream: 'origin/feature/x',
  ahead: 1,
  behind: 0,
  remote: true,
  operation: null,
  lastCommit: { summary: 'Last', pushed: true },
  branches: [
    { name: 'main', current: false },
    { name: 'feature/x', current: true },
  ],
  conflicts: [],
  staged: [entry('src/ui/a.rs', 'M')],
  changes: [entry('src/ui/a.rs', 'M'), entry('notes.md', 'U')],
  more: 0,
  busy: null,
  error: null,
  ...extra,
})

const settle = () => new Promise((resolve) => setTimeout(resolve, 0))

async function page() {
  const { window, close } = open<StripPage>()
  const asset = (name: string) => source(`browser/${name}`)
  const [bundle, html, sheet, across] = await Promise.all([
    asset('strip.bundle.js'),
    asset('strip.html'),
    asset('tree.css'),
    source('page/across.js'),
  ])
  const posted: string[] = []
  window.ipc = { postMessage: (text) => posted.push(text) }
  // The pages' sideways row, which the strip's script holds beside the bundle.
  window.eval(across)
  window.eval(bundle)
  const { document } = window
  const style = document.createElement('style')
  style.textContent = between(html, 'style') + sheet
  document.head.append(style)
  // A key, then a turn for what React schedules after it.
  const press = async (node: Element, key: string, more: KeyboardEventInit = {}) => {
    node.dispatchEvent(new window.KeyboardEvent('keydown', { key, bubbles: true, ...more }))
    await settle()
  }
  // What the page posted last.
  const last = () => sure(posted.at(-1), 'a post')
  // The row the tree's keyboard is on.
  const picked = (tree: Element) =>
    one(document, `#${sure(tree.getAttribute('aria-activedescendant'), 'a pick')}`)
  return { window, document, posted, press, last, picked, close }
}

test('sidebar tabs keep one keyboard stop, and Git reads only once it is seen', async () => {
  const { window, document, posted, press, close } = await page()
  try {
    const tabs = document.createElement('div')
    const body = document.createElement('div')
    document.body.append(tabs, body)
    const git = window.mountGit(body, (name) => `#fi-${name}`)
    const show = window.mountSidebarViews(tabs, (view) => {
      show(view)
      git.visible(view === 'git')
    })
    const [sessions, files, checkout] = all(tabs, '[role=tab]')
    if (!sessions || !files || !checkout) throw new Error('three tabs')
    expect(window.getComputedStyle(one(sessions, 'span')).cursor).toBe('default')
    expect([sessions.tabIndex, files.tabIndex, checkout.tabIndex]).toEqual([0, -1, -1])
    expect(posted).toEqual([])
    sessions.focus()
    await press(sessions, 'ArrowRight')
    expect(document.activeElement).toBe(files)
    await press(files, 'End')
    expect(document.activeElement).toBe(checkout)
    expect(posted).toEqual(['git refresh'])
    // Until the first read answers the panel is empty: no line that would flicker away.
    expect(body.textContent).toBe('')
    // Any reply ends the first read, whatever project it is of.
    git.tell('a', null)
    expect(body.querySelector('.empty')?.textContent).toBe('No Project Open')
    git.tell('a', state(1, { repo: 'none' }))
    expect(body.querySelector('.empty')?.textContent).toBe('No Git Repository')
    one(body, '.git-init').click()
    expect(posted.at(-1)).toBe('git do {"op":"init"}')
    await press(checkout, 'Home')
    expect(document.activeElement).toBe(sessions)
    expect(posted.at(-1)).toBe('git hidden')
  } finally {
    await close()
  }
})

test('the changes are one tree with one Tab stop, grouped, with keys that post the operations', async () => {
  const { window, document, posted, press, picked: pickedIn, close } = await page()
  try {
    const body = document.createElement('div')
    document.body.append(body)
    const git = window.mountGit(body, (name) => `#fi-${name}`)
    git.visible(true)
    git.tell('p', state(5))
    const tree = one(body, '[role=tree]')
    expect(tree.tabIndex).toBe(0)
    expect([...body.querySelectorAll('[tabindex="0"]')]).toEqual([tree])
    const items = () => all(tree, '[role=treeitem]')
    expect(
      items().map((row) => [row.getAttribute('aria-level'), row.getAttribute('aria-label')]),
    ).toEqual([
      ['1', 'Staged Changes, 1 file'],
      ['2', 'src/ui, folder, 1 file, staged'],
      ['3', 'src/ui/a.rs, Modified, staged'],
      ['1', 'Changes, 2 files'],
      ['2', 'src/ui, folder, 1 file, not staged'],
      ['3', 'src/ui/a.rs, Modified, not staged'],
      ['2', 'notes.md, Untracked, not staged'],
    ])
    expect(
      items().every((row) => all(row, 'button').every((button) => button.tabIndex === -1)),
    ).toBe(true)
    tree.focus()
    await settle()
    const picked = () => pickedIn(tree)
    expect(picked().getAttribute('aria-label')).toBe('Staged Changes, 1 file')
    await press(tree, 'End')
    expect(picked().getAttribute('aria-label')).toBe('notes.md, Untracked, not staged')
    await press(tree, ' ')
    expect(posted.at(-1)).toBe('git do {"op":"stage","paths":["notes.md"]}')
    await press(tree, 'Backspace')
    expect(posted.at(-1)).toBe('git do {"op":"stage","paths":["notes.md"]}')
    // An operation unanswered keeps the others off; the next state, whatever it holds, ends it.
    git.tell('p', state(6))
    await press(tree, 'Backspace')
    expect(posted.at(-1)).toBe('git do {"op":"discard","paths":["notes.md"]}')
    git.tell('p', state(7))
    await press(tree, 'ArrowUp')
    await press(tree, 'ArrowUp')
    expect(picked().getAttribute('aria-label')).toBe('src/ui, folder, 1 file, not staged')
    await press(tree, 'ArrowLeft')
    expect(picked().getAttribute('aria-expanded')).toBe('false')
    expect(items()).toHaveLength(6)
    await press(tree, 'ArrowRight')
    await press(tree, 'ArrowRight')
    expect(picked().getAttribute('aria-label')).toBe('src/ui/a.rs, Modified, not staged')
    await press(tree, 'Enter')
    expect(posted.at(-1)).toBe('git diff "src/ui/a.rs"')
    await press(tree, 'ArrowLeft')
    expect(picked().getAttribute('aria-label')).toBe('src/ui, folder, 1 file, not staged')
    await press(tree, 'Home')
    git.tell('p', state(8))
    await press(tree, ' ')
    expect(posted.at(-1)).toBe('git do {"op":"unstage-all"}')
    // A state older than the one shown is dropped; the pick and the folds stay across states.
    git.tell('p', state(4, { staged: [], changes: [] }))
    expect(items()).toHaveLength(7)
    git.tell('p', state(9, { staged: [] }))
    expect(items().map((row) => row.getAttribute('aria-level'))).toEqual(['1', '2', '3', '2'])
    expect(picked().getAttribute('aria-label')).toBe('Changes, 2 files')
  } finally {
    await close()
  }
})

test("the message commits with the keyboard, empties after HEAD moves, and the menus are the system's", async () => {
  const { window, document, posted, press, last, close } = await page()
  try {
    const body = document.createElement('div')
    document.body.append(body)
    const git = window.mountGit(body, () => null)
    git.visible(true)
    git.tell('p', state(1))
    const field = one<HTMLTextAreaElement>(body, 'textarea')
    const button = one<HTMLButtonElement>(body, '.git-commit')
    // The field, and the button under it. The branch is the band's, right above.
    expect(field.getAttribute('placeholder')).toBe('Message (⌘↩ to commit)')
    expect(button.parentElement).toBe(field.closest('.git-compose'))
    expect(button.disabled).toBe(true)
    expect(button.getAttribute('title')).toBe('Write a message to commit')
    const setter = sure(
      Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value')?.set,
      'the value setter',
    )
    setter.call(field, 'Fix the thing')
    field.dispatchEvent(new window.Event('input', { bubbles: true }))
    expect(button.disabled).toBe(false)
    expect(button.className).toContain('go')
    await press(field, 'Enter', { metaKey: true })
    expect(posted.at(-1)).toBe(
      'git do {"op":"commit","message":"Fix the thing","amend":false,"tracked":false}',
    )
    git.tell('p', state(2, { busy: 'commit' }))
    expect(button.textContent).toBe('Committing…')
    git.tell('p', state(3, { head: 'def5678', staged: [] }))
    await settle()
    expect(field.value).toBe('')
    expect(button.textContent).toBe('Commit Tracked')
    git.tell('p', state(4, { staged: [], changes: [entry('new.md', 'U')] }))
    expect(button.getAttribute('title')).toBe('Nothing to commit')
    one(body, '.git-branch').click()
    const [x, y, ...items] = last().slice(2).split(' ')
    expect(last().startsWith('m ')).toBe(true)
    expect((JSON.parse(items.join(' ')) as MenuRow[]).map((item) => item.label ?? '-')).toEqual([
      'main',
      'feature/x',
      '-',
      'New Branch…',
    ])
    window.chosen(0)
    expect(posted.at(-1)).toBe('git do {"op":"checkout","branch":"main"}')
    expect([x, y].every((n) => !Number.isNaN(Number(n)))).toBe(true)
  } finally {
    await close()
  }
})

test('a project of several repositories shows one, picked from the system menu and kept', async () => {
  const { window, document, posted, press, last, close } = await page()
  try {
    const body = document.createElement('div')
    document.body.append(body)
    const git = window.mountGit(body, (name) => `#fi-${name}`)
    const repos = [
      { folder: '', name: 'workspace', branch: 'main', changes: 0 },
      { folder: 'api', name: 'api', branch: 'feature/x', changes: 3 },
      { folder: 'web', name: 'web', branch: null, changes: 1 },
    ]
    git.project('p')
    git.visible(true)
    expect(posted.at(-1)).toBe('git refresh')
    git.tell('p', state(5, { repos, at: 'api' }))
    const picker = one(body, '.git-branch-row .git-repo')
    expect(picker.textContent).toBe('api')
    expect(picker.getAttribute('aria-haspopup')).toBe('menu')
    expect(picker.getAttribute('aria-label')).toBe('Repository api, 1 other with changes')
    picker.click()
    const [, , , items] = sure(last().match(/^m (\S+) (\S+) (.*)$/), 'a menu')
    expect(
      (JSON.parse(sure(items, 'its items')) as MenuRow[]).map((item) => [
        item.label,
        item.detail,
        item.marked,
      ]),
    ).toEqual([
      ['workspace', 'main', false],
      ['api', 'feature/x · 3 Changes', true],
      ['web', 'Detached · 1 Change', false],
    ])
    window.chosen(2)
    expect(posted.at(-1)).toBe('git repo "web"')
    // The new repository's states count from one: they are shown all the same.
    git.tell('p', state(1, { repos, at: 'web' }))
    expect(one(body, '.git-repo').textContent).toBe('web')
    // A path of the repository shown is told as the project names it.
    const tree = one(body, '[role=tree]')
    tree.focus()
    await settle()
    await press(tree, 'End')
    await press(tree, 'Enter')
    expect(posted.at(-1)).toBe('git diff "web/notes.md"')
    git.visible(false)
    git.visible(true)
    expect(posted.at(-1)).toBe('git refresh "web"')
    // One repository: no picker.
    git.tell('p', state(2, { repos: repos.slice(0, 1), at: '' }))
    expect(body.querySelector('.git-repo')).toBe(null)
  } finally {
    await close()
  }
})

test('a narrow side scrolls the branch row sideways: the names whole, the sync and More in place', async () => {
  const { window, document, close } = await page()
  try {
    const body = document.createElement('div')
    document.body.append(body)
    const git = window.mountGit(body, (name) => `#fi-${name}`)
    const repos = [
      { folder: '', name: 'localix-workspace', branch: 'main', changes: 0 },
      { folder: 'code', name: 'localix-code', branch: 'feature/narrow-sidebar', changes: 2 },
    ]
    git.project('p')
    git.visible(true)
    git.tell('p', state(1, { repos, at: 'code', branch: 'feature/narrow-sidebar' }))
    const row = one(body, '.git-branch-row')
    // The repository and the branch are the pages' one sideways row (`across`): no bar of its
    // own, an edge with more past it fades, a wheel turned up and down moves it.
    const names = one(row, '.git-names')
    expect(names.classList.contains('across')).toBe(true)
    expect(all(names, ':scope > button').map((item) => item.className)).toEqual([
      'btn plain git-repo',
      'btn plain git-branch',
    ])
    expect(one(names, '.git-repo-name').textContent).toBe('localix-code')
    expect(one(names, '.git-branch-name').textContent).toBe('feature/narrow-sidebar')
    // Neither name is cut, and neither gives up its width: the row scrolls instead.
    for (const name of all(names, '.git-repo-name, .git-branch-name'))
      expect(window.getComputedStyle(name).textOverflow).not.toBe('ellipsis')
    for (const item of all(names, ':scope > button'))
      expect(window.getComputedStyle(item).flexShrink).toBe('0')
    // The sync and More stay at the row's end, out of what scrolls.
    expect(all(row, ':scope > button').map((item) => item.className)).toEqual([
      'btn plain git-sync',
      'btn plain ico git-more',
    ])
  } finally {
    await close()
  }
})
