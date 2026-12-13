import { expect, test } from 'vitest'

import { sitemapXml } from './sitemap.ts'

test('lists every page but the 404 at the URL its file is served at', () => {
  const page = (file: string, updated = '') => ({
    template: '/',
    file,
    deps: { entries: [], collections: {} },
    updated,
  })
  expect(
    sitemapXml(
      {
        pages: {
          '/': page('index.html', '2026-12-01T10:00:00.000Z'),
          '/es/blog/ñ': page('es/blog/ñ/index.html'),
          '/a&b': page('a&b.html'),
          '/404': page('404.html'),
        },
        _pending: [],
      },
      'https://example.com/',
    ),
  ).toBe(`<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url><loc>https://example.com/</loc><lastmod>2026-12-01</lastmod></url>
  <url><loc>https://example.com/a&amp;b.html</loc></url>
  <url><loc>https://example.com/es/blog/%C3%B1/</loc></url>
</urlset>
`)
})
