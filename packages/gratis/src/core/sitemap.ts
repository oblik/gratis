import type { Routes } from './routes.ts'

export const SITEMAP = 'sitemap.xml'

const xml = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

/**
 * The sitemap of every page in routes.json, at the URL its file is served at:
 * `blog/a/index.html` is `/blog/a/`. A function of routes.json alone, so a save
 * that adds or removes a page rewrites it, which a build-time sitemap can't
 * do.
 */
export function sitemapXml(routes: Routes, site: string) {
  const origin = site.replace(/\/+$/, '')
  const urls = Object.values(routes.pages)
    .filter((page) => page.file !== '404.html')
    .map((page) => ({
      loc: `${origin}/${page.file.replace(/(^|\/)index\.html$/, '$1')}`,
      lastmod: page.updated.slice(0, 10),
    }))
    .sort((a, b) => (a.loc < b.loc ? -1 : 1))
  return (
    '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
    urls
      .map(
        ({ loc, lastmod }) =>
          `  <url><loc>${xml(encodeURI(loc))}</loc>${lastmod ? `<lastmod>${lastmod}</lastmod>` : ''}</url>\n`,
      )
      .join('') +
    '</urlset>\n'
  )
}
