//! The chips of the composer's foot row. The mode: its glyph and name (the glyph alone when the
//! row is narrow), full access in the warning colour on the glyph only; a press opens the modes
//! in the window's menu. The model: its agent's mark, a short name and the reasoning dimmed (or
//! without the reasoning when the row is narrow; past that its name is cut, never the mark); a
//! press, a tag or ⌘. opens the model's menu in the window's own menus (`model-menu.js`). A tag:
//! a boolean setting that is on, which opens that menu, where it is switched.
import React from 'react'
import { Icon } from './primitives'
import { Harness, items } from './settings'

/** The mode chip's inside in one form: glyph and name, or the glyph alone. */
export function ModeBody({ face, form }) {
  return <>
    <Icon name={face.unsafe ? 'shieldOff' : 'shield'} className={face.unsafe ? 'loose' : undefined} />
    {form === 'full' && <><span className="label">{face.name}</span><Icon name="down" className="chev" /></>}
  </>
}

export function ModeChip({ face, form, native, choose }) {
  return <button type="button" className="chip mode" data-form={form} title={face.title} aria-label={face.title}
    aria-haspopup="menu" onClick={(e) => native(e.currentTarget, items(face.option, choose))}>
    <ModeBody face={face} form={form} />
  </button>
}

/** The model chip's inside in one form; `compact` drops the reasoning word. */
export function ModelBody({ face, form }) {
  return <>
    <Harness svg={face.mark} />
    <span className="name">{face.short}</span>
    {form === 'full' && face.think && <span className="think">{face.think}</span>}
    <Icon name="down" className="chev" />
  </>
}

export function ModelChip({ ref, face, form, open }) {
  return <button ref={ref} type="button" className="chip model" data-form={form} aria-label={`Model: ${face.title}`}
    title={face.title} aria-haspopup="menu" aria-keyshortcuts="Meta+." onClick={open}>
    <ModelBody face={face} form={form} />
  </button>
}

export function Tag({ tag, open }) {
  const name = tag.option.name || tag.option.id
  return <button type="button" className="chip tag" title={`${name} is on: change it in the model's menu`}
    aria-label={`${name}: On`} onClick={open}>{tag.label}</button>
}
