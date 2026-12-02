//! The composer's foot row, inside its frame and 28 pt tall: "+" (mention a file, use a command,
//! in the window's menu), the mode, the model, a tag for each boolean that is on, then what the
//! composer puts at the trailing end (the usage ring and Send). The middle folds to the room it
//! has (`foot-fit.ts`): every item is measured in each of its forms in a hidden copy of the row,
//! and the forms are chosen again when the row's width or the options change. Nothing wraps and
//! nothing reaches under Send.
import React, { useLayoutEffect, useRef, useState, type ReactNode, type Ref, type RefObject } from 'react'
import { Icon } from './primitives'
import { fitRow, foldSteps, type Form, type Step, type Widths } from './foot-fit'
import { ModeBody, ModeChip, ModelBody, ModelChip, Tag, type Choose, type Native } from './chips'
import type { MenuItem } from './menu-item'
import type { FootFace } from './model-face'

/** The gap between the row's chips, in points (`.pickers` in style/composer.css). */
const gap = 2

function widthsOf(strip: HTMLElement): Widths[] {
  return [...strip.querySelectorAll('[data-measure]')].map((item) => {
    const width = (form: Form) => item.querySelector(`[data-form="${form}"]`)?.getBoundingClientRect().width ?? 0
    return { full: width('full'), compact: width('compact'), icon: width('icon'), hidden: 0 }
  })
}

/** The forms that fit, measured again when `signature` (what the chips read) changes. */
function useFit(signature: string, steps: readonly Step[]) {
  const room = useRef<HTMLDivElement>(null)
  const measure = useRef<HTMLDivElement>(null)
  const latest = useRef(steps)
  latest.current = steps
  const [forms, setForms] = useState<Form[]>([])
  useLayoutEffect(() => {
    const box = room.current
    const strip = measure.current
    if (!box || !strip) return
    let widths = widthsOf(strip)
    const fit = () => {
      // A row not laid out (a pane not shown) has no width to fit; it keeps what it had.
      if (!box.clientWidth) return
      const next = fitRow(widths, latest.current, box.clientWidth, gap)
      setForms((now) => now.join() === next.join() ? now : next)
    }
    fit()
    let live = true
    // The interface font may come in after the first measure, with other widths.
    document.fonts?.ready?.then(() => { if (live) { widths = widthsOf(strip); fit() } })
    const sizes = new ResizeObserver(fit)
    sizes.observe(box)
    return () => { live = false; sizes.disconnect() }
  }, [signature])
  return { room, measure, forms }
}

const signatureOf = ({ mode, model, tags }: FootFace) => [mode && `${mode.name}|${mode.unsafe}`,
  model && `${model.short}|${model.think}|${model.mark?.length}`, ...tags.map((tag) => tag.label)].join('\n')

/** The hidden copy of the row's middle: each item in each of its forms. Never seen, and out of
 *  the accessibility tree. */
function Measure({ ref, face }: { ref: Ref<HTMLDivElement>; face: FootFace }) {
  const { mode, model, tags } = face
  return <div ref={ref} className="pickers-measure" aria-hidden="true">
    {mode && <span data-measure="">
      <span className="chip mode" data-form="full"><ModeBody face={mode} form="full" /></span>
      <span className="chip mode" data-form="icon"><ModeBody face={mode} form="icon" /></span>
    </span>}
    {model && <span data-measure="">
      <span className="chip model" data-form="full"><ModelBody face={model} form="full" /></span>
      <span className="chip model" data-form="compact"><ModelBody face={model} form="compact" /></span>
    </span>}
    {tags.map((tag) => <span data-measure="" key={tag.option.id}>
      <span className="chip tag" data-form="full">{tag.label}</span>
    </span>)}
  </div>
}

/** What the foot row is given: the faces of its chips and what they do, then what the composer
 *  puts at its trailing end (`children`). */
export interface FootProps {
  readonly face: FootFace
  /** The model's chip, which ⌘. opens the menu from. */
  readonly chip: RefObject<HTMLButtonElement | null>
  readonly disabled: boolean
  /** Types `@` or `/` into the field and opens its list. */
  readonly insert: (mark: string) => void
  readonly native: Native
  readonly choose: Choose
  /** The model's menu, made as it opens. */
  readonly models: () => MenuItem[]
  readonly children?: ReactNode
}

export function Foot({ face, chip, disabled, insert, native, choose, models, children }: FootProps) {
  const steps = foldSteps({ mode: !!face.mode, model: !!face.model, tags: face.tags.length })
  const fit = useFit(signatureOf(face), steps)
  const form = (index: number): Form => fit.forms[index] ?? 'full'
  const modelAt = Number(!!face.mode)
  const tagsAt = modelAt + Number(!!face.model)
  const open = () => { if (chip.current) native(chip.current, models()) }
  return <div className="foot">
    <button type="button" className="btn plain ico add" aria-label="Add to the Message" title="Mention a file or use a command"
      aria-haspopup="menu" disabled={disabled} onClick={(e) => native(e.currentTarget, [
        { label: 'Mention a File', run: () => insert('@') },
        { label: 'Use a Command', run: () => insert('/') },
      ])}><Icon name="plus" /></button>
    <div className="pickers" ref={fit.room} role="group" aria-label="Session Settings">
      {face.mode && <ModeChip face={face.mode} form={form(0)} native={native} choose={choose} />}
      {face.model && <ModelChip ref={chip} face={face.model} form={form(modelAt)} open={open} />}
      {face.tags.map((tag, n) => form(tagsAt + n) === 'hidden' ? null :
        <Tag key={tag.option.id} tag={tag} open={open} />)}
    </div>
    {children}
    <Measure ref={fit.measure} face={face} />
  </div>
}
