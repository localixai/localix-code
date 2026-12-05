/**
 * Buy Us a Coffee, as every product of the lab carries it (the desktop app's cup beside Settings,
 * its app menu, the extension's command): the lab's tip page, opened in the phone's browser by
 * the one opener every link takes (`links.tsx`).
 */
import { openLink } from './links.tsx'

/** Where Buy Us a Coffee leads: the lab's tip page. */
const SUPPORT_URL = 'https://buymeacoffee.com/localix'

/** Opens the tip page outside the app at once: the person chose it by its name. */
export function openSupport(): void {
  openLink(SUPPORT_URL)
}
