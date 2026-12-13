// What lives outside the repo: the bucket, the editors' IAM users and their
// login blobs. Every step converges, so a step that's done already is redone
// with the same result, and a setup can simply be run again.

import { createHash, randomBytes } from 'node:crypto'

import { encryptCredentials, MIN_PASSWORD_LENGTH } from '../core/auth.ts'
import { AUTH } from '../core/bucket.ts'
import {
  escapeXml,
  exists,
  tags,
  websiteHost,
  type Iam,
  type S3,
} from './aws.ts'

export type Log = (message: string) => void

export const s3Endpoint = (bucket: string, region: string) =>
  `https://s3.${region}.amazonaws.com/${bucket}`

/**
 * The bucket: website hosting, versioning, public reads, and CORS for the
 * admin, which signs its requests to the bucket's REST endpoint from the site's
 * origin. `origins` are more origins the admin is opened from.
 */
export async function setupBucket(
  {
    bucket,
    region,
    origins = [],
  }: { bucket: string; region: string; origins?: string[] },
  s3: S3,
  log: Log,
) {
  if (!(await exists(s3('HEAD', bucket)))) {
    await s3('PUT', bucket, {
      body:
        region === 'us-east-1'
          ? undefined
          : `<CreateBucketConfiguration xmlns="http://s3.amazonaws.com/doc/2006-03-01/"><LocationConstraint>${region}</LocationConstraint></CreateBucketConfiguration>`,
    })
    log(`created bucket ${bucket}`)
  }
  // Public reads come from the bucket policy, never from ACLs.
  await s3('PUT', bucket, {
    query: 'publicAccessBlock',
    body: '<PublicAccessBlockConfiguration xmlns="http://s3.amazonaws.com/doc/2006-03-01/"><BlockPublicAcls>true</BlockPublicAcls><IgnorePublicAcls>true</IgnorePublicAcls><BlockPublicPolicy>false</BlockPublicPolicy><RestrictPublicBuckets>false</RestrictPublicBuckets></PublicAccessBlockConfiguration>',
  })
  await s3('PUT', bucket, {
    query: 'website',
    body: '<WebsiteConfiguration xmlns="http://s3.amazonaws.com/doc/2006-03-01/"><IndexDocument><Suffix>index.html</Suffix></IndexDocument><ErrorDocument><Key>404.html</Key></ErrorDocument></WebsiteConfiguration>',
  })
  // Every overwrite stays recoverable.
  await s3('PUT', bucket, {
    query: 'versioning',
    body: '<VersioningConfiguration xmlns="http://s3.amazonaws.com/doc/2006-03-01/"><Status>Enabled</Status></VersioningConfiguration>',
  })
  const allowed = [
    `https://${bucket}`,
    `http://${websiteHost(bucket, region)}`,
    ...origins,
  ]
  const cors = `<CORSConfiguration xmlns="http://s3.amazonaws.com/doc/2006-03-01/"><CORSRule>${allowed
    .map((origin) => `<AllowedOrigin>${escapeXml(origin)}</AllowedOrigin>`)
    .join(
      '',
    )}<AllowedMethod>GET</AllowedMethod><AllowedMethod>HEAD</AllowedMethod><AllowedMethod>PUT</AllowedMethod><AllowedMethod>DELETE</AllowedMethod><AllowedHeader>*</AllowedHeader><ExposeHeader>ETag</ExposeHeader><MaxAgeSeconds>3600</MaxAgeSeconds></CORSRule></CORSConfiguration>`
  await s3('PUT', bucket, {
    query: 'cors',
    body: cors,
    // S3 wants a checksum on a CORS configuration.
    headers: { 'Content-MD5': createHash('md5').update(cors).digest('base64') },
  })
  await s3('PUT', bucket, {
    query: 'policy',
    body: JSON.stringify({
      Version: '2012-10-17',
      Statement: [
        {
          Sid: 'PublicRead',
          Effect: 'Allow',
          Principal: '*',
          Action: 's3:GetObject',
          Resource: `arn:aws:s3:::${bucket}/*`,
        },
      ],
    }),
  })
  log(
    `configured bucket ${bucket}: website at http://${websiteHost(bucket, region)}`,
  )
}

/** An IAM user name: letters, digits and `+=,.@_-`, at most 64 characters. */
export const editorUser = (bucket: string, username: string) =>
  `gratis-${bucket.replaceAll('.', '-')}-${username}`.slice(0, 64)

export const isUsername = (username: string) =>
  /^[a-z0-9_-]{1,32}$/.test(username)

/**
 * An editor: an IAM user that can read, write and list this bucket and nothing
 * else, with a fresh key pair, encrypted under `password` into the editor's
 * login blob. A user that exists keeps its keys until the new one is in place,
 * then loses the old ones, so a rerun is a key rotation.
 */
