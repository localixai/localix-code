/**
 * The chat's log while it is on its way (a chat opening, a new chat starting): the person's
 * message and the reply's first lines at their places, as the kit's skeleton, so the chat takes
 * their place with nothing moving (`docs/ui.md`, Waiting: structure first).
 */
import { SkeletonBar } from '../controls/skeleton.tsx'

export function OpeningLog() {
  return (
    <div className="lx-log lx-log-skeleton lx-waiting" aria-hidden="true">
      <div className="lx-skeleton-user">
        <SkeletonBar width="58%" height={30} />
      </div>
      <SkeletonBar width="92%" />
      <SkeletonBar width="84%" />
      <SkeletonBar width="66%" />
    </div>
  )
}
