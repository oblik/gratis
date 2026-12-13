import { describe, expect, it } from 'vitest'

import { decryptCredentials } from '../core/auth.ts'
import { AwsError, type Iam, type S3 } from './aws.ts'
import { addEditor, removeEditor, setupBucket, teardown } from './setup.ts'

/** A bucket and IAM that keep only what the setup reads back. */
function fakeAws() {
  const calls: string[] = []
  const objects = new Map<string, string>()
  const users = new Map<string, string[]>()
  let bucket = false
  let keys = 0
  const missing = () => new AwsError('missing', 404, 'NoSuchEntity')
  const s3: S3 = async (method, path, { query, body } = {}) => {
    calls.push(`${method} ${path}${query ? `?${query}` : ''}`)
    const [, ...key] = path.split('/')
    if (key.length) {
      if (method === 'PUT') objects.set(key.join('/'), body!)
      if (method === 'DELETE') objects.delete(key.join('/'))
      return ''
    }
    if (method === 'HEAD' && !bucket) throw missing()
    if (method === 'PUT' && !query) bucket = true
    if (method === 'DELETE') bucket = false
    if (query?.startsWith('list-type'))
      return [...objects.keys()].map((k) => `<Key>${k}</Key>`).join('')
    if (query === 'versions')
      return [...objects.keys()]
        .map(
          (k) => `<Version><Key>${k}</Key><VersionId>v1</VersionId></Version>`,
        )
        .join('')
    if (query === 'delete')
      for (const [, k] of body!.matchAll(/<Key>([^<]*)<\/Key>/g))
        objects.delete(k)
    return ''
  }
  const iam: Iam = async (action, params = {}) => {
    calls.push(`IAM ${action}`)
    const user = users.get(params.UserName!)
    if (action === 'CreateUser') users.set(params.UserName!, [])
    else if (!user) throw missing()
    if (action === 'ListAccessKeys')
      return user!.map((id) => `<AccessKeyId>${id}</AccessKeyId>`).join('')
    if (action === 'CreateAccessKey') {
      const id = `KEY${++keys}`
      user!.push(id)
      return `<AccessKeyId>${id}</AccessKeyId><SecretAccessKey>secret${keys}</SecretAccessKey>`
    }
    if (action === 'DeleteAccessKey')
      users.set(
        params.UserName!,
        user!.filter((id) => id !== params.AccessKeyId),
      )
    if (action === 'DeleteUser') users.delete(params.UserName!)
    return ''
  }
  return { s3, iam, calls, objects, users, isBucket: () => bucket }
}

const log = () => {}
const options = { bucket: 'www.example.com', region: 'eu-central-1' }

describe('setup', () => {
  it('creates the bucket once and configures it every time', async () => {
    const aws = fakeAws()
    await setupBucket(options, aws.s3, log)
    await setupBucket(options, aws.s3, log)
    expect(aws.calls.filter((c) => c === 'PUT www.example.com')).toHaveLength(1)
    expect(
      aws.calls.filter((c) => c === 'PUT www.example.com?cors'),
    ).toHaveLength(2)
  })

  it('adds an editor whose login decrypts to their newest key', async () => {
    const aws = fakeAws()
    const editor = { ...options, username: 'ada', password: 'correct horse' }
    await addEditor(editor, aws, log)
    await addEditor(editor, aws, log)
    // A rerun rotates: only the newest key is left.
    expect([...aws.users.values()]).toEqual([['KEY2']])
    const blob = JSON.parse(aws.objects.get('_gratis/auth/ada.json')!)
    expect(blob.storage.endpoint).toBe(
      'https://s3.eu-central-1.amazonaws.com/www.example.com',
    )
    expect(await decryptCredentials(blob, 'correct horse')).toMatchObject({
      accessKeyId: 'KEY2',
      secretAccessKey: 'secret2',
    })
    await removeEditor({ bucket: options.bucket, username: 'ada' }, aws, log)
    expect(aws.users.size).toBe(0)
    expect(aws.objects.size).toBe(0)
  })

  it('rejects usernames that would make odd keys and IAM names', async () => {
    await expect(
      addEditor({ ...options, username: '../Ada' }, fakeAws(), log),
    ).rejects.toThrow('username')
  })

  it('tears down editors, objects and the bucket', async () => {
    const aws = fakeAws()
    await setupBucket(options, aws.s3, log)
    await addEditor({ ...options, username: 'ada' }, aws, log)
    aws.objects.set('index.html', '<p>hi</p>')
    await teardown({ bucket: options.bucket }, aws, log)
    expect(aws.users.size).toBe(0)
    expect(aws.objects.size).toBe(0)
    expect(aws.isBucket()).toBe(false)
  })
})
