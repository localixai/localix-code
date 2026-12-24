/**
 * The parts a first screen is made of beyond its picture and title (`FirstLook`): the page it
 * stands on, its quiet note, a hint under the actions, how to do a thing, and a step more behind
 * a summary. Every first screen takes them from here (the phone's, the gate's, Chrome's side
 * panel), so the screens of every host are one look with one owner.
 */
import type { ReactNode } from 'react'

import { Icon } from '../icons/icon.tsx'
import { cn } from '../kit/cn.ts'
import { ProductPicture } from '../welcome/pictures.tsx'
import type { Product } from '../welcome/products.ts'

/** The page a first screen stands on; `at` names a state the sheet draws apart. */
export function FirstPage(props: { readonly at?: string; readonly children: ReactNode }) {
  return (
    <main className="lx-app lx-first" data-at={props.at}>
      {props.children}
    </main>
  )
}

/** The screen while what it waits for starts: the picture at work and one quiet line. */
export function FirstStarting(props: { readonly product: Product; readonly words: string }) {
  return (
    <div className="lx-first-top">
      <ProductPicture product={props.product} size="hero" live />
      <p className="lx-first-note">{props.words}</p>
    </div>
  )
}

/** A quiet line under the actions; `status` when it changes as things happen, `problem` when it
 *  says what went wrong with the last press, said at once. */
export function FirstHint(props: {
  readonly status?: boolean
  readonly problem?: boolean
  readonly children: ReactNode
}) {
  const role = props.problem ? 'alert' : props.status ? 'status' : undefined
  return (
    <p className={cn('lx-first-hint', props.problem && 'lx-first-problem')} role={role}>
      {props.children}
    </p>
  )
}

/** How to do a thing: its words and what to copy, as one block. */
export function FirstHow(props: { readonly label?: string; readonly children: ReactNode }) {
  return (
    <section className="lx-first-how" {...(props.label ? { 'aria-label': props.label } : {})}>
      {props.children}
    </section>
  )
}

/** A step more, behind its summary: another way, or (`said`) what a program said, in its own
 *  letters, for whoever helps. Its summary carries the ui's own disclosure glyph, which turns as
 *  it opens, never the browser's text triangle. */
export function FirstMore(props: {
  readonly summary: string
  readonly said?: boolean
  readonly children: ReactNode
}) {
  return (
    <details className="lx-first-more" data-said={props.said ? '' : undefined}>
      <summary>
        {props.summary}
        <Icon name="chevron-right" size={12} className="lx-first-more-mark" />
      </summary>
      {props.children}
    </details>
  )
}
