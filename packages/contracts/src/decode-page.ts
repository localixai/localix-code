/**
 * A page and an element of it as a chip names them (`ContextRef`'s `page` and `element`), decoded
 * at the edge like every other ref: a page's target is a page of the window or a Chrome tab, and
 * an element's evidence keeps to its limits (`ELEMENT_LIMITS`), so a page that lies about its
 * markup cannot grow a prompt.
 */
import type { ElementEvidence, PageTarget } from './context.ts'
import { ELEMENT_LIMITS } from './context.ts'
import type { Decoder } from './decode.ts'
import { fields, literal, number, orNull, string, tagged } from './decode.ts'

/** A string of at most `most` characters. */
export const within =
  (most: number): Decoder<string> =>
  (input) =>
    typeof input === 'string' && input.length <= most ? input : null

const target = tagged<'kind', PageTarget>('kind', {
  internal: fields({ kind: literal('internal'), id: string }),
  chrome: fields({ kind: literal('chrome'), tab: number }),
})

/** An `http:` or `https:` URL of bounded length; rejects other schemes such as `file:` or `javascript:`. */
const webUrl: Decoder<string> = (input) => {
  if (typeof input !== 'string' || input.length > 8192) return null
  try {
    const { protocol } = new URL(input)
    return protocol === 'http:' || protocol === 'https:' ? input : null
  } catch {
    return null
  }
}

/** A page as the person saw it (`PageSeen`), the fields a `page` ref and an element's page share. */
export const pageSeen = {
  target: orNull(target),
  url: webUrl,
  label: string,
  epoch: orNull(string),
}

const box = fields({ x: number, y: number, width: number, height: number })

export const evidence: Decoder<ElementEvidence> = fields({
  role: within(ELEMENT_LIMITS.name),
  name: within(ELEMENT_LIMITS.name),
  selector: orNull(within(ELEMENT_LIMITS.selector)),
  text: within(ELEMENT_LIMITS.text),
  html: within(ELEMENT_LIMITS.html),
  box,
  viewport: fields({ width: number, height: number }),
})
