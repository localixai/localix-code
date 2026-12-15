/** A page and a sheet share the folder browser. An unreadable path cannot be opened. */
import { expect, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { FolderWalk } from '../src/workspace/folder-walk.tsx'

const hit = async (name: string) => {
  const button = Array.from(document.querySelectorAll('button')).find(
    (each) => each.textContent === name,
  )
  expect(button).toBeDefined()
  await act(async () => button?.click())
}

test('walk down, reject an unreadable folder, return and open the current folder', async () => {
  const page = new Window()
  Object.assign(globalThis, {
    window: page,
    document: page.document,
    HTMLElement: page.HTMLElement,
    IS_REACT_ACT_ENVIRONMENT: true,
  })
  const root = createRoot(document.body)
  const top = { name: 'alpha', path: '/alpha' }
  const child = { name: 'src', path: '/alpha/src' }
  const picked: string[] = []
  const walk = (
    <FolderWalk
      start={top.path}
      steps={(path) => (path === top.path ? [top] : [top, child])}
      name={(path) => (path === top.path ? top.name : child.name)}
      choose={(path) => picked.push(path)}
      read={async (path) => {
        if (path === child.path) throw Error('denied')
        return [child]
      }}
    />
  )
  try {
    await act(async () => root.render(walk))
    expect(document.querySelector('[aria-modal]')).toBeNull()
    await hit('src')
    expect(document.body.textContent).toContain('could not be read')
    await hit('Open src')
    expect(picked).toEqual([])
    await hit('alpha')
    await hit('Open alpha')
    expect(picked).toEqual([top.path])
  } finally {
    await act(async () => root.unmount())
    await page.happyDOM.close()
  }
})

test("where it starts, the machine's recent projects come first, each opened with one press", async () => {
  const page = new Window()
  Object.assign(globalThis, {
    window: page,
    document: page.document,
    HTMLElement: page.HTMLElement,
    IS_REACT_ACT_ENVIRONMENT: true,
  })
  const root = createRoot(document.body)
  const home = { name: 'me', path: '/Users/me' }
  const work = { name: 'work', path: '/Users/me/work' }
  const picked: string[] = []
  const walk = (
    <FolderWalk
      start={home.path}
      collection={home.path}
      recent={[{ name: 'shop', path: '/Users/me/work/shop' }]}
      steps={(path) => (path === home.path ? [home] : [home, work])}
      name={(path) => (path === home.path ? home.name : work.name)}
      choose={(path) => picked.push(path)}
      read={async (path) => (path === home.path ? [work] : [])}
    />
  )
  try {
    await act(async () => root.render(walk))
    const labels = Array.from(document.querySelectorAll('h2')).map((each) => each.textContent)
    expect(labels).toEqual(['Recent Projects', 'Folders'])
    await hit('shop')
    expect(picked).toEqual(['/Users/me/work/shop'])
    await hit('work')
    expect(document.body.textContent).not.toContain('Recent Projects')
  } finally {
    await act(async () => root.unmount())
    await page.happyDOM.close()
  }
})
