import { JSDOM } from 'jsdom'
import { describe, expect, test } from 'vitest'

import type { Collection } from '../schema.ts'
import type { Query } from './query.ts'
import { render } from './render.ts'
import { formatList } from './sentinels.ts'

const { DOMParser } = new JSDOM('').window
const template =
  '<!DOCTYPE html><html><head><meta property="og:title" content="{{gratis:entry:site:title}}"><title>{{gratis:entry:site:title}} · Home</title></head><body><h1>{{gratis:entry:site:title}}</h1></body></html>'

test('fills text nodes, attributes and <title>, escaping through the DOM', () => {
  const { html, deps } = render(
    template,
    { content: { site: { title: 'A & B <i>"q"</i>' } } },
    { DOMParser },
  )
  expect(html).toBe(
    '<!DOCTYPE html><html><head><meta property="og:title" content="A &amp; B <i>&quot;q&quot;</i>"><title>A &amp; B &lt;i&gt;"q"&lt;/i&gt; · Home</title></head><body><h1>A &amp; B &lt;i&gt;"q"&lt;/i&gt;</h1></body></html>',
  )
  expect(deps).toStrictEqual({ entries: ['site'], collections: {} })
})

test('a missing value renders empty', () => {
  const { html } = render(template, { content: {} }, { DOMParser })
  expect(html).toMatch(/<h1><\/h1>/)
})

const posts = {
  site: { title: 'Blog' },
  'posts/a': { title: 'A', date: '2026-01-01', featured: true },
  'posts/b': { title: 'B <b>', date: '2026-03-01', featured: false },
  'posts/c': { title: 'C', date: '2026-02-01', featured: false },
}
const body = (html: string) => html.match(/<body>([\s\S]*)<\/body>/)![1]

test('an each over a query clones its item per entry, in query order, with conditionals per item', () => {
  const list =
    '<!DOCTYPE html><html><head></head><body><ul><!--gratis:each query:posts {"sort":"-date","limit":2}--><li><a href="/blog/{{gratis:item:id}}/">{{gratis:item:title}}</a><!--gratis:if item:featured--><b>!</b><!--/gratis:if--></li><!--/gratis:each--></ul></body></html>'
  const { html, deps } = render(list, { content: posts }, { DOMParser })
  expect(body(html)).toBe(
    '<ul><li><a href="/blog/b/">B &lt;b&gt;</a></li><li><a href="/blog/c/">C</a></li></ul>',
  )
  expect(deps).toStrictEqual({
    entries: ['posts/b', 'posts/c'],
    collections: { posts: ['date'] },
  })
  const all = render(
    list.replace(',"limit":2', '').replace('"-date"', '"date"'),
    { content: posts },
    { DOMParser },
  )
  expect(body(all.html)).toBe(
    '<ul><li><a href="/blog/a/">A</a><b>!</b></li><li><a href="/blog/c/">C</a></li><li><a href="/blog/b/">B &lt;b&gt;</a></li></ul>',
  )
})

test('a query filters by equality and an empty result leaves nothing', () => {
  const list =
    '<!DOCTYPE html><html><head></head><body><ul><!--gratis:each query:posts {"where":{"featured":true}}--><li>{{gratis:item:title}}</li><!--/gratis:each--></ul></body></html>'
  const { html, deps } = render(list, { content: posts }, { DOMParser })
  expect(body(html)).toBe('<ul><li>A</li></ul>')
  expect(deps.collections).toStrictEqual({ posts: ['featured'] })
  expect(
    body(render(list, { content: { site: {} } }, { DOMParser }).html),
  ).toBe('<ul></ul>')
})

test('route sentinels read the page entry, and a false if removes its content', () => {
  const page =
    '<!DOCTYPE html><html><head><title>{{gratis:route:title}} · {{gratis:entry:site:title}}</title></head><body><!--gratis:if route:featured--><p>Featured</p><!--/gratis:if--><h1>{{gratis:route:title}}</h1></body></html>'
  const b = render(page, { content: posts, entry: 'posts/b' }, { DOMParser })
  expect(b.html).toBe(
    '<!DOCTYPE html><html><head><title>B &lt;b&gt; · Blog</title></head><body><h1>B &lt;b&gt;</h1></body></html>',
  )
  expect(b.deps).toStrictEqual({
    entries: ['posts/b', 'site'],
    collections: {},
  })
  expect(
    render(page, { content: posts, entry: 'posts/a' }, { DOMParser }).html,
  ).toMatch(/<body><p>Featured<\/p><h1>A<\/h1>/)
  expect(() => render(page, { content: posts }, { DOMParser })).toThrow(
    /no entry of its own/,
  )
})

