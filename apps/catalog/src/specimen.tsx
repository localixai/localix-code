/**
 * The catalogue's page parts: a column of specimens, each a small label (the state or the
 * variant) over what it shows, so a page of a primitive reads top to bottom, one state a block.
 */
import type { ReactNode } from 'react'

export function Specimens({ children }: { readonly children: ReactNode }) {
  return <div className="catalog-specimens">{children}</div>
}

export function Specimen(props: { readonly name: string; readonly children: ReactNode }) {
  return (
    <section className="catalog-specimen">
      <h3 className="catalog-specimen-name">{props.name}</h3>
      <div className="catalog-specimen-body">{props.children}</div>
    </section>
  )
}
