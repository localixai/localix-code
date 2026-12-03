/**
 * What a host has of its own: a widget over the composer, drawn where the host gave one and
 * nothing where it gave none; the keys of its commands, the editor's unless the host says.
 */
import { describe, expect, test } from 'bun:test'
import { renderToStaticMarkup } from 'react-dom/server'

import { KEYBINDINGS } from '../src/lib/keycaps.ts'
import { Corner, OverComposer, SlotsProvider, useBindings } from '../src/slots.tsx'

/** The keys the host gives the editor's selection command, or `none`. */
const Keys = () => <i>{useBindings()['localix.addSelection']?.mac ?? 'none'}</i>

describe('slots', () => {
  test("the host's widget is drawn over the composer", () => {
    const html = renderToStaticMarkup(
      <SlotsProvider value={{ overComposer: <b className="pills">main</b> }}>
        <OverComposer />
      </SlotsProvider>,
    )
    expect(html).toBe('<b class="pills">main</b>')
  })

  test('a host with no widget there gets nothing', () => {
    expect(renderToStaticMarkup(<OverComposer />)).toBe('')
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

  test("a command's keys are the editor's unless the host gives its own", () => {
    expect(renderToStaticMarkup(<Keys />)).toBe(
      `<i>${KEYBINDINGS['localix.addSelection']?.mac}</i>`,
    )
    const none = renderToStaticMarkup(
      <SlotsProvider value={{ bindings: {} }}>
        <Keys />
      </SlotsProvider>,
    )
    expect(none).toBe('<i>none</i>')
  })
})
