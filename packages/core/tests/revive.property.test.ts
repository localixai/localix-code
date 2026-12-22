/**
 * A chat read again from an agent that keeps what the person said as text: every part a prompt
 * sends, flattened as each agent's adapter flattens it (links as `[@name](uri)` or a bare URI,
 * embedded texts as `<context ref>` blocks, after their link or after the whole message), and
 * given back in chunks of any size, reads as the parts it was sent as, as the wire carries them.
 */
import { describe, expect, test } from 'bun:test'

import type { PromptPart } from '@localix-code/contracts'
import * as fc from 'fast-check'

import { blocksOf, mergeParts } from '../src/content.ts'
import { baseName } from '../src/uris.ts'
import { revive } from '../src/revive.ts'
import { promptPart } from './support/parts.ts'

/** A block as the adapters read one: only the fields they use. */
interface Block {
  readonly type: string
  readonly text?: string
  readonly uri?: string
  readonly name?: string
  readonly resource?: { readonly uri: string; readonly text?: string }
}

const flat = (parts: readonly PromptPart[]): Block[] =>
  JSON.parse(JSON.stringify(blocksOf(parts))) as Block[]

/** A link as the adapters write one: named when the block names it, a file by its last segment. */
function linkText(name: string | null, uri: string): string {
  if (name) return `[@${name}](${uri})`
  if (uri.startsWith('file://')) return `[@${uri.slice(7).split('/').pop() ?? ''}](${uri})`
  return uri
}

const embedded = (uri: string, text: string) => `\n<context ref="${uri}">\n${text}\n</context>`

/** One adapter: links in place, every embedded text after the whole message. */
function afterAll(blocks: readonly Block[]): string[] {
  const content: string[] = []
  const context: string[] = []
  for (const { text, uri, resource } of blocks) {
    if (text !== undefined) content.push(text)
    if (uri !== undefined) content.push(linkText(null, uri))
    if (resource?.text !== undefined) {
      content.push(linkText(null, resource.uri))
      context.push(embedded(resource.uri, resource.text))
    }
  }
  return [...content, ...context]
}

/** The other: each embedded text right after its link, a link named as the block names it. */
function inPlace(blocks: readonly Block[]): string[] {
  return blocks.flatMap(({ text, uri, name, resource }): string[] => {
    if (text !== undefined) return [text]
    if (uri !== undefined) return [linkText(name ?? null, uri)]
    if (resource?.text !== undefined) {
      return [`${linkText(null, resource.uri)}${embedded(resource.uri, resource.text)}`]
    }
    return []
  })
}

/** A part as the wire carries it: a snippet's label is its file and lines. */
const carried = (part: PromptPart): PromptPart => {
  if (part.kind !== 'snippet') return part
  const { start, end } = part.lines
  return { ...part, label: `${baseName(part.path)}:${start}-${end}` }
}

const tidy = (parts: readonly PromptPart[]) =>
  parts
    .reduce<PromptPart[]>((all, part) => mergeParts(all, part), [])
    .filter((part) => part.kind !== 'text' || part.text !== '')

/** The texts given back as chunks cut anywhere, each read with what came before. */
function readBack(texts: readonly string[], cuts: readonly number[]): PromptPart[] {
  const whole = texts.join('')
  const at = [...new Set(cuts.map((cut) => cut % (whole.length + 1)))].toSorted((a, b) => a - b)
  let said: PromptPart[] = []
  let from = 0
  for (const cut of [...at, whole.length]) {
    said = tidy([...said, { kind: 'text', text: whole.slice(from, cut) }])
    from = cut
  }
  return revive(said)
}

// Plain words that do not themselves look like a link or a context block.
const plain = (part: PromptPart) =>
  part.kind !== 'image' && (part.kind !== 'text' || !/[[<]|localix-context:/.test(part.text))

const parts = fc.array(promptPart.filter(plain), { maxLength: 8 })

describe('revive', () => {
  for (const [name, flatten] of [
    ['embedded texts after the whole message', afterAll],
    ['embedded texts after their links', inPlace],
  ] as const) {
    test(`a message flattened with ${name} reads as its parts`, () => {
      fc.assert(
        fc.property(parts, fc.array(fc.nat(), { maxLength: 6 }), (sent, cuts) => {
          expect(readBack(flatten(flat(sent)), cuts)).toEqual(tidy(sent.map(carried)))
        }),
        { numRuns: 400 },
      )
    })
  }

  test('the page in the panel, as one agent gave it back, is its chip again', () => {
    const uri = 'localix-context:page?label=Localix%20Lab'
    const said = `а ты можешь управлять страницей?${uri}\n<context ref="${uri}">\nPage: Localix Lab\nAddress: https://github.com/localixai\n</context>`
    expect(revive([{ kind: 'text', text: said }])).toEqual([
      { kind: 'text', text: 'а ты можешь управлять страницей?' },
      {
        kind: 'context',
        source: 'page',
        label: 'Localix Lab',
        text: 'Page: Localix Lab\nAddress: https://github.com/localixai',
        ref: null,
      },
    ])
  })

  test('words that only look like a link stay words', () => {
    const said = 'see localix-context:page?label=x and [@a](https://example.org)'
    expect(revive([{ kind: 'text', text: said }])).toEqual([{ kind: 'text', text: said }])
  })
})
