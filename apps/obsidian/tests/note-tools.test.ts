/**
 * The agent's tools over a small index of notes: how a note is linked, what a tag or a property
 * finds, and a rename, each as the agent reads it, a wrong ask included.
 */
import { describe, expect, test } from 'bun:test'

import type { NoteIndex } from '../src/plugin/note-tools.ts'
import { callTool, toolInfos } from '../src/plugin/note-tools.ts'

function vault() {
  const renamed: string[] = []
  const index: NoteIndex = {
    find: (name) => (['Plan', 'Plan.md'].includes(name) ? 'Plan.md' : null),
    links: () => ({ to: ['Ana.md'], from: [], missing: ['Budget'] }),
    notes: () => [
      { path: 'Plan.md', tags: ['#Work/plan'], properties: { Status: ['active', 'late'] } },
      { path: 'Ana.md', tags: ['#workshop'], properties: { status: 'away' } },
    ],
    rename: async (from, to) => void renamed.push(`${from} > ${to}`),
  }
  return { index, renamed }
}

const said = async (name: string, input: Record<string, unknown>) =>
  (await callTool(vault().index, name, input)).text

describe('the notes’ tools', () => {
  test('each is told with its input, and one that changes a note is not read only', () => {
    const tools = toolInfos()
    expect(tools.map(({ name }) => name)).toEqual(['note_links', 'find_notes', 'rename_note'])
    expect(tools.find(({ name }) => name === 'rename_note')?.annotations).toBeUndefined()
  })

  test('a note’s links go both ways, with the names no note has', async () => {
    expect(await said('note_links', { note: '[[Plan]]' })).toBe(
      'Plan.md\n\nLinks to:\n- Ana.md\n\nLinked from: none\n\nNot written yet:\n- Budget',
    )
  })

  test('a tag finds the tags under it and not one that only starts alike', async () => {
    expect(await said('find_notes', { tag: 'work' })).toBe('1 found:\n- Plan.md')
    expect(await said('find_notes', { tag: '#workshop' })).toBe('1 found:\n- Ana.md')
  })

  test('a property is found by its name, or by one of its values', async () => {
    expect(await said('find_notes', { property: 'status' })).toBe('2 found:\n- Plan.md\n- Ana.md')
    expect(await said('find_notes', { property: 'status', value: 'Late' })).toBe(
      '1 found:\n- Plan.md',
    )
    expect(await said('find_notes', { tag: 'work', property: 'status', value: 'away' })).toBe(
      '0 found: none',
    )
  })

  test('a rename keeps to the vault and gives a note its extension', async () => {
    const { index, renamed } = vault()
    await callTool(index, 'rename_note', { note: 'Plan', to: 'Projects/Plan 2027' })
    expect(renamed).toEqual(['Plan.md > Projects/Plan 2027.md'])
    for (const to of ['/etc/passwd', '../out.md', 'a/../../b.md'])
      expect(callTool(index, 'rename_note', { note: 'Plan', to })).rejects.toThrow('in the vault')
    expect(renamed).toHaveLength(1)
  })

  test('a dot in a new name is no extension, and a file keeps the one it has', async () => {
    const { index, renamed } = vault()
    const files = ['Plan.md', 'a.png', 'LICENSE']
    const named = { ...index, find: (name: string) => files.find((file) => file === name) ?? null }
    for (const [note, to] of [
      ['Plan.md', 'Release 1.2'],
      ['Plan.md', 'Diary/Meeting 24.12'],
      ['Plan.md', 'Plan B.MD'],
      ['a.png', 'b'],
      ['a.png', 'c.png'],
      ['LICENSE', 'v1.2/COPYING'],
    ])
      await callTool(named, 'rename_note', { note, to })
    expect(renamed).toEqual([
      'Plan.md > Release 1.2.md',
      'Plan.md > Diary/Meeting 24.12.md',
      'Plan.md > Plan B.MD',
      'a.png > b.png',
      'a.png > c.png',
      'LICENSE > v1.2/COPYING',
    ])
  })

  test('a wrong ask is said to the agent', async () => {
    const { index } = vault()
    expect(callTool(index, 'note_links', { note: 'Nope' })).rejects.toThrow('no note Nope')
    expect(callTool(index, 'find_notes', {})).rejects.toThrow('`tag` or `property`')
    expect(await callTool(index, 'constructor', {})).toEqual({
      text: 'constructor is not a tool here',
      isError: true,
    })
  })
})
