/**
 * Android's Back key. The system hands it to the app's window before the page, so the browser's
 * own close request never fires and Back would close the app over an open sheet. The page takes
 * the key: it closes the newest open sheet (the layer stack), else steps back in the page's
 * history, else puts the app behind the others. It never closes the app, since the phone's own
 * server runs in the app's process.
 */
import { onBackButtonPress } from '@tauri-apps/api/app'

import { closeTopLayer } from './kit/shared/ui/layer-store.ts'

interface BackDeps {
  /** Closes the newest open sheet; false when none is open. */
  readonly closeTop: () => boolean
  readonly historyBack: () => void
  readonly toBack: () => void
}

/** What one press of Back does. */
export function onBack(deps: BackDeps, canGoBack: boolean): void {
  if (deps.closeTop()) return
  if (canGoBack) deps.historyBack()
  else deps.toBack()
}

interface WindowBridge {
  readonly toBack?: () => void
}

/** Takes the Back key for the page, on Android; elsewhere the hook is never called. */
export function watchBackKey(): void {
  const bridge = (window as unknown as { LocalixWindow?: WindowBridge }).LocalixWindow
  const deps: BackDeps = {
    closeTop: closeTopLayer,
    historyBack: () => window.history.back(),
    toBack: () => bridge?.toBack?.(),
  }
  void onBackButtonPress(({ canGoBack }) => onBack(deps, canGoBack)).catch(() => undefined)
}
