# Gratis

An admin for Astro sites hosted in an S3 bucket behind Cloudflare. Editors change content in the browser, which re-renders the affected pages and writes them straight to the bucket: no server, no functions, no build pipeline.

This guide takes an Astro site from zero to an editor saving changes on the live site.

## Install

Node 24 or newer and Astro 7.

```bash
npm install gratis
```

```ts
// astro.config.ts
import { defineConfig } from 'astro/config'
import gratis from 'gratis'

export default defineConfig({
  site: 'https://www.example.com',
  integrations: [gratis()],
})
```

With `site` set, the build and every save write `sitemap.xml`, so remove `@astrojs/sitemap` if you use it: it would list the pages of the last build only.

## Collections

Declare editable collections with Gratis's `defineCollection` and field builders instead of Astro's `defineCollection` and zod. Collections declared with Astro's own stay plain Astro collections, so a site can adopt Gratis one collection at a time.

```ts
// src/content.config.ts
import {
  boolean,
  defineCollection,
  file,
  glob,
  image,
  list,
  markdown,
  reference,
  row,
  select,
  tabs,
  text,
} from 'gratis/astro'

// A single: one entry, one form, like the site's title or opening hours.
const site = defineCollection({
  single: true,
  loader: file('src/data/site.json'),
  schema: {
    title: text(),
    logo: image(),
    hours: list({ day: text(), time: text() }, { label: 'Opening hours' }),
  },
})

// One JSON file per entry, named by ID.
const posts = defineCollection({
  loader: glob({ pattern: '*.json', base: 'src/data/posts' }),
  schema: {
    tabs: tabs({
      Content: { title: text(), body: markdown() },
      Details: {
        meta: row({ date: text(), kind: select(['article', 'note']) }),
        featured: boolean(),
        author: reference('authors'),
        tags: reference('tags', { multiple: true }),
        cover: image(),
      },
    }),
  },
})

// One Markdown file per entry: the fields in frontmatter, `body` below it.
const notes = defineCollection({
  loader: glob({ pattern: '*.md', base: 'src/data/notes' }),
  schema: { title: text(), body: markdown() },
})

// One JSON file for the whole collection, keyed by ID.
const tags = defineCollection({
  loader: file('src/data/tags.json'),
  schema: { label: text() },
})

export const collections = { site, posts, notes, tags /* , authors */ }
```

| Field                   | Stores                                    | In a page                    |
| ----------------------- | ----------------------------------------- | ---------------------------- |
| `text()`                | a string; `{ multiline: true }` for a box | a string                     |
| `markdown()`            | Markdown                                  | HTML, for `set:html`         |
| `image()`               | a URL under `/uploads/`, or `''`          | a string                     |
| `boolean()`             | `true` or `false`                         | a boolean                    |
| `select(options)`       | one of `options`                          | a string                     |
| `reference(collection)` | an entry's ID, or `''`                    | that entry, or `undefined`   |
| `…, { multiple: true }` | IDs                                       | those entries, in that order |
| `list(fields)`          | an array of objects with `fields`         | that array                   |

Every field takes `label` (the key, made readable, by default) and `localized`. Layout doesn't change the stored shape: `row(fields)`, `section(label, fields)` and `tabs({ Label: fields })` only arrange the form.

Images are converted to WebP and scaled down to 2400 pixels in the editor's browser before they're uploaded, except SVGs and GIFs. Uploads are named by their content, so they're cached forever, and they belong to the bucket: put the ones the repo needs in `public/uploads/`.

## Pages

Read Gratis collections only through Gratis's `getEntry` and `getCollection`, and use `Each` and `If` instead of `.map()` and `&&` around content:

