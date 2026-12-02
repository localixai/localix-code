//! A page's picture, written as SVG and taken into its bundle as text (`with { type: 'text' }`),
//! which the page puts in its markup as it is.

declare module '*.svg' {
  const picture: string
  export default picture
}
