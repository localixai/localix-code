/** The rows of the native folder picker, pure: the workspace's folders, each by its name and path. */
export interface PickRow {
  readonly label: string
  readonly description: string
  /** What picking the row answers. */
  readonly value: string
}

export function folderRows(
  folders: readonly { readonly name: string; readonly path: string }[],
): readonly PickRow[] {
  return folders.map(({ name, path }) => ({ label: name, description: path, value: path }))
}