test('a value that looks like a sentinel is never read again', () => {
  const content = {
    site: { title: '{{gratis:entry:site:secret}}', secret: 'leaked' },
    'posts/a': { title: '{{gratis:item:secret}}', secret: 'leaked' },
  }
  const page =
    '<!DOCTYPE html><html><head></head><body><h1>{{gratis:entry:site:title}}</h1><!--gratis:each query:posts--><p>{{gratis:item:title}}</p><!--/gratis:each--></body></html>'
  const { html } = render(page, { content }, { DOMParser })
  expect(html).not.toMatch(/leaked/)
})

// An island as Astro writes it, with its props in [type, value] pairs, on a
// page of its own, and the props a render gives it.
const islandTag = (props: object, children = '') =>
  `<astro-island client="only" props="${JSON.stringify(props).replace(/&/g, '&amp;').replace(/"/g, '&quot;')}">${children}</astro-island>`
const page = (body: string) =>
  `<!DOCTYPE html><html><head></head><body>${body}</body></html>`
const island = (props: object, children?: string) =>
  page(islandTag(props, children))
const props = (html: string) =>
  JSON.parse(
    new DOMParser()
      .parseFromString(html, 'text/html')
      .querySelector('astro-island')!
      .getAttribute('props')!,
  )

test("an island's props are filled as JSON, with each value's own type", () => {
  const content = {
    site: { title: 'Blog' },
    'posts/a': { title: 'Say "hi" \\ there\nnow', featured: false },
  }
  const { html } = render(
    island({
      title: [0, '{{gratis:route:title}}'],
      featured: [0, '{{gratis:route:featured}}'],
      byline: [0, 'On {{gratis:entry:site:title}}: {{gratis:route:title}}'],
      tags: [1, [[0, '{{gratis:route:featured}}']]],
      missing: [0, '{{gratis:route:subtitle}}'],
      date: [3, '2026-01-01T00:00:00.000Z'],
    }),
    { content, entry: 'posts/a' },
    { DOMParser },
  )
  expect(props(html)).toStrictEqual({
    title: [0, 'Say "hi" \\ there\nnow'],
    featured: [0, false],
    byline: [0, 'On Blog: Say "hi" \\ there\nnow'],
    tags: [1, [[0, false]]],
    missing: [0],
    date: [3, '2026-01-01T00:00:00.000Z'],
  })
})

// The template pass stands for a getCollection result with a single entry,
// which is also the page's own entry. In an island's props, that entry carries
// the list's query.
const standIn = (query: Query) => ({
  id: [0, 'gratis-placeholder-posts'],
  collection: [0, 'posts'],
  title: [0, '{{gratis:route:title}}'],
  featured: [0, '{{gratis:route:featured}}'],
  'gratis:list': [0, formatList({ collection: 'posts', query })],
})

test("a list in an island's props, a single stand-in entry in the template, becomes the entries its query matches", () => {
  const { html, deps } = render(
    island({ posts: [1, [[0, standIn({ sort: '-date', limit: 2 })]]] }),
    { content: posts },
    { DOMParser },
  )
  expect(props(html)).toStrictEqual({
    posts: [
      1,
      [
        [
          0,
          {
            id: [0, 'b'],
            collection: [0, 'posts'],
            title: [0, 'B <b>'],
            featured: [0, false],
          },
        ],
        [
          0,
          {
            id: [0, 'c'],
            collection: [0, 'posts'],
            title: [0, 'C'],
            featured: [0, false],
          },
        ],
      ],
    ],
  })
  expect(deps).toStrictEqual({
    entries: ['posts/b', 'posts/c'],
    collections: { posts: ['date'] },
  })
})

