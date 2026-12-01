import { afterEach, beforeEach, expect, test } from 'vitest'

import {
  currentLocale,
  i18nOf,
  localePath,
  locales,
  withLocalizedFields,
} from './locales.ts'
import { state } from './state.ts'

beforeEach(() => {
  state().i18n = i18nOf({
    locales: ['en', { path: 'es', codes: ['es', 'es-ES'] }],
    defaultLocale: 'en',
    routing: {
      prefixDefaultLocale: false,
      redirectToDefaultLocale: false,
      fallbackType: 'redirect',
    },
  })
})
afterEach(() => {
  delete process.env.GRATIS_MODE
  state().i18n = undefined
})

test('locales() gives a lang param per locale, and one in the template pass', () => {
  expect(locales()).toStrictEqual([undefined, 'es'])
  process.env.GRATIS_MODE = 'template'
  expect(locales()).toStrictEqual([undefined])
})

test("the page's locale and its paths are sentinels in the template pass", async () => {
  await state().locale.run('es', async () => {
    expect(currentLocale()).toBe('es')
    expect(localePath('/blog/')).toBe('/es/blog/')
    expect(localePath('/', 'en')).toBe('/')
    process.env.GRATIS_MODE = 'template'
    expect(currentLocale()).toBe('{{gratis:page:locale}}')
    expect(localePath('/blog/')).toBe('{{gratis:page:prefix}}/blog/')
  })
})

test("an entry's localized fields are read in the locale of the page reading them", async () => {
  // Like an entry that getStaticPaths passes as a prop, outside any page.
  const post = withLocalizedFields(
    { id: 'a' },
    { title: { en: 'Hello', es: 'Hola' }, date: '2026-01-01' },
  ) as Record<string, unknown>
  expect(post.title).toBe('Hello')
  await state().locale.run('es', async () => {
    await Promise.resolve()
    expect({ ...post }).toStrictEqual({
      id: 'a',
      title: 'Hola',
      date: '2026-01-01',
    })
  })
})
