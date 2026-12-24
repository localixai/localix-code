/**
 * The look every empty start of a window shares (TERM-120, TERM-150): the way in, an account with no
 * computer (`AddComputer`), and a host's own first screens.
 */
import type { ReactNode } from 'react'

import { ProductPicture } from '../welcome/pictures.tsx'
import type { Product } from '../welcome/products.ts'

/**
 * The first screen's look, one for every empty start: the lab's mark, as a new chat's, the
 * product's name and one question, then the actions that answer it. A host with a picture of its
 * own (Chrome's side panel) shows that instead, in motion, still with reduced motion.
 */
export function FirstLook(props: {
  /** A host's own picture (Chrome's side panel); else the lab's mark. */
  readonly product?: Product
  /** A host's own title for the step; else the product's name. */
  readonly title?: string
  readonly lead: string
  readonly children: ReactNode
}) {
  return (
    <>
      <div className="lx-first-top">
        {props.product === undefined ? (
          <span className="lx-empty-mark" aria-hidden="true" />
        ) : (
          <ProductPicture product={props.product} size="hero" live />
        )}
        <h1 className="lx-first-title">{props.title ?? 'Localix Code'}</h1>
        <p className="lx-first-lead">{props.lead}</p>
      </div>
      <div className="lx-first-actions">{props.children}</div>
    </>
  )
}
