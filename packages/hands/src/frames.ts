/**
 * A page and the frames of other sites in it told as one: a payment field, a consent wall, an
 * embedded form. Each such frame has a probe of its own, whose refs carry the frame (`f2e12`), and
 * its outline stands under the frame's line in the page's. The snapshot's epoch is all of theirs,
 * so a ref of a frame that went on to another document is stale though the page around it is not.
 */
import type { Control } from './controls.ts'
import type { Snapshot } from './page.ts'

/** The mark the probe leaves on the line of a frame it cannot read: its place in the page
 *  (`probe/outline.ts`). */
const MARK = /^(\s*)- iframe (.*?)\s*\[frame=(-?\d+)\]$/

/** A frame read by its own probe: the id its host knows it by, its place in the page, its page. */
export interface FrameRead {
  readonly id: number
  readonly place: number
  readonly page: Snapshot
}

/** The characters one frame's outline is held to: an advert must not crowd out the page. */
const MOST = 3000

const inFrame = (id: number, ref: string): string => `f${id}${ref}`

/** Whether the outline has a frame only its own probe can read. */
export const hasFrames = (outline: string): boolean => outline.includes('[frame=')

const outlineIn = ({ id, page }: FrameRead, indent: string): string => {
  const whole = page.outline.replaceAll('[ref=e', `[ref=f${id}e`)
  const shown = whole.length > MOST ? whole.slice(0, whole.lastIndexOf('\n', MOST)) : whole
  const lines = shown.split('\n').map((line) => `${indent}  ${line}`)
  return [...lines, ...(shown.length < whole.length ? [`${indent}  … (cut here)`] : [])].join('\n')
}

/** `top` with what `frames` read under their own lines, and their controls among its own. */
export function joined(top: Snapshot, frames: readonly FrameRead[]): Snapshot {
  const outline = top.outline
    .split('\n')
    .map((line) => {
      const [, indent = '', name = '', place = ''] = MARK.exec(line) ?? []
      if (place === '') return line
      const frame = frames.find((one) => one.place === Number(place))
      const said = `${indent}- iframe ${name}`.trimEnd()
      if (frame === undefined) return `${said} (another site's, not read)`
      const under = outlineIn(frame, indent)
      return under.trim() === '' ? said : `${said}\n${under}`
    })
    .join('\n')
  const elements = frames.flatMap(({ id, page }) =>
    page.elements.map((one): Control => ({ ...one, ref: inFrame(id, one.ref) })),
  )
  return {
    ...top,
    outline,
    elements: [...top.elements, ...elements],
    epoch: [top.epoch, ...frames.map(({ id, page }) => `f${id}=${page.epoch}`)].join(';'),
  }
}

/** A ref as its own frame's probe knows it: the frame (0 the page itself), the ref, and that
 *  frame's part of the epoch. */
export function placed(at: { readonly ref: string; readonly epoch: string }): {
  readonly frame: number
  readonly ref: string
  readonly epoch: string
} {
  const [top = '', ...frames] = at.epoch.split(';')
  const [, id = '', ref = ''] = /^f(\d+)(e\d+)$/.exec(at.ref) ?? []
  if (id === '') return { frame: 0, ref: at.ref, epoch: top }
  const epoch = frames.find((one) => one.startsWith(`f${id}=`))?.slice(id.length + 2) ?? ''
  return { frame: Number(id), ref, epoch }
}
