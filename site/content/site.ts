import type { SiteConfig } from '@/shared/config';

// What the site knows about itself: the product's name, where the site is published, the
// repository, the builds a reader downloads.
const GITHUB = 'https://github.com/localixai/localix-code';
const RELEASE = `${GITHUB}/releases/latest/download`;
const DESCRIPTION =
  'Work sessions across all your projects: a chat with Claude Code, Codex or any ACP agent, its terminals, files, pages and board, kept together and apart from the rest. Switch between them in a keystroke; each comes back as you left it.';

const site: SiteConfig = {
  name: 'Localix Code',
  title: 'Localix Code: the native workspace for many coding agents at once',
  description: DESCRIPTION,
  url: 'https://code.localix.ai',
  github: GITHUB,
  // The site is a folder of the product's repository, not a repository of its own.
  sourceDir: 'site',
  // The app's builds: the landing offers the one for the reader's system, macOS's otherwise.
  downloads: [
    { os: 'macos', label: 'Download for macOS', href: `${RELEASE}/Localix-Code-macos.dmg`, note: 'Apple Silicon, macOS 13 or later', also: 'Also for macOS' },
    {
      os: 'linux',
      label: 'Download for Linux',
      href: `${RELEASE}/localix-code-x86_64-unknown-linux-gnu.tar.gz`,
      note: 'x86_64, with WebKitGTK 4.1',
      also: 'Also for Linux',
    },
  ],
  image: {
    path: '/og.jpg',
    width: 2400,
    height: 1260,
    alt: 'Localix Code, the native workspace for many coding agents at once: the app’s window on a project, with Claude Code in a terminal and the page it works on beside it',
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
    operatingSystem: 'macOS, Linux',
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
  llms: '> Localix Code is an open source terminal for a person and their coding agents: its sessions belong to a project and come back as they were left, and Claude Code, Codex or any CLI agent runs in them as it ships and uses the same board and Store the person does, and the person’s own Chrome for web pages. It is also an extension for VS Code and for Chrome.',
};

export default site;
