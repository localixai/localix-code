# The manifest's schema

`chrome-manifest.json` is the JSON Schema of a Chrome extension's `manifest.json` as SchemaStore
publishes it (`https://json.schemastore.org/chrome-manifest.json`, taken 2026-12-07). `bun run gen`
turns it into `src/generated/manifest-schema.ts` with flowapi; `src/manifest.ts` holds the
extension's manifest to both that type and its own closed one, so a key or a value the schema does
not accept fails to compile.

The schema is looser than Chrome: it leaves every object open and every permission list open to
any string, and it predates `side_panel`. The closed type in `src/manifest.ts`, written from
Chrome's manifest reference (developer.chrome.com/docs/extensions/reference/manifest), is the one
that keeps this extension's keys and permissions exact. Take a newer copy of the schema the same
way and run `bun run gen` again.
