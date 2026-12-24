import type { DocsConfig } from '@/shared/config';

// The docs' table of contents. Every markdown file under content/docs is a page listed here, in
// a group, or is named under `unlisted` with why: a file in neither fails the build.
const docs: DocsConfig = {
  index: {
    title: 'Localix Code docs',
    description:
      'How to run coding agents on your own machines with Localix Code, and work with them from the Mac app, a browser, Android, VS Code, Obsidian, Figma and Chrome.',
  },
  groups: [
    {
      title: 'Start',
      blurb: 'Pick where to work, connect an agent and see how your devices share the work.',
      pages: ['getting-started', 'agents', 'devices', 'sync'],
    },
    {
      title: 'Apps and extensions',
      blurb: 'Each place you can open Localix Code, with what it needs and what it can do.',
      pages: ['mac', 'web', 'phone', 'android-server', 'vscode', 'obsidian', 'figma', 'chrome'],
    },
    {
      title: 'Your work',
      blurb: 'Projects, work sessions and what you open beside an agent.',
      pages: ['projects', 'terminals', 'files', 'board', 'browser'],
    },
    {
      title: 'Access and security',
      blurb: 'Who may reach your machines, and what each part can see.',
      pages: ['security', 'relay'],
    },
    {
      title: 'Reference',
      blurb: 'Keys, settings, files on disk, the window tool and fixes for common problems.',
      pages: ['shortcuts', 'configuration', 'vscode-reference', 'window-tool', 'troubleshooting'],
    },
  ],
  unlisted: {},
};

export default docs;
