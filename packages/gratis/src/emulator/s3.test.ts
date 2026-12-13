// The S3 subset the admin uses, against the emulator and, given a bucket in
// GRATIS_TEST_S3_BUCKET and AWS credentials, against S3 itself, so the
// emulator can't drift from what it stands in for. The real run writes under
// a fresh prefix and deletes what it wrote, though versioning keeps copies.

import { randomUUID } from 'node:crypto'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'

import { afterAll, describe, expect, test } from 'vitest'

import { ConflictError, createStorage, type Storage } from '../core/storage.ts'
import { createEmulator, memoryBackend } from './index.ts'

async function emulated(): Promise<Storage> {
  const server = createServer(createEmulator(memoryBackend()))
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  afterAll(() => server.close())
  return createStorage({
    endpoint: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    region: 'local',
    accessKeyId: 'local',
    secretAccessKey: 'local',
  })
}

const {
  GRATIS_TEST_S3_BUCKET: bucket,
  AWS_REGION: region,
  AWS_ACCESS_KEY_ID: accessKeyId,
  AWS_SECRET_ACCESS_KEY: secretAccessKey,
  AWS_SESSION_TOKEN: sessionToken,
} = process.env
const real = bucket && region && accessKeyId && secretAccessKey

const targets: [string, () => Promise<Storage>][] = [['the emulator', emulated]]
if (real)
  targets.push([
    `S3 bucket ${bucket}`,
    async () =>
      createStorage({
        endpoint: `https://s3.${region}.amazonaws.com/${bucket}`,
        region,
        accessKeyId,
        secretAccessKey,
        sessionToken,
      }),
  ])

describe.each(targets)('%s', (_, open) => {
  const prefix = `_gratis-test/${randomUUID()}/`
  const written = new Set<string>()
  let storage: Storage
  const key = (name: string) => {
    written.add(prefix + name)
    return prefix + name
  }
  afterAll(async () => {
    for (const k of written) await storage?.delete(k)
  })

  test('writes, reads and lists', async () => {
    storage = await open()
    const etag = await storage.put(key('a.json'), '{"a":1}', {
      type: 'application/json',
    })
    expect(etag).toMatch(/^"[0-9a-f]{32}"$/)
    expect(await storage.get(key('a.json'))).toStrictEqual({
      text: '{"a":1}',
      etag,
    })
    const bytes = new Uint8Array([0, 1, 2, 255])
    await storage.put(key('b c/ü.bin'), bytes)
    expect(await storage.getBytes(key('b c/ü.bin'))).toStrictEqual(bytes)
    expect(await storage.list(prefix)).toStrictEqual([
      key('a.json'),
      key('b c/ü.bin'),
    ])
    expect(await storage.get(key('missing'))).toBe(null)
  })

  test('If-Match writes only over the version it names', async () => {
    const first = await storage.put(key('c.json'), 'v1')
    await storage.put(key('c.json'), 'v2', { ifMatch: first })
    await expect(
      storage.put(key('c.json'), 'v3', { ifMatch: first }),
    ).rejects.toThrow(ConflictError)
    expect((await storage.get(key('c.json')))?.text).toBe('v2')
    // As when another editor deleted the entry since it was read.
    await expect(
      storage.put(key('gone.json'), 'v1', { ifMatch: first }),
    ).rejects.toThrow(ConflictError)
  })

  test('If-None-Match: * writes only a new object', async () => {
    await storage.put(key('d.json'), 'v1', { ifNoneMatch: '*' })
    await expect(
      storage.put(key('d.json'), 'v2', { ifNoneMatch: '*' }),
    ).rejects.toThrow(ConflictError)
  })

  test('deletes, and deleting what is gone is fine', async () => {
    await storage.put(key('e.json'), 'x')
    await storage.delete(key('e.json'))
    await storage.delete(key('e.json'))
    expect(await storage.get(key('e.json'))).toBe(null)
  })
})
