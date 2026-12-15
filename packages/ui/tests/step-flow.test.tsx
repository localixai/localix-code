/**
 * A step flow says only what its host saw: its face follows the steps (waiting until one begins,
 * stopped on a failure, done once all are), the end is drawn only once every step is done, its
 * button goes on by itself only when its ring has run out, and a step that stopped says why under
 * it with the person's way on.
 */
import { afterAll, expect, test } from 'bun:test'
import { MotionGlobalConfig } from 'motion/react'
import { act } from 'react'
import { createRoot } from 'react-dom/client'

import {
  flowFace,
  StepFlow,
  type FlowStep,
  type StepFlowProps,
} from '../src/controls/step-flow.tsx'
import { openPage } from './support/page.ts'

const page = openPage()
// The disc's faces swap in motion, which reads styles; the test page draws no frames.
Object.assign(globalThis, {
  getComputedStyle: page.getComputedStyle.bind(page),
  requestAnimationFrame: page.requestAnimationFrame.bind(page),
  cancelAnimationFrame: page.cancelAnimationFrame.bind(page),
})
MotionGlobalConfig.skipAnimations = true
afterAll(() => page.happyDOM.close())

const step = (id: string, state: FlowStep['state'], detail?: string): FlowStep => ({
  id,
  label: id,
  state,
  ...(detail === undefined ? {} : { detail }),
})

test('the face follows the steps', () => {
  expect(flowFace([step('a', 'queued'), step('b', 'queued')])).toBe('waiting')
  expect(flowFace([step('a', 'passed'), step('b', 'running')])).toBe('running')
  expect(flowFace([step('a', 'passed'), step('b', 'failed')])).toBe('stopped')
  expect(flowFace([step('a', 'passed'), step('b', 'passed')])).toBe('done')
  expect(flowFace([])).toBe('waiting')
})

async function draw(steps: readonly FlowStep[], more: Partial<StepFlowProps> = {}) {
  document.body.innerHTML = ''
  const host = document.createElement('div')
  document.body.append(host)
  const root = createRoot(host)
  const pressed: string[] = []
  const props: StepFlowProps = {
    title: 'Add Another Computer',
    glyph: 'computer',
    said: { waiting: 'Waiting', running: 'Joining', done: 'Joined', stopped: 'Stopped' },
    steps,
    end: {
      title: 'It joined',
      said: 'macOS',
      go: 'Open It',
      seconds: 5,
      press: () => pressed.push('go'),
    },
    ...more,
  }
  await act(async () => root.render(<StepFlow {...props} />))
  return { host, root, pressed, props }
}

test('the end is drawn only once every step is done, and goes on when its ring runs out', async () => {
  const flow = await draw([step('a', 'passed'), step('b', 'running')], {
    first: <p>Run this</p>,
  })
  expect(flow.host.querySelector('.lx-seal')).toBeNull()
  expect(flow.host.querySelector('[role="status"]')?.textContent).toBe('Joining')
  await act(async () =>
    flow.root.render(
      <StepFlow {...flow.props} steps={[step('a', 'passed'), step('b', 'passed')]} />,
    ),
  )
  expect(flow.host.querySelector('.lx-seal')).not.toBeNull()
  expect(flow.host.querySelector('.lx-flow')?.getAttribute('data-face')).toBe('done')
  expect(flow.pressed).toEqual([])
  // The ring is the test page's own element, and takes the page's own event.
  const ring = flow.host.querySelector('.lx-countdown-ring') as unknown as {
    dispatchEvent: (event: unknown) => boolean
  } | null
  await act(async () => {
    ring?.dispatchEvent(new page.Event('animationend', { bubbles: true }))
  })
  expect(flow.pressed).toEqual(['go'])
  await act(async () => flow.root.unmount())
})

test('a stopped step says why, its answers in the foot in the way out’s place', async () => {
  const flow = await draw([step('Ubuntu', 'failed', 'No room left on the phone.')], {
    acts: <button type="button">Try Again</button>,
    leave: { words: 'Close', press: () => undefined },
  })
  const row = flow.host.querySelector('.lx-flow-step[data-state="failed"]')
  expect(row?.textContent).toContain('No room left on the phone.')
  expect(row?.textContent).toContain('Stopped')
  const open = flow.host.querySelectorAll('.lx-collapse[data-open]')
  expect(Array.from(open).some((part) => part.textContent?.includes('Try Again'))).toBe(true)
  // One row of buttons: the answers stand in the way out's place, never beside it.
  const foot = flow.host.querySelector('.lx-flow-foot')
  expect(foot?.textContent).toBe('Try Again')
  await act(async () => flow.root.unmount())
})
