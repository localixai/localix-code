/**
 * A code block's fence language as the editor's language id, pure: the short names Markdown
 * uses (`ts`, `py`, `sh`) mapped to the ids VS Code knows; an id the editor does not have falls
 * back to plain text.
 */

const ALIASES: Readonly<Record<string, string>> = {
  ts: 'typescript',
  tsx: 'typescriptreact',
  js: 'javascript',
  jsx: 'javascriptreact',
  mjs: 'javascript',
  cjs: 'javascript',
  py: 'python',
  rb: 'ruby',
  rs: 'rust',
  sh: 'shellscript',
  bash: 'shellscript',
  zsh: 'shellscript',
  shell: 'shellscript',
  console: 'shellscript',
  yml: 'yaml',
  md: 'markdown',
  'c++': 'cpp',
  cs: 'csharp',
  kt: 'kotlin',
  ps1: 'powershell',
  golang: 'go',
  dockerfile: 'dockerfile',
  text: 'plaintext',
  txt: 'plaintext',
}

export function languageId(fence: string | null, known: readonly string[]): string {
  if (fence === null) return 'plaintext'
  const name = fence.trim().toLowerCase()
  const id = ALIASES[name] ?? name
  return known.includes(id) ? id : 'plaintext'
}
