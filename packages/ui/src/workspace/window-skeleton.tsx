/**
 * The window before its machine and account have answered: the window's own frame at its final
 * geometry (the bar, the side at its width, the panes, the foot; on a phone its top line), each
 * part that waits for data drawn as the kit's skeleton. A host draws it as the page's first frame
 * where the person is most likely signed in (`docs/ui.md`, Waiting: structure first), so the
 * window that follows takes its place with nothing moving, never a sentence in the middle. The
 * machine and project the window last showed are named in its bar where the host kept them.
 */
import { SkeletonBar, SkeletonRows } from '../controls/skeleton.tsx'
import { Icon } from '../icons/icon.tsx'
import { usePhone } from '../lib/screen.ts'
import { SIDE } from './panes.ts'
import { SideHead, WindowBar } from './window.tsx'

/** Where the window stood when it was last drawn: its machine and project (none: no project). */
export interface KeptPlace {
  readonly machine: string
  readonly project: string | null
}

/** The bar's crumbs: the kept names as the crumbs draw them, else a bar each. */
function Crumbs({ at }: { readonly at: KeptPlace | null }) {
  if (at === null)
    return (
      <div className="lx-across lx-skeleton-crumbs">
        <SkeletonBar width="5.5rem" height={10} />
        <SkeletonBar width="4rem" height={10} />
      </div>
    )
  const names = [at.machine, at.project ?? 'No Project']
  return (
    <nav className="lx-across lx-skeleton-crumbs" aria-label="Where you are" data-gives-way>
      {names.map((name, index) => (
        <span key={index} className="lx-bar-step" data-here={index === 1 || undefined}>
          <span className="lx-bar-step-name">{name}</span>
        </span>
      ))}
    </nav>
  )
}

/** The phone's top line: its menu glyph, then the chat's name over the place, as bars. */
function PhoneLine({ at }: { readonly at: KeptPlace | null }) {
  return (
    <div className="lx-title-line">
      <span className="lx-line-button" aria-hidden="true">
        <Icon name="menu" size={22} />
      </span>
      <div className="lx-line-title lx-skeleton-title">
        <SkeletonBar width="7rem" height={14} />
        {at === null ? (
          <SkeletonBar width="9rem" height={10} />
        ) : (
          <span className="lx-line-place">
            {[at.project, at.machine].filter((name) => name !== null).join(' · ')}
          </span>
        )}
      </div>
    </div>
  )
}

/** The side at its width: its head's views and rows, both waiting. */
function Side({ width }: { readonly width: number }) {
  return (
    <div className="lx-skeleton-side" style={{ width }}>
      <aside className="lx-work-side">
        <SideHead views={<SkeletonBar width="62%" height={10} />} fold={<span />} />
        <div className="lx-side-content">
          <SkeletonRows count={6} lines={1} />
        </div>
      </aside>
    </div>
  )
}

/** The composer's place while it waits, in the dock's own column: the window's first frame
 *  draws it, and so does a new chat while its machine's localixd starts, so the composer that
 *  follows takes the very place. */
export function ComposerWaiting() {
  return (
    <div className="lx-skeleton-composer">
      <SkeletonBar width="100%" height={78} />
    </div>
  )
}

/** The chat's column: its tab, then its composer at the foot, where a chat stands; a window
 *  kept with no project holds no chat, its middle left for the choice of one. */
function Chat({ phone, project }: { readonly phone: boolean; readonly project: boolean }) {
  return (
    <div className="lx-skeleton-chat">
      {phone || !project ? null : (
        <div className="lx-work-tabs">
          <SkeletonBar width="7.5rem" height={10} />
        </div>
      )}
      {project ? <ComposerWaiting /> : null}
    </div>
  )
}

export function WindowSkeleton(props: {
  /** The machine and project the window last showed, where the host kept them. */
  readonly at?: KeptPlace | null
  /** The side's width as the person last set it; its default where none was kept. */
  readonly side?: number
}) {
  const phone = usePhone()
  const at = props.at ?? null
  return (
    <div
      className="lx-ground lx-window"
      data-phone={phone || undefined}
      aria-busy="true"
      aria-label="Localix Code"
    >
      {phone ? (
        <PhoneLine at={at} />
      ) : (
        <WindowBar
          lead={<Crumbs at={at} />}
          search={<SkeletonBar width="100%" height={10} />}
          actions={<></>}
        />
      )}
      <div className="lx-window-body">
        <div className="lx-window-page">
          <div className="lx-work-row">
            {phone ? null : <Side width={props.side ?? SIDE} />}
            <Chat phone={phone} project={at === null || at.project !== null} />
          </div>
          {phone ? null : (
            <footer className="lx-work-foot">
              <SkeletonBar width="6rem" height={8} />
              <SkeletonBar width="5rem" height={8} />
            </footer>
          )}
        </div>
      </div>
    </div>
  )
}
