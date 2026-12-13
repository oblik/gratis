# TODO

Rough order. What's done is whatever the code does; see [CLAUDE.md](CLAUDE.md) for where things are.

Nothing open.

Maybe later:

- Type-check the example site with `@astrojs/ts-content-mapper` and TypeScript 7.1, dropping `astro check` and its pinned TypeScript 6: add `contentMappers: [{ package: '@astrojs/ts-content-mapper', extensions: ['.astro'] }]` to the example's `tsconfig.json` and run `tsc --noEmit --runExternalCode`. With 7.1.1-rc it reports no errors and catches a `.slice()` after `getCollection`.
- Custom order, opted into per collection (entries are in ID order otherwise): an index whose array is the order, or a fractional `sort` field on each entry
- other SSGs with plain HTML output (Eleventy, Hugo; Next.js duplicates content in a hydration payload, so probably never)
- R2 and other S3-compatible stores (no versioning, no `index.html` rewriting, shared tokens)
- CloudFront (caches HTML, so a save would create invalidations with the editor's own key)
- optional hardening adapters for auth in front of `/admin/`
- localized slugs
- Passkeys through the WebAuthn PRF extension instead of passwords (see the auth notes)
- Hooks for sites to extend the admin, like a field computed on save; WebMCP, since the whole site is edited in the browser
- `srcset` variants of uploads, if one 2400-pixel WebP stops being enough
- Versions of the site side by side under a prefix in the bucket, like `/v2/`, with a switcher in the admin; publishing one is copying a prefix

Decided against:

- A configurable `/admin/` path: the login blobs are what an attacker needs, and they're named by username, so the defense is usernames that aren't guessable.
- Auth in `astro dev`: dev edits the repo's own files, and `gratis preview` exercises the real login.
- Random IDs: IDs are slugs, and renaming one updates every reference.
- Per-file content hashes in `routes.json`: deploys never overwrite content and catch up on edits made during the build, and `routes.json` records the build's commit.
