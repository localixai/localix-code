/**
 * What the build and Obsidian give the plugin with no types of their own: the built page as text
 * (`scripts/build.ts`), and the little of Electron's module and of the frame's vault that is used.
 */
declare module 'virtual:localix-page' {
  export const script: string
  export const style: string
  /** The lab's mark, as an SVG file. */
  export const mark: string
}

declare module 'electron' {
  export const clipboard: { writeText: (text: string) => void }
  export const shell: { showItemInFolder: (path: string) => void }
}
