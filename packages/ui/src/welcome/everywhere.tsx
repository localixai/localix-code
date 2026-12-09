/**
 * The welcome's second step: the four places Localix Code is in, for information. A card a
 * place: its picture on top, its name, where it runs and one line; this one comes first and says
 * "You’re here", so a row that scrolls shows it at once, and every other one, in its order, is a
 * link to where to get it, opened in the browser. The cards stand in one row
 * of one width each: centred where the four fit, and where they do not (a side panel, a phone)
 * the row scrolls sideways, snapping to a card, the next one showing at the edge, an edge with
 * more past it faded and a vertical wheel turning it too (`.lx-across`, `useEdges`).
 */
import { useRef } from 'react'

import { Icon } from '../icons/icon.tsx'
import { useEdges } from '../lib/use-edges.ts'
import { ProductPicture } from './pictures.tsx'
import type { Product } from './products.ts'
import { PRODUCTS, productFace } from './products.ts'

/** What a card offers: its mark here, else its link. */
function Offer({ product, here }: { readonly product: Product; readonly here: boolean }) {
  const face = productFace(product)
  if (here) return <span className="lx-welcome-offer lx-welcome-here">You’re here</span>
  return (
    <a
      className="lx-welcome-offer lx-welcome-get"
      href={face.url}
      target="_blank"
      rel="noreferrer"
      aria-label={`Get ${face.name}`}
    >
      Get it
      <Icon name="open" size={12} />
    </a>
  )
}

function Card({ product, here }: { readonly product: Product; readonly here: boolean }) {
  const face = productFace(product)
  return (
    <li className="lx-welcome-card" data-product={product} data-here={here}>
      <ProductPicture product={product} size="thumb" />
      <div className="lx-welcome-card-text">
        <p className="lx-welcome-card-name">{face.name}</p>
        <p className="lx-welcome-card-where">{face.where}</p>
        <p className="lx-welcome-card-line">{face.line}</p>
      </div>
      <Offer product={product} here={here} />
    </li>
  )
}

export function Everywhere({ here }: { readonly here: Product }) {
  const row = useRef<HTMLUListElement>(null)
  const edges = useEdges(row)
  return (
    <>
      <h1 id="lx-welcome-title" className="lx-welcome-title">
        Localix Code, wherever you work
      </h1>
      <p className="lx-welcome-lead">
        The same agents and chats in the window, the editor, the browser and on your phone.
      </p>
      <ul
        ref={row}
        className="lx-welcome-cards lx-across"
        aria-label="Where Localix Code runs"
        data-fade-start={edges.start ? '' : undefined}
        data-fade-end={edges.end ? '' : undefined}
        // Reached by the keyboard only while it scrolls, so its arrows can move it.
        tabIndex={edges.start || edges.end ? 0 : undefined}
      >
        {[here, ...PRODUCTS.filter((product) => product !== here)].map((product) => (
          <Card key={product} product={product} here={product === here} />
        ))}
      </ul>
    </>
  )
}
