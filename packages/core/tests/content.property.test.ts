/**
 * Prompt content both ways (S11): every part a prompt sends as ACP blocks reads back from those
 * blocks, the daemon's echo of it, as the same part but for what only this window keeps (a
 * snippet's own label, an image's name: ACP has no field for them); only adjacent texts join, as
 * a chunked message's do. A snippet of a file's lines and a link to them stay apart.
 */
import { describe, expect, test } from 'bun:test'

import type { PromptPart } from '@localix-code/contracts'
import * as fc from 'fast-check'

import { blocksOf, mergeParts, partOf } from '../src/content.ts'
import { baseName } from '../src/uris.ts'
import { promptPart } from './support/parts.ts'

/** A part as the wire carries it: a snippet's label is its file and lines, an image unnamed. */
const carried = (part: PromptPart): PromptPart => {
  if (part.kind === 'image') return { ...part, name: null }
  if (part.kind !== 'snippet') return part
  const { start, end } = part.lines
  return { ...part, label: `${baseName(part.path)}:${start}-${end}` }
}

const merged = (parts: readonly PromptPart[]) =>
  parts.reduce<PromptPart[]>((all, part) => mergeParts(all, part), [])

const echoed = (parts: readonly PromptPart[]) =>
  merged(
    blocksOf(parts).flatMap((block) => partOf(JSON.parse(JSON.stringify(block)) as unknown) ?? []),
  )

describe('content', () => {
  test('partOf(blocksOf(parts)) is the parts as the wire carries them, texts joined', () => {
    fc.assert(
      fc.property(fc.array(promptPart, { maxLength: 8 }), (parts) => {
        expect(echoed(parts)).toEqual(merged(parts.map(carried)))
      }),
      { numRuns: 500 },
    )
  })

  test('a snippet is embedded with its range and type; a folder links its directory', () => {
    const blocks = blocksOf([
      {
        kind: 'snippet',
        path: '/w/a b.ts',
        lines: { start: 3, end: 9 },
        text: 'x',
        label: 'a b.ts:3-9',
      },
      { kind: 'folder', path: '/w/src' },
      { kind: 'context', source: 'changes', label: 'Changes in w', text: 'diff', ref: null },
    ])
    expect(blocks).toEqual([
      {
        type: 'resource',
        resource: { uri: 'file:///w/a%20b.ts#L3-L9', mimeType: 'text/x-typescript', text: 'x' },
      },
      { type: 'resource_link', name: 'src/', uri: 'file:///w/src/' },
      {
        type: 'resource',
        resource: {
          uri: 'localix-context:changes?label=Changes%20in%20w',
          mimeType: 'text/x-diff',
          text: 'diff',
        },
      },
    ])
  })

  test('no block carries a key of our own; an image is named by ACP’s uri', () => {
    const blocks = blocksOf([
      { kind: 'snippet', path: '/w/a.ts', lines: { start: 1, end: 2 }, text: 'x', label: 'run' },
      { kind: 'image', mime: 'image/png', data: 'AAAA', name: 'shot.png' },
    ])
    expect(blocks.every((block) => !('_meta' in block))).toBe(true)
    const image = { type: 'image', mimeType: 'image/png', data: 'AAAA', uri: 'file:///w/b%20c.png' }
    expect(partOf(image)).toEqual({
      kind: 'image',
      mime: 'image/png',
      data: 'AAAA',
      name: 'b c.png',
    })
  })

  test('a snippet and a text next to it are not joined', () => {
    const snippet: PromptPart = {
      kind: 'snippet',
      path: '/a.md',
      lines: { start: 1, end: 1 },
      text: 'b',
      label: 'a.md:1-1',
    }
    expect(mergeParts([{ kind: 'text', text: 'a' }], snippet)).toHaveLength(2)
  })
})
