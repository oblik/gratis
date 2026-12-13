# Content

## Collections

The schema is the set of collections the admin can edit. A collection is an Astro content collection declared with Gratis's `defineCollection`, which adds what a form needs:

- Field types, with labels.
- Whether a field is localized.
- How the form is laid out.
- Where the entries are stored.

It's editable whether or not any page renders it: tags without a tag page, or a `site` single that only feeds the navbar, are ordinary collections.

```ts
import {
  defineCollection,
  file,
  glob,
  markdown,
  reference,
  text,
} from 'gratis/astro'

const site = defineCollection({
  single: true,
  loader: file('src/data/site.json'),
  schema: { title: text() },
})

const posts = defineCollection({
  loader: glob({ pattern: '*.json', base: 'src/data/posts' }),
  schema: {
    title: text(),
    body: markdown(),
    tags: reference('tags', { multiple: true }),
  },
})
```

Fields are declared with Gratis builder functions rather than zod because an arbitrary zod schema (unions, transforms) can't be turned into a form and carries no label or layout. `defineCollection` derives the zod schema from them, so `astro check` and Astro's generated types keep working, and the build compiles them to `schema.json` for the admin. The vocabulary is deliberately small:

- Fields: text, markdown, image, boolean, select, reference, and list.
  - A reference stores the ID of another entry, or IDs with `multiple`, and the admin shows a picker over that collection. A page reads the entries themselves, so `post.author.name` is a dependency on the author.
  - A list is an array of objects of its own fields, which can hold lists in turn.
- Layout: tabs, sections, rows. They nest fields in the declaration, but not in the stored entry, so moving a field between tabs changes no content.

A link is a text field. A typed link field would need a picker over every page, and a page's URL is already derived from its entry, so a reference covers the internal case.

A collection declared with Astro's own `defineCollection` is ignored by Gratis, so a site adopts Gratis one collection at a time. The one rule is that a Gratis collection is read only through Gratis's getters; a read through `astro:content` shows up in the template pass as a sentinel with no scope and fails the build naming the page.

## Files

Entries are small files mirrored between the repo and the bucket. In the repo they're in whatever shape the loader reads:

- One JSON file per entry.
- One JSON file per collection, keyed by ID.
- One Markdown file per entry, with the fields in frontmatter and `body` as the body. The body is one value, so it's never localized: a site that translates its Markdown uses JSON entries instead.

Gratis ships its own `glob` and `file` loaders because it has to know where entries live in order to write them back, and Astro's don't expose their options. However, nothing on disk is Gratis-specific.

- `src/data/site.json` -> `/_gratis/content/site.json`
- `src/data/posts/hello.json` -> `/_gratis/content/posts/hello.json`
- `src/data/tags.json`, its `travel` key -> `/_gratis/content/tags/travel.json`

An entry file holds that entry's fields and nothing else; a localized field holds a locale map instead of a value (see [localization](localization.md)). IDs are what the loader gives them and double as route params, so they're slugs. Renaming one creates the entry under the new ID, points every reference to the old one at it, and deletes the old one, so the pages that showed it render again. Links typed into text and Markdown keep the old URL: finding them would mean parsing every value as a possible URL, for a rare event that an editor can follow up by hand.

Why many small files rather than one `content.json`:

- Optimistic locking becomes per entry, so editors on different entries never conflict.
- Files stay small however many entries and locales there are.
- Pull and deploy become plain file syncs.

The cost is one shared index, below.

In the bucket, every entry is an object of its own, whatever its shape in the repo. A per-collection file is only for the developer: a handful of tiny entries reads better as one file in Git, and a site already on Astro's `file()` keeps its data where it is. Only what works on the repo (the build, the dev server and pull) reads and writes it as one file, so editors on different entries of it never conflict either. Its key order isn't data: like any collection, it lists by ID unless a query sorts it, and every write sorts the file the same way.

The admin finds a collection's entries by listing its folder, so there is no entry index to keep in sync.

Markdown is rendered by Gratis's own implementation in every mode, never by Astro's remark pipeline, because the editor's browser has to produce the same HTML as the build. MDX is out.

## `routes.json`

The one index. It lists every page with its template, the object key it's written to, the entry it belongs to, and what the renderer has read while producing it:

```json
"/blog/hello": {
  "template": "/blog/[slug]",
  "file": "blog/hello/index.html",
  "entry": "posts/hello",
  "deps": {
    "entries": ["posts/hello", "site", "tags/astro"],
    "collections": { "posts": ["date"] }
  }
}
```

- `entries`: every entry whose fields appear on the page, through references and queries included. A change to any of them re-renders the page.
- `collections`: every collection the page queried, with the fields the query sorts or filters by. Creating or deleting an entry there, or changing one of those fields on any entry, re-renders it too.

Nothing is declared by hand: the build computes the dependencies by rendering every page in Node, and the admin recomputes them each time it renders one. That's what makes the fan-out on save exact and lets "re-render everything" rebuild the index from scratch.

It also records the build that wrote it, with the commit when the repo is a Git checkout, which is what to look at first when a live page differs from the repo.

The index is the only thing that knows which pages exist. The sitemap, the admin's page list and re-render-everything read it and nothing else. The sitemap is a pure function of it and the site's URL, so every save writes it again, and it never lists a page only the last build knew about, which is why it replaces `@astrojs/sitemap`. Each page carries its locale once the site has i18n, and the index carries a pending list used for recovery (see [editing](editing.md)). The locales themselves are in `schema.json`, which the admin needs in dev too, where there's no index.
