/**
 * Prompt content both ways (S11): every part a prompt sends as ACP blocks reads back from those
 * blocks, the daemon's echo of it, as the same part; only adjacent texts join, as a chunked
 * message's do. A snippet of a file's lines and a link to them stay apart.
 */
import { describe, expect, test } from 'bun:test'

import type { PromptPart } from '@localix-acp/contracts'
import * as fc from 'fast-check'

import { blocksOf, mergeParts, partOf } from '../src/content.ts'
import { promptPart } from './support/parts.ts'

const merged = (parts: readonly PromptPart[]) =>
  parts.reduce<PromptPart[]>((all, part) => mergeParts(all, part), [])

const echoed = (parts: readonly PromptPart[]) =>
  merged(
    blocksOf(parts).flatMap((block) => partOf(JSON.parse(JSON.stringify(block)) as unknown) ?? []),
  )

describe('content', () => {
  test('partOf(blocksOf(parts)) is the parts, adjacent texts joined', () => {
    fc.assert(
      fc.property(fc.array(promptPart, { maxLength: 8 }), (parts) => {
        expect(echoed(parts)).toEqual(merged(parts))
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
