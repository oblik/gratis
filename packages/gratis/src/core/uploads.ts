import { UPLOADS } from './bucket.ts'
import type { Cache } from './storage.ts'

/**
 * `uploads/<name>-<hash>.<ext>`: the hash of the bytes makes the name unique,
 * so the CDN can cache an upload forever and a replaced image never shows the
 * old one, and the name keeps it readable.
 */
export async function uploadKey(name: string, bytes: Uint8Array<ArrayBuffer>) {
  const dot = name.lastIndexOf('.')
  const ext = dot > 0 ? name.slice(dot + 1).toLowerCase() : 'bin'
  const base =
    (dot > 0 ? name.slice(0, dot) : name)
      .normalize('NFKD')
      .replace(/[̀-ͯ]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60) || 'file'
  const digest = await crypto.subtle.digest('SHA-256', bytes)
  const hash = [...new Uint8Array(digest).slice(0, 4)]
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('')
  return `${UPLOADS}${base}-${hash}.${ext.replace(/[^a-z0-9]/g, '')}`
}

/** Puts the file and returns the path pages link it at, like `/uploads/a.webp`. */
export async function upload(
  objects: Cache,
  name: string,
  bytes: Uint8Array<ArrayBuffer>,
  type: string,
) {
  const key = await uploadKey(name, bytes)
  await objects.putBytes(key, bytes, {
    type,
    cacheControl: 'public, max-age=31536000, immutable',
  })
  return `/${key}`
}
