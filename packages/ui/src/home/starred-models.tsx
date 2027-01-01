/**
 * The starred models, in Settings' General: each model a person starred in the model picker, with
 * its agent's name and Unstar. localixd keeps them for every client.
 */
import type { ViewState } from '@localix-code/contracts'

import { IconButton } from '../controls/button.tsx'
import { useHost } from '../host.tsx'
import { Group } from '../controls/setting-rows.tsx'

/** A starred value's harness (its first part) and the model after it. */
function split(value: string): { readonly harness: string; readonly model: string } {
  const cut = value.indexOf('/')
  return cut < 0
    ? { harness: '', model: value }
    : { harness: value.slice(0, cut), model: value.slice(cut + 1) }
}

export function StarredModels(props: { readonly state: ViewState }) {
  const host = useHost()
  const names = new Map(props.state.connection.harnesses.map((h) => [h.id as string, h.name]))
  const { favourites } = props.state
  return (
    <Group head="Starred Models">
      {favourites.length === 0 ? (
        <p className="lx-dpage-said">Star a model in the model picker to keep it here.</p>
      ) : (
        <>
          {favourites.map((value) => {
            const { harness, model } = split(value)
            return (
              <div key={value} className="lx-setting lx-dstar">
                <span className="lx-setting-name">{model}</span>
                <span className="lx-setting-value">{names.get(harness) ?? harness}</span>
                <IconButton
                  icon="cross"
                  size="sm"
                  label={`Unstar ${model}`}
                  onClick={() => host.post({ type: 'model.favorite', value, on: false })}
                />
              </div>
            )
          })}
        </>
      )}
    </Group>
  )
}
