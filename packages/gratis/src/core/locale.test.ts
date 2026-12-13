import { expect, test } from 'vitest'

import {
  editableFields,
  localeOf,
  localize,
  localizePath,
  unlocalizeFile,
} from './locale.ts'
import type { Collection } from './schema.ts'

const i18n = {
  locales: ['en', 'es'],
  defaultLocale: 'en',
  prefixDefaultLocale: false,
}

test('a missing or empty translation falls back to the default locale', () => {
  const title = { en: 'Hello', es: 'Hola', de: '' }
  expect(localize(title, 'es', i18n)).toBe('Hola')
  expect(localize(title, 'de', i18n)).toBe('Hello')
  expect(localize(title, 'fr', i18n)).toBe('Hello')
  // A plain value is the same in every locale.
  expect(localize('Hello', 'es', i18n)).toBe('Hello')
  expect(localize(['a'], 'es', i18n)).toStrictEqual(['a'])
})

test('the locale is the first segment of a path when that is a prefix', () => {
  expect(localeOf(i18n, '/es/about')).toBe('es')
  expect(localeOf(i18n, 'es/index.html')).toBe('es')
  expect(localeOf(i18n, '/about')).toBe('en')
  // The default locale has no prefix unless prefixDefaultLocale is set.
  expect(localeOf(i18n, '/en/about')).toBe('en')
  expect(localeOf(i18n, '/establish')).toBe('en')
  expect(localizePath(i18n, '/', 'es')).toBe('/es')
  expect(localizePath(i18n, '/about', 'en')).toBe('/about')
  const prefixed = { ...i18n, prefixDefaultLocale: true }
  expect(localizePath(prefixed, '/about', 'en')).toBe('/en/about')
  expect(unlocalizeFile(prefixed, 'en/about/index.html')).toBe(
    'about/index.html',
  )
})

test('editableFields puts every field in the shape the schema says', () => {
  const collection: Collection = {
    single: true,
    label: 'Site',
    source: 'src/data/site.json',
    fields: {
      title: { type: 'text', label: 'Title', localized: true },
      tagline: { type: 'text', label: 'Tagline', localized: true },
      url: { type: 'text', label: 'URL' },
      draft: { type: 'boolean', label: 'Draft' },
    },
  }
  expect(
    editableFields(
      collection.fields,
      { title: 'Hi', url: { en: '/en', es: '/es' }, draft: true },
      i18n,
    ),
  ).toStrictEqual({ title: { en: 'Hi' }, tagline: {}, url: '/en', draft: true })
})