export async function addEditor(
  {
    bucket,
    region,
    username,
    password = randomBytes(15).toString('base64url'),
  }: { bucket: string; region: string; username: string; password?: string },
  { s3, iam }: { s3: S3; iam: Iam },
  log: Log,
) {
  if (!isUsername(username))
    throw new Error(
      'a username is lowercase letters, digits, - and _, at most 32 of them',
    )
  if (password.length < MIN_PASSWORD_LENGTH)
    throw new Error(`a password is at least ${MIN_PASSWORD_LENGTH} characters`)
  const user = editorUser(bucket, username)
  if (!(await exists(iam('GetUser', { UserName: user })))) {
    await iam('CreateUser', { UserName: user })
    log(`created IAM user ${user}`)
  }
  await iam('PutUserPolicy', {
    UserName: user,
    PolicyName: 'gratis-editor',
    PolicyDocument: JSON.stringify({
      Version: '2012-10-17',
      Statement: [
        {
          Effect: 'Allow',
          Action: ['s3:GetObject', 's3:PutObject', 's3:DeleteObject'],
          Resource: `arn:aws:s3:::${bucket}/*`,
        },
        {
          Effect: 'Allow',
          Action: 's3:ListBucket',
          Resource: `arn:aws:s3:::${bucket}`,
        },
      ],
    }),
  })
  // IAM allows two keys per user, so an old one goes first if there are two.
  const old = tags(
    await iam('ListAccessKeys', { UserName: user }),
    'AccessKeyId',
  )
  if (old.length > 1)
    await iam('DeleteAccessKey', { UserName: user, AccessKeyId: old[0] })
  const created = await iam('CreateAccessKey', { UserName: user })
  const [accessKeyId] = tags(created, 'AccessKeyId')
  const [secretAccessKey] = tags(created, 'SecretAccessKey')
  const blob = await encryptCredentials(
    { accessKeyId, secretAccessKey },
    password,
    {
      endpoint: s3Endpoint(bucket, region),
      region,
    },
  )
  await s3('PUT', `${bucket}/${AUTH}${username}.json`, {
    body: JSON.stringify(blob, null, 2) + '\n',
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-cache',
    },
  })
  for (const key of old.slice(-1))
    await iam('DeleteAccessKey', { UserName: user, AccessKeyId: key })
  log(`wrote ${AUTH}${username}.json`)
  return { username, password }
}

/** Deletes the editor's login blob, keys, policy and user. */
export async function removeEditor(
  { bucket, username }: { bucket: string; username: string },
  { s3, iam }: { s3: S3; iam: Iam },
  log: Log,
) {
  await s3('DELETE', `${bucket}/${AUTH}${username}.json`)
  const user = editorUser(bucket, username)
  if (!(await exists(iam('GetUser', { UserName: user })))) return
  for (const key of tags(
    await iam('ListAccessKeys', { UserName: user }),
    'AccessKeyId',
  ))
    await iam('DeleteAccessKey', { UserName: user, AccessKeyId: key })
  for (const policy of tags(
    await iam('ListUserPolicies', { UserName: user }),
    'member',
  ))
    await iam('DeleteUserPolicy', { UserName: user, PolicyName: policy })
  await iam('DeleteUser', { UserName: user })
  log(`deleted IAM user ${user} and ${AUTH}${username}.json`)
}

/** The usernames with a login blob in the bucket. */
export async function listEditors(bucket: string, s3: S3) {
  const xml = await s3('GET', bucket, {
    query: `list-type=2&prefix=${encodeURIComponent(AUTH)}`,
  })
  return tags(xml, 'Key')
    .map((key) => key.slice(AUTH.length).replace(/\.json$/, ''))
    .filter(isUsername)
}

/**
 * Deletes every editor, every version of every object, and the bucket.
 * Irreversible.
 */
export async function teardown(
  { bucket }: { bucket: string },
  { s3, iam }: { s3: S3; iam: Iam },
  log: Log,
) {
  if (!(await exists(s3('HEAD', bucket)))) return log(`no bucket ${bucket}`)
  for (const username of await listEditors(bucket, s3))
    await removeEditor({ bucket, username }, { s3, iam }, log)
  let deleted = 0
  for (let marker = ''; ;) {
    const xml = await s3('GET', bucket, { query: `versions${marker}` })
    const versions = [
      ...xml.matchAll(
        /<(?:Version|DeleteMarker)>[\s\S]*?<Key>([^<]*)<\/Key>[\s\S]*?<VersionId>([^<]*)<\/VersionId>[\s\S]*?<\/(?:Version|DeleteMarker)>/g,
      ),
    ]
    if (versions.length) {
      const body = `<Delete xmlns="http://s3.amazonaws.com/doc/2006-03-01/"><Quiet>true</Quiet>${versions
        .map(
          ([, key, version]) =>
            `<Object><Key>${key}</Key><VersionId>${version}</VersionId></Object>`,
        )
        .join('')}</Delete>`
      await s3('POST', bucket, {
        query: 'delete',
        body,
        headers: {
          'Content-MD5': createHash('md5').update(body).digest('base64'),
        },
      })
      deleted += versions.length
    }
    if (tags(xml, 'IsTruncated')[0] !== 'true') break
    const [key] = tags(xml, 'NextKeyMarker')
    const [version] = tags(xml, 'NextVersionIdMarker')
    marker = `&key-marker=${encodeURIComponent(key)}&version-id-marker=${encodeURIComponent(version)}`
  }
  await s3('DELETE', bucket)
  log(`deleted ${deleted} object version(s) and bucket ${bucket}`)
}