```astro
---
import { Each, getCollection, getEntry, If } from 'gratis/astro'

export async function getStaticPaths() {
  const posts = await getCollection('posts')
  return posts.map((post) => ({ params: { slug: post.id }, props: { post } }))
}

const { post } = Astro.props
const site = await getEntry('site')
const latest = await getCollection('posts', { sort: '-date', limit: 3 })
---

<title>{post.title} · {site.title}</title>
<If when={post.cover}>
  <img src={post.cover} alt="" />
</If>
<article set:html={post.body} />
<If when={post.author}>
  <p>By {post.author?.name}</p>
</If>
<ul>
  <Each of={latest}>
    {(p) => (
      <li>
        <a href={`/blog/${p.id}/`}>{p.title}</a>
      </li>
    )}
  </Each>
</ul>
```

The build renders each page twice: once as usual, and once with markers where the content goes, which becomes the template the editor's browser fills. So the admin can only reproduce what it can see:

- Put a value in the page as it is. `post.title.toUpperCase()` builds fine, but the editor's save writes the title as typed.
- Branch with `<If when={…}>`, not with `cond && …` or a ternary.
- Filter, sort and cut in the query: `getCollection('posts', { where: { featured: true }, sort: '-date', limit: 3 })`. The result's `.filter()`, `.sort()` and `.slice()` are type errors.
- Loop with `<Each of={…}>` over a query, a `list()` field or a `reference(…, { multiple: true })`.
- No content in `<script>` or `<style>`.
- A framework component gets content through props only if it's `client:only`, and otherwise as children.

`astro build` warns about any page the admin would render differently, and fails on what it can't handle at all.

## Locales

Set `i18n` in the Astro config and text and Markdown fields hold a value per locale, while other fields hold one value for all; `localized` overrides either. Build a page per locale with `locales()` in `getStaticPaths`, under a `[...lang]` route param:

```ts
return locales().flatMap((lang) =>
  posts.map((post) => ({ params: { lang, slug: post.id }, props: { post } })),
)
```

`currentLocale()` gives the page's locale, for `<html lang>`, and `localePath('/about/')` the path in it. A value missing in a locale falls back to the default locale's.

## Developing

`astro dev` serves the admin at `/admin/` with no login, writing the content files in the repo, so editing content there is like editing the files by hand.

To try the real thing without AWS, `gratis deploy --local` builds into a local bucket, `.gratis/bucket/` (add `.gratis/` to `.gitignore`), and `gratis preview` serves it with the login and save of production, as `admin` / `gratis-preview`. `gratis pull --local` brings the edits back into the repo.

## Going live

You need an AWS account and a domain on Cloudflare. The bucket is named after the site's hostname.

1. Put AWS credentials allowed to manage S3 and IAM in the environment or in a gitignored `.env` in the project: `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY` and `AWS_REGION`. For the Cloudflare part, add `CLOUDFLARE_API_TOKEN`, a token that can edit the zone's DNS and Configuration Rules.
2. `gratis setup --bucket www.example.com` creates the bucket with website hosting, versioning, public reads and CORS for the admin, then a proxied DNS record and a rule setting SSL to Flexible for this hostname only. Without the Cloudflare token it prints what to set up by hand. It's safe to run again.
3. `gratis editor add <username> --bucket www.example.com` creates an IAM user that can only touch this bucket, and prints a password. Send it and `https://www.example.com/admin/` to the editor; in the admin, Account changes the password and shows a login link for a password manager. Running it again for the same editor issues a new key and password, which is also how to reset one.
4. `gratis deploy --bucket www.example.com` pulls the bucket's content, builds, and uploads.

From then on the bucket owns the content: every deploy first pulls what editors changed into the repo, never overwrites their files, and afterwards re-renders the pages whose content changed while it built. Run `gratis pull --bucket …` and commit to keep the repo's copy current; whether to commit content at all is your choice, since the bucket keeps it, with every version.

`gratis editor remove <username>` revokes an editor, `gratis editor list` lists them, and `gratis teardown --bucket … --confirm …` deletes the bucket, every version in it, its editors and the Cloudflare record.

## Security

Each editor's AWS key is in the bucket, encrypted with their password, and the bucket is public, so a weak password can be guessed offline: the admin requires 12 characters, and the generated ones are random. Editors are trusted with the whole bucket, the pages included. That's the right trade for a small business's site and the wrong one for anything handling money or personal data.
