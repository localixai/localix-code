/**
 * Random prompt parts for the content round trip: absolute paths whose segments hold the
 * characters a URI must escape (`#`, `?`, `%`, spaces), ranges, labels and context of every
 * source, images with and without a name.
 */
import type { PromptPart } from '@localix-code/contracts'
import { CONTEXT_SOURCES } from '@localix-code/contracts'
import * as fc from 'fast-check'

const segment = fc.stringMatching(/^[A-Za-z0-9 ._#?%&=-]{1,6}$/)
const path = fc.array(segment, { minLength: 1, maxLength: 4 }).map((parts) => `/${parts.join('/')}`)
const lines = fc
  .tuple(fc.integer({ min: 1, max: 900 }), fc.integer({ min: 0, max: 99 }))
  .map(([start, span]) => ({ start, end: start + span }))
const words = fc.string({ maxLength: 12 })

export const promptPart: fc.Arbitrary<PromptPart> = fc.oneof(
  words.map((text): PromptPart => ({ kind: 'text', text })),
  fc
    .record({ path, lines: fc.option(lines, { nil: null }) })
    .map((file): PromptPart => ({ kind: 'file', ...file })),
  path.map((at): PromptPart => ({ kind: 'folder', path: at })),
  fc
    .record({ path, lines, text: words, label: words })
    .map((snippet): PromptPart => ({ kind: 'snippet', ...snippet })),
  fc
    .record({
      source: fc.constantFrom(...CONTEXT_SOURCES),
      label: words,
      text: words,
      ref: fc.option(words, { nil: null }),
    })
    .map((context): PromptPart => ({ kind: 'context', ...context })),
  fc
    .record({
      mime: fc.constantFrom('image/png', 'image/jpeg'),
      data: fc.base64String({ maxLength: 16 }),
      name: fc.option(words, { nil: null }),
    })
    .map((image): PromptPart => ({ kind: 'image', ...image })),
)
