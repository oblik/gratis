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

const site = defineCollection({
  single: true,
  loader: file('src/data/site.json'),
  schema: {
    title: text(),
    intro: text(),
    logo: image(),
    builtWith: text({ label: 'Built with heading' }),
    hours: list(
      { day: text(), time: text({ localized: false }) },
      { label: 'Opening hours' },
    ),
  },
})

const authors = defineCollection({
  loader: glob({ pattern: '*.json', base: 'src/data/authors' }),
  schema: {
    name: text({ localized: false }),
    bio: markdown(),
  },
})

const tags = defineCollection({
  loader: file('src/data/tags.json'),
  schema: { label: text() },
})

const posts = defineCollection({
  loader: glob({ pattern: '*.json', base: 'src/data/posts' }),
  schema: {
    tabs: tabs({
      Content: {
        title: text(),
        body: markdown(),
      },
      Details: {
        meta: row({
          date: text({ localized: false }),
          kind: select(['article', 'note']),
          featured: boolean(),
        }),
        author: reference('authors'),
        tags: reference('tags', { multiple: true }),
        cover: image(),
      },
    }),
  },
})

const links = defineCollection({
  loader: file('src/data/links.json'),
  schema: {
    title: text(),
    url: text({ label: 'URL', localized: false }),
  },
})

const notes = defineCollection({
  loader: glob({ pattern: '*.md', base: 'src/data/notes' }),
  schema: {
    title: text(),
    body: markdown(),
  },
})

export const collections = { site, authors, tags, posts, links, notes }
