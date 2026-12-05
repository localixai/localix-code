/**
 * Settings' About: the app and its version, then where the app and the lab live, each opened in
 * the phone's browser at once (`openLink`: the person chose it by its name), and Buy Us a Coffee;
 * then the open-source programs the app carries for its servers on the phone, each with its
 * licence and its source.
 */
import { BookOpen, Coffee, Globe, Scale } from 'lucide-react'

import { openLink } from './links.tsx'
import { Row, Section } from './settings-parts.tsx'
import { openSupport } from './support.ts'

/** The lab's bird, the app's own mark, at an icon's size. */
function LabMark({ className }: { readonly className?: string }) {
  return <span aria-hidden="true" className={`phone-lab-mark ${className ?? ''}`} />
}

/** GitHub's mark, drawn in the icons' line colour: the icon set carries no brands. */
function GitHubMark({ className }: { readonly className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className={className}>
      <path d="M12 2C6.48 2 2 6.58 2 12.25c0 4.53 2.87 8.37 6.84 9.73.5.09.68-.22.68-.49l-.01-1.9c-2.78.62-3.37-1.21-3.37-1.21-.45-1.18-1.11-1.49-1.11-1.49-.91-.63.07-.62.07-.62 1 .07 1.53 1.06 1.53 1.06.89 1.57 2.34 1.12 2.91.85.09-.66.35-1.12.63-1.37-2.22-.26-4.56-1.14-4.56-5.07 0-1.12.39-2.04 1.03-2.76-.1-.26-.45-1.3.1-2.71 0 0 .84-.27 2.75 1.05A9.4 9.4 0 0 1 12 6.84c.85 0 1.7.12 2.5.34 1.91-1.32 2.75-1.05 2.75-1.05.55 1.41.2 2.45.1 2.71.64.72 1.03 1.64 1.03 2.76 0 3.94-2.34 4.81-4.57 5.06.36.32.68.94.68 1.9l-.01 2.81c0 .27.18.59.69.49A10.26 10.26 0 0 0 22 12.25C22 6.58 17.52 2 12 2Z" />
    </svg>
  )
}

/** X's mark, in the icons' line colour. */
function XMark({ className }: { readonly className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className={className}>
      <path d="M17.75 3h3.07l-6.7 7.65L22 21h-6.17l-4.83-6.32L5.47 21H2.4l7.17-8.19L2 3h6.33l4.37 5.77L17.75 3Zm-1.08 16.17h1.7L7.4 4.73H5.58l11.09 14.44Z" />
    </svg>
  )
}

const LINKS = [
  { icon: Globe, label: 'Website', detail: 'code.localix.ai', url: 'https://code.localix.ai' },
  { icon: BookOpen, label: 'Localix Lab', detail: 'localix.ai', url: 'https://localix.ai' },
  {
    icon: GitHubMark,
    label: 'GitHub',
    detail: 'localixai/localix-code',
    url: 'https://github.com/localixai/localix-code',
  },
  { icon: XMark, label: 'X', detail: '@localixai', url: 'https://x.com/localixai' },
] as const

/** What the APK ships for a server on the phone (`scripts/android-proot.sh`). */
const CARRIED = [
  { label: 'PRoot', detail: 'GPL-2.0 · source', url: 'https://github.com/termux/proot' },
  { label: 'talloc', detail: 'LGPL-3.0 · source', url: 'https://talloc.samba.org' },
  {
    label: 'libandroid-shmem',
    detail: 'BSD-3-Clause · source',
    url: 'https://github.com/termux/libandroid-shmem',
  },
] as const

export function About({ version }: { readonly version: string }) {
  return (
    <Section title="About">
      <Row icon={LabMark} label="Localix Code" detail={`Version ${version}`} />
      {LINKS.map((link) => (
        <Row
          key={link.url}
          icon={link.icon}
          label={link.label}
          detail={link.detail}
          onSelect={() => openLink(link.url)}
        />
      ))}
      <Row icon={Coffee} label="Buy Us a Coffee" detail="Support the lab" onSelect={openSupport} />
    </Section>
  )
}

/** The open-source programs the app carries, each opening its source. */
export function OpenSource() {
  return (
    <Section title="Open source">
      {CARRIED.map((each) => (
        <Row
          key={each.url}
          icon={Scale}
          label={each.label}
          detail={each.detail}
          onSelect={() => openLink(each.url)}
        />
      ))}
    </Section>
  )
}
