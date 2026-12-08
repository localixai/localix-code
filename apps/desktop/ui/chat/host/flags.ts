//! The chat page's own preferences (`welcome-seen`), kept by the app for every chat page: a
//! page of the app remembers nothing of its own, so each starts with what the app was told
//! (`window.__deskLook.flags`, the settings' look) and tells it back each one that changed.

type Flags = Readonly<Record<string, boolean>>

/** Each flag that differs from `before` in `after`, as the app is told it: `[name, yes]`. */
export function changedFlags(before: Flags, after: Flags): Array<readonly [string, boolean]> {
  const names = new Set([...Object.keys(before), ...Object.keys(after)])
  return [...names]
    .filter((name) => (before[name] ?? false) !== (after[name] ?? false))
    .map((name) => [name, after[name] ?? false] as const)
}

/** What a save of the page tells the app: only the flags changed since the last one told. */
export function flagKeeper(
  start: Flags,
  tell: (name: string, yes: boolean) => void,
): (now: Flags | undefined) => void {
  let told = start
  return (now) => {
    const flags = now ?? {}
    for (const [name, yes] of changedFlags(told, flags)) tell(name, yes)
    told = flags
  }
}
