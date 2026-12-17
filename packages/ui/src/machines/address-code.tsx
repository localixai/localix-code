/**
 * The address a person opens on their phone to reach their computers (the host's account's,
 * `RemoteModel.address`), as words
 * and as a QR code of it (TERM-150). The code holds the address alone, nothing of the account or
 * the computer: a phone's camera opens the page, and the person signs in there. Its squares are
 * drawn in the text's own ink on the page's ground (the theme's, light or dark), with a quiet
 * border of its own, so it follows the window as every glyph does.
 */
import { useMemo } from 'react'
import { encode } from 'uqr'

/** The squares around the code a camera needs to find it, in modules. */
const BORDER = 2

/** One path of every dark module of the code of `text`, in module units. */
function modulesOf(text: string): { readonly path: string; readonly size: number } {
  const code = encode(text, { border: 0, ecc: 'M' })
  const parts: string[] = []
  code.data.forEach((row, y) =>
    row.forEach((dark, x) => {
      if (dark) parts.push(`M${x + BORDER} ${y + BORDER}h1v1h-1z`)
    }),
  )
  return { path: parts.join(''), size: code.size + BORDER * 2 }
}

/** The address's words as a person reads them: no scheme. */
const shownOf = (address: string): string => address.replace(/^https?:\/\//, '')

/** `address` and its QR code, `side` CSS pixels square. */
export function AddressCode(props: { readonly address: string; readonly side?: number }) {
  const { address } = props
  const { path, size } = useMemo(() => modulesOf(address), [address])
  const side = props.side ?? 144
  return (
    <figure className="lx-address-code">
      <svg
        role="img"
        aria-label={`QR code of ${address}`}
        viewBox={`0 0 ${size} ${size}`}
        width={side}
        height={side}
        shapeRendering="crispEdges"
      >
        <path d={path} fill="currentColor" />
      </svg>
      <figcaption>{shownOf(address)}</figcaption>
    </figure>
  )
}