test("the stand-in entry alone in an island's props is the page's own entry", () => {
  const own = render(
    island({ post: [0, standIn({})], open: [0, true] }),
    { content: posts, entry: 'posts/a' },
    { DOMParser },
  )
  expect(props(own.html)).toStrictEqual({
    post: [
      0,
      {
        id: [0, 'a'],
        collection: [0, 'posts'],
        title: [0, 'A'],
        featured: [0, true],
      },
    ],
    open: [0, true],
  })
  expect(own.deps.entries).toStrictEqual(['posts/a'])
})

test("an <Each>'s item in an island's props is the entry of each match", () => {
  const item = {
    id: [0, '{{gratis:item:id}}'],
    collection: [0, 'posts'],
    title: [0, '{{gratis:item:title}}'],
  }
  const { html } = render(
    page(
      `<!--gratis:each query:posts {"where":{"featured":false}}-->${islandTag({ post: [0, item] })}<!--/gratis:each-->`,
    ),
    { content: posts },
    { DOMParser },
  )
  const doc = new DOMParser().parseFromString(html, 'text/html')
  expect(
    [...doc.querySelectorAll('astro-island')].map(
      (island) => JSON.parse(island.getAttribute('props')!).post[1].title,
    ),
  ).toStrictEqual([
    [0, 'B <b>'],
    [0, 'C'],
  ])
})

test("an island's children are filled, also in the <template> Astro puts them in when it doesn't render the island", () => {
  const { html } = render(
    island(
      {},
      '<template data-astro-template><p>{{gratis:route:title}}</p><!--gratis:each query:posts {"where":{"featured":true}}--><i>{{gratis:item:title}}</i><!--/gratis:each--></template>',
    ),
    { content: posts, entry: 'posts/b' },
    { DOMParser },
  )
  expect(body(html)).toBe(
    '<astro-island client="only" props="{}"><template data-astro-template=""><p>B &lt;b&gt;</p><i>A</i></template></astro-island>',
  )
})

test("fills a page in its locale, falling back to the default locale's value", () => {
  const i18n = {
    locales: ['en', 'es'],
    defaultLocale: 'en',
    prefixDefaultLocale: false,
  }
  const content = {
    site: { title: { en: 'Blog', es: 'Bitácora' } },
    'posts/a': { title: { en: 'Apple', es: 'Manzana' }, rank: 2 },
    'posts/b': { title: { en: 'Banana' }, rank: 1 },
  }
  const page = (locale: string) =>
    render(
      `<html lang="{{gratis:page:locale}}"><body><a href="{{gratis:page:prefix}}/">{{gratis:entry:site:title}}</a><!--${`gratis:each ${formatList({ collection: 'posts', query: { sort: 'title' } })}`}--><i>{{gratis:item:title}}</i><!--/gratis:each--></body></html>`,
      { content, locale, i18n },
      { DOMParser },
    ).html
  expect(page('en')).toBe(
    '<html lang="en"><head></head><body><a href="/">Blog</a><i>Apple</i><i>Banana</i></body></html>',
  )
  // The query sorts by the Spanish titles, and `b` has none of its own.
  expect(page('es')).toBe(
    '<html lang="es"><head></head><body><a href="/es/">Bitácora</a><i>Banana</i><i>Manzana</i></body></html>',
  )
})

