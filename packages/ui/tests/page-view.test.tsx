/**
 * An HTML file opens drawn, as a browser shows the page, with its text a turn away: in a frame
 * that runs none of its scripts and reaches nothing of the app (a sandbox with no permissions),
 * from its own text, so the same file is the same page in the phone's sheet and in a tab.
 */
import { afterAll, afterEach, expect, test } from 'bun:test'
import { act } from 'react'
import type { Root } from 'react-dom/client'
import { createRoot } from 'react-dom/client'

import { FileText } from '../src/files/file-text.tsx'
import { framed, isPage } from '../src/files/page-view.tsx'
import { isDrawn } from '../src/editor/file-view.ts'
import { openPage } from './support/page.ts'

const page = openPage()
afterAll(async () => page.happyDOM.close())

let root: Root | null = null
afterEach(async () => {
  await act(async () => root?.unmount())
  root = null
  document.body.innerHTML = ''
})

async function draw(path: string, text: string, view: 'preview' | 'code') {
  const node = document.createElement('div')
  document.body.append(node)
  root = createRoot(node)
  await act(async () => root?.render(<FileText path={path} shown={{ text }} view={view} />))
  return node
}

const HTML = '<!doctype html><h1>Flows</h1><script>parent.document.title = "ran"</script>'

test('an html file is a page, drawn first, whatever its extension’s case', () => {
  expect(isPage('flows.html')).toBe(true)
  expect(isPage('docs/INDEX.HTM')).toBe(true)
  expect(isPage('notes.md')).toBe(false)
  expect(isPage('page.html.ts')).toBe(false)
  expect(isDrawn('flows.html')).toBe(true)
})

test('drawn, the page is a frame of its own text that may run nothing', async () => {
  const node = await draw('/tmp/flows.html', HTML, 'preview')
  const frame = node.querySelector('iframe')
  expect(frame).not.toBeNull()
  expect(frame?.getAttribute('srcdoc')).toBe(framed(HTML))
  // An empty sandbox: no scripts, no forms, no popups, no reach into the app or its origin.
  expect(frame?.getAttribute('sandbox')).toBe('')
  expect(frame?.getAttribute('title')).toBe('flows.html')
  expect(node.textContent).not.toContain('Flows')
})

test('turned to its text, the page is its code', async () => {
  const node = await draw('/tmp/flows.html', HTML, 'code')
  expect(node.querySelector('iframe')).toBeNull()
  expect(node.textContent).toContain('<h1>Flows</h1>')
})

test('a link pressed in the page leaves it in place: it would open a window, which may not open', () => {
  // After the doctype, so the page keeps the mode it asked for.
  expect(framed('<!DOCTYPE html><p>a</p>')).toBe('<!DOCTYPE html><base target="_blank"><p>a</p>')
  expect(framed('  <!doctype html>\n<p>a</p>')).toBe(
    '  <!doctype html><base target="_blank">\n<p>a</p>',
  )
  expect(framed('<h1>Report</h1>')).toBe('<base target="_blank"><h1>Report</h1>')
})
