import { afterEach, beforeEach, expect, test } from 'vitest'

import { entryFrom, type Index } from './entries.ts'
import { i18nOf } from './locales.ts'
import { state } from './state.ts'

beforeEach(() => {
  state().i18n = i18nOf({
    locales: ['en', 'es'],
    defaultLocale: 'en',
    routing: {
      prefixDefaultLocale: false,
      redirectToDefaultLocale: false,
      fallbackType: 'redirect',
    },
  })
  state().collections = {
    authors: {
      single: false,
      label: 'Authors',
      source: 'src/data/authors/',
      fields: { name: { type: 'text', label: 'Name' } },
    },
    posts: {
      single: false,
      label: 'Posts',
      source: 'src/data/posts/',
      fields: {
        title: { type: 'text', label: 'Title', localized: true },
        body: { type: 'markdown', label: 'Body', localized: true },
        author: { type: 'reference', label: 'Author', collection: 'authors' },
        tags: {
          type: 'reference',
          label: 'Tags',
          collection: 'authors',
          multiple: true,
        },
        links: {
          type: 'list',
          label: 'Links',
          fields: { label: { type: 'text', label: 'Label', localized: true } },
        },
      },
    },
  }
})
afterEach(() => {
  state().i18n = undefined
  state().collections = {}
})

const index: Index = new Map([
  [
    'authors',
    new Map<string, Record<string, unknown>>([['jo', { name: 'Jo' }]]),
  ],
  [
    'posts',
    new Map<string, Record<string, unknown>>([
      [
        'a',
        {
          title: { en: 'Hello', es: 'Hola' },
          body: { en: '*Hi*', es: '' },
          author: 'jo',
          tags: ['jo', 'gone'],
          links: [{ label: { en: 'Home', es: 'Inicio' } }],
          date: '2026-01-01',
        },
      ],
    ]),
  ],
])

test("an entry's fields are read in the locale of the page reading them", async () => {
  // Like an entry that getStaticPaths passes as a prop, outside any page.
  const post = entryFrom(index, 'posts', 'a') as Record<string, any>
  expect(post.title).toBe('Hello')
  await state().locale.run('es', async () => {
    await Promise.resolve()
    expect(post.title).toBe('Hola')
    expect(post.body).toBe('<p><em>Hi</em></p>\n')
    expect(post.links[0].label).toBe('Inicio')
    expect(post.date).toBe('2026-01-01')
  })
})

test('a reference is the entry it points to, and a missing one is left out', () => {
  const post = entryFrom(index, 'posts', 'a') as Record<string, any>
  expect(post.author).toMatchObject({
    id: 'jo',
    collection: 'authors',
    name: 'Jo',
  })
  expect(post.tags.map((tag: { id: string }) => tag.id)).toStrictEqual(['jo'])
  expect(entryFrom(index, 'posts', 'b')).toBe(undefined)
})
