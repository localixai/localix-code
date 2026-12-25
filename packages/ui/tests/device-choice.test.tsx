/**
 * Open a Device, a device's tab before it is one's (TERM-183): the devices to choose from, found by
 * a search once there are many, the program they need downloaded, and a new one made.
 */
import { afterAll, beforeEach, describe, expect, test } from 'bun:test'
import { act } from 'react'

import { computer, devicePlace, here, phone } from './support/device-page.tsx'
import { openPage, typeInto } from './support/page.ts'

const page = openPage()
afterAll(() => page.close())

let place: ReturnType<typeof devicePlace>
beforeEach(() => {
  place = devicePlace()
})

describe('the choice of a device', () => {
  test('offers the devices, those that run first, and is told the one chosen', async () => {
    const { draw, rows, row } = place
    const { port } = computer(here(phone('stopped'), { ...phone('running'), id: 'b', name: 'b' }))
    const chosen: string[] = []
    await draw(port, null, (id) => void chosen.push(id))
    expect(rows()).toEqual([
      'b, iPhone · Running',
      'phone, iPhone',
      'New iPhone, With Xcode on this computer',
      'New Android Phone, With Android Studio on this computer',
      'New Linux Machine, Ubuntu, downloaded for the first one',
    ])
    await act(async () => row('phone').click())
    expect(chosen).toEqual(['phone'])
  })

  test('downloads their program when asked, and shows how far it is', async () => {
    const { box, draw, button, row } = place
    const { port, said, refuse, tell } = computer({ kind: 'missing', size: 7_400_000 })
    refuse('No space is left.')
    await draw(port, null)
    expect(box.textContent).toContain('7.1 MB')
    expect(said).toEqual([])
    await act(async () => button('Download').click())
    expect(said).toEqual(['install'])
    expect(box.textContent).toContain('No space is left.')
    await act(async () => tell({ kind: 'coming', received: 3_700_000, size: 7_400_000 }))
    expect(box.querySelector('[role=progressbar]')?.getAttribute('aria-valuenow')).toBe('50')
    await act(async () => tell(here(phone('stopped'))))
    expect(row('phone')).toBeDefined()
  })

  test('finds a device by its name or its system once there are many', async () => {
    const { box, draw, rows } = place
    const many = Array.from({ length: 9 }, (_, at) => ({
      ...phone('stopped'),
      id: `p${at}`,
      name: `p${at}`,
    }))
    await draw(computer(here(...many.slice(1))).port, null)
    expect(box.querySelector('input')).toBeNull()
    await draw(
      computer(here(...many, { ...phone('running'), id: 'box', name: 'box', os: 'linux' })).port,
      null,
    )
    const field = box.querySelector('input') as HTMLInputElement
    const search = (words: string) => act(async () => typeInto(field, words))
    await search('linux')
    expect(rows().map((each) => each.split(',')[0])).toEqual(['box', 'New Linux Machine'])
    await search('nothing')
    expect(box.textContent).toContain('No device matches.')
  })

  test('says where devices are where the page has no way to them', async () => {
    const { box, draw } = place
    await draw(null, null)
    expect(box.textContent).toContain('on a computer')
  })
})

describe('a new device', () => {
  test('says it is on its way, though the tab was left, and why it was not made', async () => {
    const { box, draw, button, rows, row } = place
    const { port } = computer(here())
    const answers: ((made: { why: string }) => void)[] = []
    const slow = {
      ...port,
      create: () => new Promise<{ why: string }>((resolve) => void answers.push(resolve)),
    }
    await draw(slow, null)
    await act(async () => row('New Linux Machine').click())
    expect(box.textContent).toContain('Making a Linux machine')
    await draw(null, null)
    await draw(slow, null)
    expect(box.textContent).toContain('Making a Linux machine')
    await act(async () => answers[0]?.({ why: 'The disk is full.' }))
    expect(box.textContent).toContain('The Linux machine was not madeThe disk is full.')
    await act(async () => button('All Devices').click())
    expect(rows()).toHaveLength(3)
  })

  test('becomes the device once it is made', async () => {
    const { box, draw, button, row } = place
    const { port, said, refuse } = computer(here())
    const chosen: string[] = []
    refuse('An iOS twin needs Xcode: install it from the App Store.')
    await draw(port, null, (id) => void chosen.push(id))
    await act(async () => row('New iPhone').click())
    expect(box.textContent).toContain('install it from the App Store')
    refuse(null)
    await act(async () => button('Try Again').click())
    expect(said).toEqual(['create ios', 'create ios'])
    expect(chosen).toEqual(['iphone'])
  })
})
