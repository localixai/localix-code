/**
 * Measures the option row so it fits (`toolbar-fit.ts`): the room it has (the toolbar's width
 * less the fixed controls) is watched by a ResizeObserver, and each item's forms are measured from
 * a hidden copy whenever the options change (the signature) and once the editor's font is in.
 */
import type { RefObject } from 'react'
import { useLayoutEffect, useRef, useState } from 'react'

import type { FoldStep, Form, FormWidths } from './toolbar-fit.ts'
import { fitRow } from './toolbar-fit.ts'

/** The items' gap, in pixels (`.lx-pickers` in composer.css). */
const GAP = 2

function widthsOf(measure: HTMLElement): FormWidths[] {
  return [...measure.querySelectorAll<HTMLElement>('[data-measure]')].map((item) => {
    const width = (form: Form) =>
      item.querySelector<HTMLElement>(`[data-form="${form}"]`)?.getBoundingClientRect().width ?? 0
    return { full: width('full'), compact: width('compact'), icon: width('icon'), hidden: 0 }
  })
}

export interface ToolbarFit {
  readonly room: RefObject<HTMLDivElement | null>
  readonly measure: RefObject<HTMLDivElement | null>
  readonly forms: readonly Form[]
}

/** `signature` changes when an item or a label does, so the forms are measured again. */
export function useToolbarFit(signature: string, steps: readonly FoldStep[]): ToolbarFit {
  const room = useRef<HTMLDivElement>(null)
  const measure = useRef<HTMLDivElement>(null)
  const latest = useRef(steps)
  latest.current = steps
  const [forms, setForms] = useState<readonly Form[]>([])
  useLayoutEffect(() => {
    const box = room.current
    const strip = measure.current
    if (!box || !strip) return undefined
    let widths = widthsOf(strip)
    const fit = () => {
      const next = fitRow(widths, latest.current, box.clientWidth, GAP)
      setForms((now) => (now.join() === next.join() ? now : next))
    }
    fit()
    let live = true
    void document.fonts.ready.then(() => {
      if (!live) return
      widths = widthsOf(strip)
      fit()
    })
    const sizes = new ResizeObserver(fit)
    sizes.observe(box)
    return () => {
      live = false
      sizes.disconnect()
    }
  }, [signature])
  return { room, measure, forms }
}
