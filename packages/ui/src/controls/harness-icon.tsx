/**
 * A harness's mark, light like the editor's own icons: the daemon's standalone SVG used as a mask
 * over the theme's icon colour, so a black mark on a dark theme still shows (a mask runs no
 * script, and the daemon keeps the file inert). Where masks are not supported the SVG is drawn as
 * an image in its own colours. With none sent, a monogram: the name's first letter (or two, for two
 * words) in a small rounded square outlined in the icon colour. Decorative: the harness's name is
 * always written beside it or in its tooltip.
 */
import { useMemo } from 'react'

import { monogram } from '../lib/monogram.ts'

/** Whether the page can mask an element with an image (every current engine can). */
const MASKS =
  typeof CSS !== 'undefined' &&
  (CSS.supports('mask-image', 'url("x.svg")') || CSS.supports('-webkit-mask-image', 'url("x.svg")'))

/** The SVG as a `data:` URL; UTF-8 safe. */
function svgUrl(svg: string): string {
  const bytes = new TextEncoder().encode(svg)
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return `data:image/svg+xml;base64,${btoa(binary)}`
}

export function HarnessIcon({
  svg,
  name,
  size = 14,
}: {
  readonly svg: string | null
  /** The harness's name, for the monogram drawn when there is no mark. */
  readonly name: string
  readonly size?: number
}) {
  const src = useMemo(() => (svg ? svgUrl(svg) : null), [svg])
  if (!src) {
    const letters = monogram(name)
    return (
      <span
        className="lx-harness-icon lx-harness-mono"
        style={{
          width: size,
          height: size,
          fontSize: Math.max(7, Math.round(size * (letters.length > 1 ? 0.5 : 0.62))),
        }}
        aria-hidden="true"
      >
        {letters}
      </span>
    )
  }
  if (MASKS) {
    const mask = `url("${src}")`
    return (
      <span
        className="lx-harness-icon lx-harness-mask"
        style={{ width: size, height: size, maskImage: mask, WebkitMaskImage: mask }}
        aria-hidden="true"
      />
    )
  }
  return (
    <img
      className="lx-harness-icon"
      src={src}
      width={size}
      height={size}
      alt=""
      draggable={false}
    />
  )
}
