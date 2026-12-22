/** A person's fingers on a phone's page: real touches, put down, moved in steps and lifted. */
import type { CDPSession, Page } from '@playwright/test'

export type Point = readonly [x: number, y: number]

export const handsOn = (page: Page): Promise<CDPSession> => page.context().newCDPSession(page)

const touch = (hands: CDPSession, type: 'Start' | 'Move' | 'End', points: readonly Point[]) =>
  hands.send('Input.dispatchTouchEvent', {
    type: `touch${type}`,
    touchPoints: points.map(([x, y], id) => ({ x, y, id })),
  })

/** Fingers down at `from`, moved together to `to` in steps; still down. */
export async function carry(hands: CDPSession, from: readonly Point[], to: readonly Point[]) {
  await touch(hands, 'Start', from)
  for (let part = 1; part <= 8; part += 1) {
    const at = from.map(([x, y], id): Point => {
      const [toX, toY] = to[id] ?? [x, y]
      return [x + ((toX - x) * part) / 8, y + ((toY - y) * part) / 8]
    })
    await touch(hands, 'Move', at)
  }
}

export const lift = (hands: CDPSession) => touch(hands, 'End', [])

/** The fingers' last move, which the browser tells with its next frame, is drawn. */
export const settled = (page: Page) =>
  page.evaluate(
    () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))),
  )
