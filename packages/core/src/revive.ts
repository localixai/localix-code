/**
 * What the person said, read back from an agent that keeps it as text. An agent replaying a chat
 * gives the person's message as text blocks of its own making, not the blocks the prompt was
 * sent as: a link as `[@name](uri)`, a context's link as its bare `localix-context:` URI, and the
 * embedded text as `<context ref="uri">…</context>`, after its link or after all of the
 * message. Read from the message as said so far, those become the chips they were sent as again:
 * an embedded text at the place of its link, a link with no text as a file or a folder. What is
 * no such shape stays the person's text, word for word.
 */
import type { PromptPart } from '@localix-code/contracts'

import { mergeParts, partOf, plainOf } from './content.ts'

/** An embedded text, with the newline before it that the agent added. */
const EMBEDDED = /\n?<context ref="([^"]*)">\n([\s\S]*?)\n<\/context>/g

/** A link as `[@name](uri)`, to a file or a context. */
const NAMED = /\[@[^\]\n]*\]\(((?:file:\/\/|localix-context:)[^)\s]*)\)/g

type Token =
  | { readonly kind: 'text'; readonly text: string }
  | { readonly kind: 'link'; readonly uri: string; readonly bare: boolean; readonly said: string }
  | { readonly kind: 'embedded'; readonly at: number }

interface Embedded {
  readonly uri: string
  readonly text: string
  used: boolean
}

interface Found {
  readonly at: number
  readonly said: string
  readonly uri: string
  readonly bare: boolean
}

/**
 * The first link in `text` from `from`: a named one, or a bare URI of a context embedded in the
 * message. A bare URI runs into the words after it, so it is found by the URIs the message
 * embeds, the longest first, never read up to a guessed end.
 */
function nextLink(text: string, from: number, bare: readonly string[]): Found | null {
  NAMED.lastIndex = from
  const named = NAMED.exec(text)
  let best: Found | null = named
    ? { at: named.index, said: named[0], uri: named[1] ?? '', bare: false }
    : null
  for (const uri of bare) {
    const at = text.indexOf(uri, from)
    if (at >= 0 && (best === null || at < best.at)) best = { at, said: uri, uri, bare: true }
  }
  return best
}

function linksIn(text: string, bare: readonly string[], tokens: Token[]): void {
  let from = 0
  for (let found = nextLink(text, 0, bare); found; found = nextLink(text, from, bare)) {
    if (found.at > from) tokens.push({ kind: 'text', text: text.slice(from, found.at) })
    tokens.push({ kind: 'link', uri: found.uri, bare: found.bare, said: found.said })
    from = found.at + found.said.length
  }
  if (from < text.length) tokens.push({ kind: 'text', text: text.slice(from) })
}

/** The text as tokens in order, and each embedded text it holds. */
function tokensOf(text: string): { tokens: Token[]; embedded: Embedded[] } {
  const embedded: Embedded[] = []
  const between: string[] = []
  let from = 0
  for (const found of text.matchAll(EMBEDDED)) {
    between.push(text.slice(from, found.index))
    embedded.push({ uri: found[1] ?? '', text: found[2] ?? '', used: false })
    from = found.index + found[0].length
  }
  between.push(text.slice(from))
  const bare = [...new Set(embedded.map((item) => item.uri))]
    .filter((uri) => uri.startsWith('localix-context:'))
    .toSorted((a, b) => b.length - a.length)
  const tokens: Token[] = []
  between.forEach((piece, at) => {
    linksIn(piece, bare, tokens)
    if (at < embedded.length) tokens.push({ kind: 'embedded', at })
  })
  return { tokens, embedded }
}

const resource = (item: Embedded): PromptPart | null =>
  partOf({ type: 'resource', resource: { uri: item.uri, text: item.text } })

/** What each token stands for, once every link took its embedded text. */
type Reading = (
  token: Token,
  embedded: readonly Embedded[],
  atLink: ReadonlyMap<Token, PromptPart | null>,
) => PromptPart[]

const READ: { readonly [K in Token['kind']]: Reading } = {
  text: (token) => ('text' in token ? [{ kind: 'text', text: token.text }] : []),
  link: (token, _embedded, atLink) => {
    const part = atLink.get(token)
    const said = 'said' in token ? token.said : ''
    if (part === undefined) return [{ kind: 'text', text: said }]
    return part ? [part] : []
  },
  embedded: (token, embedded) => {
    const item = 'at' in token ? embedded[token.at] : undefined
    const part = item && !item.used ? resource(item) : null
    return part ? [part] : []
  },
}

/** The links of `tokens`, each with the part it stands for: its embedded text, or the link. */
function linkParts(tokens: readonly Token[], embedded: Embedded[]): Map<Token, PromptPart | null> {
  const take = (uri: string): Embedded | null => {
    const item = embedded.find((each) => !each.used && each.uri === uri) ?? null
    if (item) item.used = true
    return item
  }
  const atLink = new Map<Token, PromptPart | null>()
  for (const token of tokens) {
    if (!('uri' in token)) continue
    const item = take(token.uri)
    if (item) atLink.set(token, resource(item))
    else if (!token.bare) atLink.set(token, partOf({ type: 'resource_link', uri: token.uri }))
  }
  return atLink
}

/** One text of the message as the parts it stands for. */
function revivedText(text: string): PromptPart[] {
  const { tokens, embedded } = tokensOf(text)
  // The links first, so an embedded text goes where its link was, wherever it came after.
  const atLink = linkParts(tokens, embedded)
  return tokens.flatMap((token) => READ[token.kind](token, embedded, atLink))
}

/** The message's parts with each text read for the chips it stands for; texts joined. */
export function revive(parts: readonly PromptPart[]): PromptPart[] {
  const read = parts.flatMap((part) => {
    const text = plainOf(part)
    return text === null ? [part] : revivedText(text)
  })
  return read
    .reduce<PromptPart[]>((all, part) => mergeParts(all, part), [])
    .filter((part) => plainOf(part) !== '')
}
