/**
 * A state the sheets key on an ancestor, set by the element that causes it: while the element is
 * mounted (and `on`), its nearest ancestor matching `selector` (or every one, with `every`) holds
 * `attribute`, counted so two causes and one leaving keep it. This stands in for `:has()` where a
 * rule would restyle every child of the ancestor on each change of the page, a key typed in the
 * composer included (`tests/style-has.test.ts`).
 */
import type { RefObject } from 'react'
import { useLayoutEffect } from 'react'

export function useMarkAncestors(
  ref: RefObject<Element | null>,
  {
    selector,
    attribute,
    on = true,
    every = false,
  }: {
    readonly selector: string
    readonly attribute: string
    readonly on?: boolean
    readonly every?: boolean
  },
): void {
  useLayoutEffect(() => {
    const node = ref.current
    if (!on || !node) return undefined
    const marked: Element[] = []
    let at = node.parentElement?.closest(selector) ?? null
    while (at) {
      at.setAttribute(attribute, String(Number(at.getAttribute(attribute) ?? '0') + 1))
      marked.push(at)
      at = every ? (at.parentElement?.closest(selector) ?? null) : null
    }
    return () => {
      for (const one of marked) {
        const left = Number(one.getAttribute(attribute) ?? '1') - 1
        if (left > 0) one.setAttribute(attribute, String(left))
        else one.removeAttribute(attribute)
      }
    }
  }, [ref, selector, attribute, on, every])
}
