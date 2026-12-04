/**
 * What a host has of its own: its actions in the chat's corner, drawn where the host gave them
 * and nothing where it gave none.
 */
import { describe, expect, test } from 'bun:test'
import { renderToStaticMarkup } from 'react-dom/server'

import { Corner, SlotsProvider } from '../src/slots.tsx'

describe('slots', () => {
  test('a host with no widget there gets nothing', () => {
    expect(renderToStaticMarkup(<Corner />)).toBe('')
  })

  test("the host's actions are drawn in the chat's corner, over every screen", () => {
    const html = renderToStaticMarkup(
      <SlotsProvider value={{ corner: <button type="button">New Chat</button> }}>
        <Corner />
      </SlotsProvider>,
    )
    expect(html).toBe('<div class="lx-corner"><button type="button">New Chat</button></div>')
  })
})