describe('fields beyond text', () => {
  const collections: Record<string, Collection> = {
    site: {
      single: true,
      label: 'Site',
      source: 'src/data/site.json',
      fields: {
        hours: {
          type: 'list',
          label: 'Hours',
          fields: {
            day: { type: 'text', label: 'Day', localized: true },
            note: { type: 'markdown', label: 'Note' },
          },
        },
      },
    },
    authors: {
      single: false,
      label: 'Authors',
      source: 'src/data/authors/',
      fields: { name: { type: 'text', label: 'Name' } },
    },
    tags: {
      single: false,
      label: 'Tags',
      source: 'src/data/tags.json',
      fields: { label: { type: 'text', label: 'Label' } },
    },
    posts: {
      single: false,
      label: 'Posts',
      source: 'src/data/posts/',
      fields: {
        title: { type: 'text', label: 'Title' },
        body: { type: 'markdown', label: 'Body' },
        author: { type: 'reference', label: 'Author', collection: 'authors' },
        tags: {
          type: 'reference',
          label: 'Tags',
          collection: 'tags',
          multiple: true,
        },
      },
    },
  }
  const content = {
    site: {
      hours: [
        { day: { en: 'Mon', es: 'Lun' }, note: '**9**–5' },
        { day: { en: 'Tue', es: '' }, note: '' },
      ],
    },
    'authors/jo': { name: 'Jo' },
    'tags/a': { label: 'Alpha' },
    'tags/b': { label: 'Beta' },
    'posts/one': {
      title: 'One',
      body: '# Hi\n\nSome *text* {{gratis:entry:site:hours}}',
      author: 'jo',
      tags: ['b', 'a', 'gone'],
    },
    'posts/two': { title: 'Two', body: '', author: '', tags: [] },
  }
  const i18n = {
    locales: ['en', 'es'],
    defaultLocale: 'en',
    prefixDefaultLocale: false,
  }

  test('a reference reads the entry it points to, and an empty one reads nothing', () => {
    const template = page(
      '<p>{{gratis:route:author.name}}|{{gratis:route:author.id}}</p>',
    )
    const one = render(
      template,
      { content, collections, entry: 'posts/one' },
      { DOMParser },
    )
    expect(body(one.html)).toBe('<p>Jo|jo</p>')
    expect(one.deps.entries).toStrictEqual(['authors/jo', 'posts/one'])
    const two = render(
      template,
      { content, collections, entry: 'posts/two' },
      { DOMParser },
    )
    expect(body(two.html)).toBe('<p>|</p>')
  })

  test('an each over references lists the entries in the stored order, skipping missing ones', () => {
    const template = page(
      '<ul><!--gratis:each route:tags--><li>{{gratis:item:label}}</li><!--/gratis:each--></ul><!--gratis:if route:tags--><p>tagged</p><!--/gratis:if-->',
    )
    const one = render(
      template,
      { content, collections, entry: 'posts/one' },
      { DOMParser },
    )
    expect(body(one.html)).toBe(
      '<ul><li>Beta</li><li>Alpha</li></ul><p>tagged</p>',
    )
    expect(one.deps.entries).toStrictEqual([
      'posts/one',
      'tags/a',
      'tags/b',
      'tags/gone',
    ])
    const two = render(
      template,
      { content, collections, entry: 'posts/two' },
      { DOMParser },
    )
    expect(body(two.html)).toBe('<ul></ul>')
  })

  test('an each over a list field repeats its items, localized and with Markdown', () => {
    const template = page(
      '<dl><!--gratis:each entry:site:hours--><dt>{{gratis:item:day}}</dt><dd><!--gratis:html item:note--></dd><!--/gratis:each--></dl>',
    )
    const es = render(
      template,
      { content, collections, i18n, locale: 'es' },
      { DOMParser },
    )
    expect(body(es.html)).toBe(
      '<dl><dt>Lun</dt><dd><p><strong>9</strong>–5</p>\n</dd><dt>Tue</dt><dd></dd></dl>',
    )
    expect(es.deps.entries).toStrictEqual(['site'])
  })

  test('nested eaches read their own item and the ones around them', () => {
    const template = page(
      '<!--gratis:each query:posts--><h2>{{gratis:item:title}}</h2><!--gratis:each item:tags--><i>{{gratis:item1:label}} of {{gratis:item:title}}</i><!--/gratis:each--><!--/gratis:each-->',
    )
    const { html, deps } = render(
      template,
      { content, collections },
      { DOMParser },
    )
    expect(body(html)).toBe(
      '<h2>One</h2><i>Beta of One</i><i>Alpha of One</i><h2>Two</h2>',
    )
    expect(deps.collections).toStrictEqual({ posts: [] })
  })

  test('a Markdown field becomes elements, whose text is never read for sentinels', () => {
    const template = page('<article><!--gratis:html route:body--></article>')
    const { html } = render(
      template,
      { content, collections, entry: 'posts/one' },
      { DOMParser },
    )
    expect(body(html)).toBe(
      '<article><h1>Hi</h1>\n<p>Some <em>text</em> {{gratis:entry:site:hours}}</p>\n</article>',
    )
  })

  test('a Markdown field in an island’s props is its HTML', () => {
    const { html } = render(
      island({ body: [0, '<!--gratis:html route:body-->'] }),
      { content, collections, entry: 'posts/two' },
      { DOMParser },
    )
    expect(props(html)).toStrictEqual({ body: [0, ''] })
  })
})
