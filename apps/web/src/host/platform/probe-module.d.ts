/**
 * The page probe's text, as the hands' own build gives it to the page's build (`probeBuild` of
 * `@localix-code/hands/build`, in each of this page's Vite configs).
 */
declare module 'virtual:localix-hands-probe' {
  const source: string
  export default source
}
