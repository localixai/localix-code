/**
 * The views of the window's side, in their order, and which of them it offers for a project: read by
 * the side, by the rail it folds into and by a phone's drawer.
 */
export const SIDE_VIEWS = ['sessions', 'files', 'git', 'devices'] as const
export type SideView = (typeof SIDE_VIEWS)[number]

/**
 * The views the side offers for `folder`: Sessions always; Files only with a project open; Git
 * only for a project that is a repository (its row in the machine's projects says so; one not
 * listed yet is taken as one, and its view says plainly when it is not); Devices wherever the host
 * has a way to them, with a project or none. A view with nothing to
 * show is not offered at all, so nothing fails where there was nothing to read.
 */
export function sideViews(
  folder: string,
  projects: readonly { readonly path: string; readonly repo: boolean }[],
  devices: boolean,
): readonly SideView[] {
  const row = projects.find((project) => project.path === folder)
  const offered: { readonly [V in SideView]: boolean } = {
    sessions: true,
    files: folder !== '',
    git: folder !== '' && row?.repo !== false,
    devices,
  }
  return SIDE_VIEWS.filter((view) => offered[view])
}

/** The view to show: the chosen one while it is offered, else Sessions. */
export function shownView(view: SideView, offered: readonly SideView[]): SideView {
  return offered.includes(view) ? view : 'sessions'
}
