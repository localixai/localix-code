/**
 * The drawer's Projects page with an account of thousands (`places-parts.tsx`): a group shows its
 * first rows and counts the rest, and the field finds any of them by every word asked.
 */
import { expect, test } from 'bun:test'

import { PLACES_SHOWN, placesFound } from '../src/workspace/places-parts.tsx'

const projects = Array.from({ length: 10_000 }, (_, at) => ({
  name: `project-${at}`,
  path: `/work/${at % 2 === 0 ? 'web' : 'api'}/project-${at}`,
}))
const words = (row: { readonly name: string; readonly path: string }) => `${row.name} ${row.path}`

test('ten thousand projects: the first rows shown, the whole count told', () => {
  const found = placesFound(projects, '', words)
  expect(found.rows).toHaveLength(PLACES_SHOWN)
  expect(found.rows[0]?.name).toBe('project-0')
  expect(found.total).toBe(10_000)
})

test('the field finds one among them by its name, any case', () => {
  const found = placesFound(projects, 'PROJECT-9999', words)
  expect(found.rows.map((row) => row.name)).toEqual(['project-9999'])
  expect(found.total).toBe(1)
})

test('every word asked must be in a row: a name and a folder', () => {
  const found = placesFound(projects, 'api project-99', words)
  expect(found.rows.every((row) => row.path.includes('/api/'))).toBe(true)
  // project-99, -991…-999 and -9901…-9999, the odd ones being under api.
  expect(found.total).toBe(1 + 5 + 50)
})

test('nothing found is no rows and a count of none', () => {
  expect(placesFound(projects, 'nowhere', words)).toEqual({ rows: [], total: 0 })
})
