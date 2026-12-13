import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

import { expect, test } from 'vitest'

import { blog } from '../emulator/fixtures.ts'
import { emulatedStorage, memoryBackend } from '../emulator/index.ts'
import { catchUp, upload } from './deploy.ts'

test('a redeploy replaces the site but keeps the content editors saved', async () => {
  const dist = await mkdtemp(join(tmpdir(), 'gratis-deploy-'))
  const build = async (files: Record<string, string>) => {
    for (const [key, body] of Object.entries(files)) {
      await mkdir(dirname(join(dist, key)), { recursive: true })
      await writeFile(join(dist, key), body)
    }
  }
  try {
    const bucket = memoryBackend()
    const storage = emulatedStorage(bucket)
    const text = (key: string) =>
      new TextDecoder().decode(bucket.objects.get(key))

    await build({
      'index.html': 'v1',
      '_gratis/content/site.json': '{"title":"Seed"}',
      '_gratis/auth/admin.json': '{}',
    })
    expect(await upload(storage, dist)).toBe(2)
    expect(bucket.objects.has('_gratis/auth/admin.json')).toBe(false)

    bucket.objects.set(
      '_gratis/content/site.json',
      new TextEncoder().encode('{"title":"Edited"}'),
    )
    await build({
      'index.html': 'v2',
      '_gratis/content/site.json': '{"title":"Repo"}',
    })
    expect(await upload(storage, dist)).toBe(1)
    expect(text('index.html')).toBe('v2')
    expect(text('_gratis/content/site.json')).toBe('{"title":"Edited"}')
  } finally {
    await rm(dist, { recursive: true, force: true })
  }
})

test('catching up renders what editors changed while the build ran', async () => {
  const dist = await mkdtemp(join(tmpdir(), 'gratis-deploy-'))
  try {
    // The build is the blog as it was, and the bucket is that blog after an
    // editor added a post and retitled the site.
    const built = blog()
    for (const [key, body] of built.objects) {
      await mkdir(dirname(join(dist, key)), { recursive: true })
      await writeFile(join(dist, key), body)
    }
    const bucket = blog()
    const put = (key: string, value: unknown) =>
      bucket.objects.set(key, new TextEncoder().encode(JSON.stringify(value)))
    put('_gratis/content/posts/b.json', { title: 'B', date: '2026-02-01' })
    put('_gratis/content/site.json', { title: 'Retitled' })
    const text = (key: string) =>
      new TextDecoder().decode(bucket.objects.get(key))

    const storage = emulatedStorage(bucket)
    expect((await catchUp(storage, dist)).sort()).toStrictEqual([
      '/',
      '/blog/a',
      '/blog/b',
    ])
    expect(text('index.html')).toMatch(
      /href="\/blog\/b\/">B<.*href="\/blog\/a\/">A</,
    )
    expect(text('blog/b/index.html')).toMatch(/<title>B · Retitled<\/title>/)
    expect(
      Object.keys(JSON.parse(text('_gratis/routes.json')).pages),
    ).toStrictEqual(['/', '/blog/a', '/blog/b'])
    expect(await catchUp(emulatedStorage(blog()), dist)).toStrictEqual([])
  } finally {
    await rm(dist, { recursive: true, force: true })
  }
})
