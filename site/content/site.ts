import type { SiteConfig } from '@/shared/config';
// By its name: the whole manifest would go into the page's script with it.
import { version } from '../../apps/web/package.json';

// What the site knows about itself: the product's name, where the site is published, the
// repository, the ways to have it.
const GITHUB = 'https://github.com/localixai/localix-code';
const RELEASE = `${GITHUB}/releases/latest/download`;
const DESCRIPTION =
  'Run Claude Code, Codex or any ACP agent on your computers and continue from Mac, web, Android, VS Code, Chrome, Obsidian or Figma. Open source, free, MIT.';

const site: SiteConfig = {
  name: 'Localix Code',
  title: 'Localix Code: Claude Code and Codex from any device',
  description: DESCRIPTION,
  url: 'https://localix.ai/code',
  github: GITHUB,
  // The site is a folder of the product's repository, not a repository of its own.
  sourceDir: 'site',
  // Every place it is ready to be used in.
  ways: [
    { name: 'Mac', on: ['mac'], text: 'Free. Apple silicon, macOS 13 or later.', action: { label: 'Download for Mac', href: `${RELEASE}/Localix-Code-macos.dmg` } },
    { name: 'Browser', on: ['phone', 'windows', 'other'], text: 'Free. Nothing to install, on a phone too.', action: { label: 'Open in a browser', href: 'https://code.localix.ai' } },
    { name: 'Android', text: 'Free. 64-bit ARM phones, Android 7 or later. [Your agents can run on the phone too](/docs/phone#agents-on-the-phone).', action: { label: 'Download the APK', href: `${RELEASE}/Localix-Code-android.apk` } },
    { name: 'VS Code', text: 'Free. Cursor and others take it [from Open VSX](https://open-vsx.org/extension/localix/localix-code).', action: { label: 'Install in VS Code', href: 'https://marketplace.visualstudio.com/items?itemName=localix.localix-code' } },
    { name: 'Chrome', text: 'Free. On a Mac or Linux, with [localixd](/docs/getting-started#on-a-server-or-without-the-app).', action: { label: 'Add to Chrome', href: 'https://chromewebstore.google.com/detail/localix-code/hpnkphckdijgfakclemldfecipodkole' } },
    { name: 'Obsidian', text: 'Free. In Obsidian’s own catalogue, with [localixd](/docs/getting-started#on-a-server-or-without-the-app).', action: { label: 'Get the plugin', href: '/docs/obsidian' } },
    { name: 'Figma', text: 'Free. For Figma’s app on a Mac, with [localixd](/docs/getting-started#on-a-server-or-without-the-app).', action: { label: 'Get the plugin', href: '/docs/figma' } },
    { name: 'Linux', on: ['linux'], text: 'Free. Then work there [from a browser](/docs/getting-started#on-a-server-or-without-the-app).', command: 'curl -fsSL https://dl.localix.ai/install.sh | sh -s -- --remote' },
  ],
  image: {
    path: '/og.jpg',
    width: 2400,
    height: 1260,
    alt: 'Localix Code, start anywhere and finish anywhere: the app’s window on a shop’s project, the files on the left, the agent’s edit in the centre and its chat on the right',
  },
  bar: {
    brand: { parent: { label: 'Localix', href: 'https://localix.ai' }, label: 'Code' },
    links: [
      { label: 'Docs', href: '/docs' },
      { label: 'Changelog', href: `${GITHUB}/blob/main/CHANGELOG.md` },
      { label: 'GitHub', href: GITHUB },
    ],
    action: { label: 'Get it', href: '/#start' },
  },
  maker: { label: 'Localix Lab', href: 'https://localix.ai' },
  footer: {
    note: 'MIT-licensed',
    links: [
      { label: 'Docs', href: '/docs' },
      { label: 'GitHub', href: GITHUB },
      { label: 'Changelog', href: `${GITHUB}/blob/main/CHANGELOG.md` },
    ],
    ecosystem: {
      links: [
        { label: 'CLI', href: 'https://localix.ai/cli' },
        { label: 'Twin', href: 'https://localix.ai/twin' },
        { label: 'Plugins', href: 'https://github.com/localixai/plugins' },
        { label: 'flowdown', href: 'https://localix.ai/flowdown' },
        { label: 'flowschema', href: 'https://github.com/localixai/flowschema' },
        { label: 'flowapi', href: 'https://github.com/localixai/flowapi' },
        { label: 'Grammar', href: 'https://github.com/localixai/localix-grammar' },
        { label: 'Privacy', href: 'https://localix.ai/privacy' },
        { label: 'X', href: 'https://x.com/localixai' },
      ],
    },
  },
  jsonLd: {
    '@type': 'SoftwareApplication',
    applicationCategory: 'DeveloperApplication',
    operatingSystem: 'macOS, Android, Linux, Web',
    // The app's own, read as the site is built: a release changes CHANGELOG.md, which rebuilds it.
    softwareVersion: version,
    downloadUrl: `${RELEASE}/Localix-Code-macos.dmg`,
    sameAs: GITHUB,
    screenshot: 'https://localix.ai/code/shots/pair.webp',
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
  llms: '> Localix Code: start anywhere, finish anywhere. It runs coding agents on your own computers and lets you continue the same work from any device, with all your computers in one window. Each task gets a work session: a coding agent’s chat (Claude Code, Codex, Antigravity, GitHub Copilot, OpenCode or any ACP agent) beside the terminals, files, diffs, Git and board cards of the project, run by localixd on the person’s own machine. Sessions belong to a project and come back as they were left. On a Mac the open chat goes on in a small window over any other app. A message can be spoken in every place. It is a Mac app, a page in a browser, an Android app, extensions for VS Code and Chrome, and plugins for Obsidian and Figma.',
};

export default site;
