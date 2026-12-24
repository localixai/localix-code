# Store images

What the Chrome Web Store shows of Localix Code for Chrome: `screenshots/` at 1280×800 and the
promo tiles in `promo/`. Dark only, the lab's bird as the mark.

- **Screenshots** are a real Chrome window with the extension on a made-up shop's pages. The store
  takes 1280×800 at most and a Retina screen draws it twice as large, so the window is small
  (1040×650 points, the page at 75 %) and its words come out large; PNG, never JPEG,
  a little sharpened after it is reduced, and marked 144 dpi so that macOS opens it sharp.
- **The icon** (`public/icons/`) is the lab's bird, from its vector, on a dark tile with round
  corners, drawn for each size: the smaller the size, the more of the tile it fills.
- **Promo tiles** are `promo/promo-source.html`, its `#small` section captured at 440×280 and its
  `#marquee` at 1400×560, scale 1, in Chrome. The marquee shows the first screenshot.

`docs/store-listing.md` says which image goes where; `docs/release-checklist.md` asks for each
to be looked at before it is uploaded.
