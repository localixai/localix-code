/**
 * A comment on a page's element as the composer gets it (TERM-136): one context binding, an
 * `element` ref, like a file's chip: the person's note in it, the element's evidence as it was
 * picked, the page as seen (its target, address, title and load). Nothing goes into the message's
 * words; two notes on one element stay two chips.
 */
import { describe, expect, test } from 'bun:test'

import type { ElementEvidence } from '@localix-code/contracts'
import { ELEMENT_LIMITS } from '@localix-code/contracts'

import { refKey } from '../src/composer/draft-parts.ts'
import { refFace } from '../src/composer/ref-face.ts'
import { commentRef } from '../src/web/page-comments.ts'

const element: ElementEvidence = {
  role: 'button',
  name: 'Save Changes',
  selector: '#profile-save',
  text: 'Save Changes',
  html: '<button id="profile-save">Save Changes</button>',
  box: { x: 40, y: 300, width: 120, height: 36 },
  viewport: { width: 900, height: 560 },
}
const picked = { element, url: 'http://localhost:5173/settings', title: 'Profile', epoch: 'e1' }

describe('a comment for the agent', () => {
  test('is one element chip: the note, the evidence and the page as seen', () => {
    const part = commentRef(picked, '  make it primary ', { page: 'p1', id: 'c1' })
    expect(part).toEqual({
      kind: 'ref',
      ref: {
        kind: 'element',
        id: 'c1',
        page: {
          target: { kind: 'internal', id: 'p1' },
          url: picked.url,
          label: 'Profile',
          epoch: 'e1',
        },
        note: 'make it primary',
        element,
        label: 'Save Changes',
      },
    })
  })

  test('names the chip by the role where the element has no name, the page by its address', () => {
    const part = commentRef({ ...picked, title: ' ', element: { ...element, name: '  ' } }, 'x', {
      page: 'p1',
      id: 'c2',
    })
    const ref = part.ref.kind === 'element' ? part.ref : null
    expect(ref?.label).toBe('button')
    expect(ref?.page.label).toBe(picked.url)
  })

  test('keeps the note to its bound, and two notes on one element apart', () => {
    const long = commentRef(picked, 'y'.repeat(ELEMENT_LIMITS.note * 2), { page: 'p1', id: 'a' })
    expect(long.ref.kind === 'element' ? long.ref.note.length : 0).toBe(ELEMENT_LIMITS.note)
    const other = commentRef(picked, 'z', { page: 'p1', id: 'b' })
    expect(refKey(long.ref)).not.toBe(refKey(other.ref))
  })

  test('reads as a chip by what was written, the element, its role and page on hover', () => {
    const face = refFace(commentRef(picked, 'make it primary', { page: 'p1', id: 'c1' }).ref)
    expect(face).toEqual({
      glyph: 'element',
      label: 'make it primary',
      suffix: '',
      title: `Save Changes: button on Profile\n${picked.url}\nmake it primary`,
      open: null,
    })
    const plain = { ...picked, element: { ...element, role: 'generic' } }
    expect(refFace(commentRef(plain, 'x', { page: 'p1', id: 'c3' }).ref).title).toStartWith(
      'Save Changes: An element on Profile',
    )
  })
})
