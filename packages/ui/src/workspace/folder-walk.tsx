/**
 * The machine's folders in one browser. The host chooses its surface and how to read a path.
 * Where it starts, the machine's recent projects (`recent`, pinned first) come before its folders,
 * each opened with one press.
 */
import { useEffect, useState } from 'react'
import { Button, IconButton } from '../controls/button.tsx'
import { SkeletonBar } from '../controls/skeleton.tsx'
import { Icon } from '../icons/icon.tsx'
import { FolderSteps, type WalkFolder } from './folder-steps.tsx'
import { MachineWait } from '../home/machine-wait.tsx'

export type { WalkFolder } from './folder-steps.tsx'

export interface FolderWalkProps {
  readonly start: string
  readonly collection?: string | undefined
  readonly read: (path: string) => Promise<readonly WalkFolder[]>
  readonly steps: (path: string) => readonly WalkFolder[]
  readonly name: (path: string) => string
  readonly choose: (path: string) => void
  readonly back?: () => void
  /** The machine's recent projects, in its order, listed where the browser starts. */
  readonly recent?: readonly WalkFolder[] | undefined
  /** Said where the browser starts, when its start is not the person's own (no home known). */
  readonly note?: string | undefined
}

type Listed = { readonly folders: readonly WalkFolder[] } | { readonly note: string } | null

function useListed(read: FolderWalkProps['read'], at: string): Listed {
  const [state, set] = useState<{ at: string; listed: Listed } | null>(null)
  useEffect(() => {
    let live = true
    set(null)
    read(at).then(
      (folders) => live && set({ at, listed: { folders } }),
      () => live && set({ at, listed: { note: 'This folder could not be read.' } }),
    )
    return () => {
      live = false
    }
  }, [read, at])
  return state?.at === at ? state.listed : null
}

/** The recent projects over the start's folders, under their own quiet headings. */
function Recent(props: {
  readonly recent: readonly WalkFolder[]
  readonly choose: (path: string) => void
}) {
  return (
    <>
      <h2 className="lx-group-label">Recent Projects</h2>
      <div role="group" aria-label="Recent Projects">
        {props.recent.map((each) => (
          <button
            key={each.path}
            type="button"
            className="lx-setting"
            title={each.path}
            onClick={() => props.choose(each.path)}
          >
            <Icon name="folder" />
            <span className="lx-setting-name">{each.name}</span>
          </button>
        ))}
      </div>
      <h2 className="lx-group-label">Folders</h2>
    </>
  )
}

/** The folder's rows while it is read: each row's place, its glyph and name as skeletons. */
function Reading() {
  return (
    <MachineWait say="title">
      {['44%', '30%', '52%', '38%'].map((width) => (
        <div key={width} className="lx-setting lx-waiting" aria-hidden="true">
          <SkeletonBar width="16px" height={16} />
          <SkeletonBar width={width} height={10} />
        </div>
      ))}
    </MachineWait>
  )
}

function Contents({ listed, go }: { listed: Listed; go: (path: string) => void }) {
  if (!listed) return <Reading />
  if ('note' in listed || !listed.folders.length) {
    return (
      <p role="status" className="lx-walk-note">
        {'note' in listed ? listed.note : 'No folders inside.'}
      </p>
    )
  }
  return (
    <>
      {listed.folders.map((each) => (
        <button
          key={each.path}
          type="button"
          className="lx-setting"
          title={each.name}
          onClick={() => go(each.path)}
        >
          <Icon name="folder" />
          <span className="lx-setting-name">{each.name}</span>
          <Icon name="chevron-right" className="lx-setting-chevron" />
        </button>
      ))}
    </>
  )
}

export function FolderWalk(props: FolderWalkProps) {
  const [at, go] = useState(props.start)
  const listed = useListed(props.read, at)
  return (
    <div className="lx-walk" data-sheet={props.back ? true : undefined}>
      <div className="lx-walk-head">
        {props.back ? (
          <IconButton icon="back" label="Back to projects" onClick={props.back} />
        ) : null}
        <FolderSteps steps={props.steps(at)} at={at} climb={go} focus={!props.back} />
      </div>
      <div key={at} className="lx-walk-list" aria-busy={!listed}>
        {at === props.start && props.note ? <p className="lx-walk-note">{props.note}</p> : null}
        {at === props.start && props.recent?.length ? (
          <Recent recent={props.recent} choose={props.choose} />
        ) : null}
        <Contents listed={listed} go={go} />
      </div>
      {at !== props.collection && (
        <div className="lx-walk-foot">
          <Button
            look="ink"
            block={!!props.back}
            disabled={!listed || 'note' in listed}
            onClick={() => props.choose(at)}
          >
            Open {props.name(at)}
          </Button>
        </div>
      )}
    </div>
  )
}
