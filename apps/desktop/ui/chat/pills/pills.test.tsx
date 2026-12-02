//! The pills as drawn over the composer: none where the folder is no repository, the branch and
//! the changes with their lines where it is, each named for assistive tools.
import { expect, test } from 'bun:test'
import { renderToStaticMarkup } from 'react-dom/server'
import { Pills } from './pills'
import { readGit } from './git-pills'

const git = readGit({ branch: 'main', head: '0123abc', branches: ['main', 'fix-tree'], added: 120, removed: 34 })
const draw = (count: number, of = git) =>
  renderToStaticMarkup(<Pills git={of} count={count} menu={() => {}} send={() => {}} />)

test('no repository, no pills', () => {
  expect(draw(3, null)).toBe('')
})

test('the branch opens a menu; the changes say their files and lines', () => {
  const html = draw(5)
  expect(html).toContain('aria-label="Project"')
  expect(html).toContain('aria-haspopup="menu"')
  expect(html).toContain('>main<')
  expect(html).toContain('aria-label="5 changed files, 120 lines added, 34 removed: show them in Git"')
  expect(html).toContain('+120')
  expect(html).toContain('−34')
})

test('with nothing changed, only the branch', () => {
  expect(draw(0).match(/<button/g)).toHaveLength(1)
})
