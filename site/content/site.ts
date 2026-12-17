import type { SiteConfig } from '@/shared/config';

// What the site knows about itself: the product's name, where the site is published, the
// repository, the builds a reader downloads.
const GITHUB = 'https://github.com/localixai/localix-code';
const RELEASE = `${GITHUB}/releases/latest/download`;
const DESCRIPTION =
  'Your coding agents on your machines: run Claude Code, Codex, Antigravity or any ACP agent from Mac, Web, Android, VS Code or Chrome. Free, MIT.';

const site: SiteConfig = {
  name: 'Localix Code',
  title: 'Localix Code: your coding agents on your machines',
  description: DESCRIPTION,
  url: 'https://localix.ai/code',
  github: GITHUB,
  // The site is a folder of the product's repository, not a repository of its own.
  sourceDir: 'site',
  // The app's builds: the landing offers the one for the reader's system, macOS's otherwise.
  downloads: [
    { os: 'macos', label: 'Download for macOS', href: `${RELEASE}/Localix-Code-macos.dmg`, note: 'Apple Silicon, macOS 13 or later', also: 'Also for macOS' },
  ],
  image: {
    path: '/og.jpg',
    width: 2400,
    height: 1260,
    alt: 'Localix Code, your coding agents on your machines: the app’s window on a shop’s project, the files on the left, the agent’s edit in the centre and its chat on the right',
  },
  bar: {
    links: [
      { label: 'Docs', href: '/docs' },
      { label: 'Changelog', href: `${GITHUB}/blob/main/CHANGELOG.md` },
      { label: 'GitHub', href: GITHUB },
    ],
    action: { label: 'Download', href: '/#start' },
  },
  maker: { label: 'Localix Lab', href: 'https://localix.ai' },
  support: { label: 'Buy us a coffee', href: 'https://buymeacoffee.com/localix' },
  footer: {
    note: 'Localix Code is MIT-licensed and open source.',
    links: [
      { label: 'Docs', href: '/docs' },
      { label: 'GitHub', href: GITHUB },
      { label: 'Releases', href: `${GITHUB}/releases` },
      { label: 'Changelog', href: `${GITHUB}/blob/main/CHANGELOG.md` },
    ],
  },
  jsonLd: {
    '@type': 'SoftwareApplication',
    applicationCategory: 'DeveloperApplication',
    operatingSystem: 'macOS, Android, Linux, Web',
    softwareVersion: '0.14.4',
    downloadUrl: `${RELEASE}/Localix-Code-macos.dmg`,
    sameAs: GITHUB,
    screenshot: 'https://localix.ai/code/shots/places.webp',
    publisher: { '@type': 'Organization', name: 'Localix Lab', url: 'https://localix.ai' },
    license: 'https://opensource.org/licenses/MIT',
    offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
  },
  // Usage statistics: Google Analytics 4, only after a visitor's yes (the lab's one property).
  analytics: {
    ga4: 'G-Q8WCW7ZLDD',
    notice: 'We count visits with Google Analytics, only with your yes, to see which pages help.',
    privacy: 'https://localix.ai/privacy',
  },
  // IndexNow: the lab's one key, on every site (lab-seo indexnow announces their pages).
  indexnow: '11254c49281269eef603b4537b75fb4c',
  llms: '> Localix Code gives each task a work session: a coding agent’s chat (Claude Code, Codex, Antigravity, GitHub Copilot, OpenCode or any ACP agent) beside the terminals, files, diffs, Git and board cards of the project, run by localixd on the person’s own machine. Sessions belong to a project and come back as they were left. It is a Mac app, a page in a browser, an Android app that can run agents on the phone itself, and extensions for VS Code and Chrome.',
};

export default site;
