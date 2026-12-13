// The admin's save path end to end against the live bucket, minus the form: log
// in with the published blob, save the `site` single, check the website, then
// check a stale save conflicts. Restores the original title at the end.

import { JSDOM } from 'jsdom'

import {
  decryptCredentials,
  type AuthBlob,
} from '../packages/gratis/src/core/auth.ts'
import { saveEntry } from '../packages/gratis/src/core/save.ts'
import { loadSite, readEntry } from '../packages/gratis/src/core/site.ts'
import {
  ConflictError,
  createCache,
  createStorage,
} from '../packages/gratis/src/core/storage.ts'

const {
  GRATIS_SITE = 'demo.gratis.build',
  AWS_REGION,
  GRATIS_EDITOR_PASSWORD,
} = process.env
if (!GRATIS_EDITOR_PASSWORD) throw new Error('set GRATIS_EDITOR_PASSWORD')
const origin =
  process.argv[2] ??
  `http://${GRATIS_SITE}.s3-website.${AWS_REGION}.amazonaws.com`
const { DOMParser } = new JSDOM('').window

const blob = (await (
  await fetch(`${origin}/_gratis/auth/admin.json`)
).json()) as AuthBlob
const keys = await decryptCredentials(blob, GRATIS_EDITOR_PASSWORD)
const storage = createStorage({ ...blob.storage, ...keys })
const load = () => loadSite(createCache(storage), { DOMParser })

const site = await load()
const original = (await readEntry(site, 'site')).fields.title
const title = `Edited ${new Date().toISOString()}`

const pages = await saveEntry(site, 'site', { title })
const html = await (await fetch(`${origin}/`, { cache: 'no-store' })).text()
console.log(
  'rendered',
  pages,
  '| live page shows the edit:',
  html.includes(`<h1>${title}</h1>`) &&
    html.includes(`<title>${title}</title>`),
)

const stale = await load()
await saveEntry(stale, 'site', { title: 'lost' }, { etag: '"0000"' }).then(
  () => console.log('stale save: NOT rejected'),
  (e) => console.log('stale save rejected:', e instanceof ConflictError),
)

const fresh = await load()
await saveEntry(fresh, 'site', { title: original })
console.log(
  'restored',
  JSON.stringify(original),
  '| routes pending:',
  fresh.routes._pending,
)
