/**
 * The model picker's side: Favourites, then a row per agent (its mark, its name, how many models
 * it offers; greyed with its hint when they cannot be chosen now), then Add Agent. The chosen
 * agent's providers are over its models (`model-providers.tsx`). In a narrow picker (the phone's
 * sheet, a narrow editor) the agents are a strip of chips over the list, scrolled sideways
 * (`model-picker.css`); where the agents are pages a finger turns (`model-pages.tsx`) the mark under
 * the chosen one and the strip itself move with the pages (`agent-strip.ts`). The keys move along the agents as the rail's tabs (`picker-keys.ts`),
 * from the search field: the side and its strip, which scroll, are no stops of Tab.
 */
import { HarnessIcon } from '../../controls/harness-icon.tsx'
import { Codicon } from '../../icons/icon.tsx'
import type { StripMove } from './agent-strip.ts'
import { useStrip } from './agent-strip.ts'
import type { HarnessTab } from './model-catalog.ts'
import { FAVOURITES } from './model-rows.ts'
import { ADD } from './pane.ts'
import { useEffect, useId, useRef } from 'react'

import { showAcross, showRow } from '../../lib/scroll-own.ts'
import { useEdges } from '../../lib/use-edges.ts'
import { ChosenMark } from '../../motion/chosen-mark.tsx'

export interface SidebarProps {
  readonly tabs: readonly string[]
  readonly harnesses: readonly HarnessTab[]
  /** Models per tab, by its id. */
  readonly counts: ReadonlyMap<string, number>
  readonly selected: number
  /** The keys are on the agents. */
  readonly focused: boolean
  readonly select: (index: number) => void
  /** The pages under the strip, which move its mark; none where nothing turns. */
  readonly pages?: StripMove | undefined
}

/** The name of a tab that is no agent's. */
const NAMES: Readonly<Record<string, string>> = { [FAVOURITES]: 'Favourites', [ADD]: 'Add Agent' }

/** The mark of a tab that is no agent's; an agent's is its own. */
function Mark({ id }: { readonly id: string }) {
  if (id === ADD) return <Codicon name="add" size={14} />
  if (id === FAVOURITES) return <Codicon name="star-empty" size={14} />
  return null
}

function AgentRow(
  props: SidebarProps & { readonly id: string; readonly index: number; readonly mark: string },
) {
  const { id, index, harnesses, counts, selected, focused, select } = props
  const harness = harnesses.find((each) => each.id === id)
  const name = harness?.name ?? NAMES[id] ?? id
  const count = harness ? counts.get(id) : undefined
  const on = index === selected
  const self = useRef<HTMLButtonElement>(null)
  // The chosen agent stays in sight, on the rail and in a narrow picker's strip of chips.
  const turned = props.pages !== undefined
  useEffect(() => {
    const list = self.current?.parentElement
    if (!on || turned || !self.current || !list) return
    showAcross(list, self.current, 'middle')
    if (list.parentElement) showRow(list.parentElement, self.current, 'nearest')
  }, [on, turned])
  return (
    <button
      ref={self}
      type="button"
      role="tab"
      tabIndex={-1}
      className="lx-model-side-row"
      aria-selected={on}
      title={harness?.hint ?? name}
      data-focused={focused && on ? '' : undefined}
      data-off={harness && !harness.available ? '' : undefined}
      onMouseDown={(event) => event.preventDefault()}
      onClick={() => select(index)}
    >
      {on && !turned ? <ChosenMark group={props.mark} className="lx-model-side-here" /> : null}
      <span className="lx-model-side-mark">
        {harness ? <HarnessIcon svg={harness.icon} name={name} size={16} /> : <Mark id={id} />}
      </span>
      <span className="lx-model-side-name">{name}</span>
      {count ? <span className="lx-model-side-count">{count}</span> : null}
    </button>
  )
}

export function ModelSidebar(props: SidebarProps) {
  const { tabs } = props
  const list = useRef<HTMLDivElement>(null)
  // The chosen tab's mark, gliding to the next one chosen.
  const mark = useId()
  // Measured always; only a narrow picker's strip of chips overflows sideways and fades.
  const edges = useEdges(list)
  const line = useStrip(list, props.pages, tabs.length)
  return (
    <nav className="lx-model-side" aria-label="Agents" tabIndex={-1}>
      <div
        ref={list}
        className="lx-model-side-list"
        data-fade-start={edges.start ? '' : undefined}
        data-fade-end={edges.end ? '' : undefined}
        role="tablist"
        aria-label="Agents"
        aria-orientation="vertical"
        tabIndex={-1}
      >
        {props.pages ? (
          <span ref={line} aria-hidden="true" className="lx-model-side-glide" />
        ) : null}
        {tabs.map((id, index) => (
          <AgentRow key={id} {...props} id={id} index={index} mark={mark} />
        ))}
      </div>
    </nav>
  )
}
