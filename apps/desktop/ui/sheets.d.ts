//! A page's style sheet, written as CSS and taken into its bundle as text (`with { type: 'text' }`),
//! which the page puts in its head with `Style`.

declare module '*.css' {
  const sheet: string
  export default sheet
}
