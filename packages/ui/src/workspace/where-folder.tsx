/**
 * A computer's folders, the page Open Folder opens inside the sheet of where the person works
 * (`where-place.tsx`, `controls/sheet-stack.tsx`): the field that narrows the tree, the Files tree
 * itself from the computer's home (`where-tree.tsx`), and at the foot the one way on. A press on
 * a folder opens it in place and chooses it; the foot's button names it (Open <folder>), and
 * opens it as the project, which shuts the sheet. Nothing chosen, the button stands where it will
 * be and says to choose one, so the page never shifts under the finger.
 */
import { useState } from 'react'

import { Button } from '../controls/button.tsx'
import type { CrumbWork, FolderWay } from './crumbs-props.ts'
import { useLeaveWhere } from './machine-hooks.ts'
import { PlacesFind } from './places-parts.tsx'
import { underStart, WhereTree } from './where-tree.tsx'

export function WhereFolder(props: { readonly work: CrumbWork; readonly way: FolderWay }) {
  const { work, way } = props
  const [query, setQuery] = useState('')
  const [chosen, setChosen] = useState<string | null>(null)
  const leave = useLeaveWhere()
  const target = chosen === null ? null : underStart(way.start, chosen)
  return (
    <div className="lx-where-place">
      <div className="lx-where-scroll">
        <PlacesFind label="Find a folder" query={query} set={setQuery} />
        <WhereTree way={way} query={query} chosen={chosen} choose={setChosen} />
      </div>
      <div className="lx-places-foot">
        <Button
          look="ink"
          block
          disabled={target === null}
          onClick={() => (target === null ? undefined : leave(() => work.openProject(target)))}
        >
          {target === null ? 'Choose a Folder' : `Open ${way.name(target)}`}
        </Button>
      </div>
    </div>
  )
}
