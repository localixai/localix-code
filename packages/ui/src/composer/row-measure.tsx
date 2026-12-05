/**
 * The hidden copy of the option row the toolbar measures (`use-toolbar-fit.ts`): the mode with
 * and without its name, the model with and without its effort, and each tag as it reads. Never
 * seen, never in the a11y tree.
 */
import type { Ref } from 'react'

import { ModeFormView } from './mode-chip.tsx'
import { ModelFormView } from './model/model-chip.tsx'
import type { ToolbarPlan } from './picker-face.ts'

export interface RowMeasureProps {
  readonly ref: Ref<HTMLDivElement>
  readonly plan: ToolbarPlan
}

export function RowMeasure({ ref, plan }: RowMeasureProps) {
  const { mode, model, settings, tags } = plan
  return (
    <div ref={ref} className="lx-pickers-measure" aria-hidden="true">
      {mode ? (
        <span data-measure="">
          <span className="lx-foot-chip" data-form="full">
            <ModeFormView face={mode} form="full" />
          </span>
          <span className="lx-foot-chip" data-form="icon">
            <ModeFormView face={mode} form="icon" />
          </span>
        </span>
      ) : null}
      {model ? (
        <span data-measure="">
          <span className="lx-foot-chip" data-form="full">
            <ModelFormView face={model} form="full" />
          </span>
          <span className="lx-foot-chip" data-form="compact">
            <ModelFormView face={model} form="compact" />
          </span>
        </span>
      ) : null}
      {settings.length > 0 ? (
        <span data-measure="">
          <span className="lx-foot-icon" data-form="full" />
          <span className="lx-foot-icon" data-form="compact" />
          <span className="lx-foot-icon" data-form="icon" />
        </span>
      ) : null}
      {tags.map((tag) => (
        <span key={tag.option.id} data-measure="">
          <span className="lx-option-tag" data-form="full">
            {tag.label}
          </span>
        </span>
      ))}
    </div>
  )
}
