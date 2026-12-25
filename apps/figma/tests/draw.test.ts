/**
 * A drawing that Figma refuses leaves nothing of itself in the file, wherever it was refused, and
 * what a component's instance holds is no place to draw into but for its slots, said before anything
 * is made.
 */
import { expect, test } from 'bun:test'

import { draw, FakeInstance, FakeNode, FakeSlot, fakeFigma, holding } from './support/figma.ts'

const frame = (...children: object[]) => ({ kind: 'frame', look: {}, children })

test('a drawing goes into the frame it is for', async () => {
  const { page, made } = fakeFigma()
  const card = made(new FakeNode('FRAME'))
  await draw([frame(frame())], card)
  expect(page.children).toEqual([card])
  expect(card.children.map(({ children }) => children.length)).toEqual([1])
})

test('a layer its parent takes not is off the page again', async () => {
  const { page, made } = fakeFigma()
  const instance = made(new FakeInstance())
  expect(draw([frame()], instance)).rejects.toThrow('Cannot move node')
  await Bun.sleep(0)
  expect(page.children).toEqual([instance])
})

test('an instance and all inside it take no layers, and are said to; a frame beside does', async () => {
  const { made } = fakeFigma()
  const instance = made(new FakeInstance())
  const inside = new FakeNode('FRAME')
  const deep = new FakeNode('FRAME')
  instance.insertChild(0, inside)
  inside.insertChild(0, deep)
  for (const node of [instance, inside, deep])
    expect(holding(node)).rejects.toThrow('an instance takes no layers')
  const beside = made(new FakeNode('FRAME'))
  expect(await holding(beside)).toBe(beside)
})

test("an instance's slot takes layers, as does a frame in it; an instance put in it does not", async () => {
  const { made } = fakeFigma()
  const instance = made(new FakeInstance())
  const slot = new FakeSlot()
  const inside = new FakeNode('FRAME')
  const nested = new FakeInstance()
  instance.insertChild(0, slot)
  slot.insertChild(0, inside)
  slot.insertChild(1, nested)
  for (const node of [slot, inside]) expect(await holding(node)).toBe(node)
  expect(holding(nested)).rejects.toThrow('an instance takes no layers')
  await draw([frame()], slot)
  expect(slot.children).toHaveLength(3)
})
