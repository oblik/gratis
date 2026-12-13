// The few S3 and IAM calls `gratis setup` makes, signed with aws4fetch, which
// the admin already uses, rather than with the AWS SDK's clients (about 23 MB).

import { AwsClient } from 'aws4fetch'

export interface AwsCredentials {
  accessKeyId: string
  secretAccessKey: string
  sessionToken?: string
  region: string
}

export function credentialsFromEnv(): AwsCredentials {
  const {
    AWS_REGION: region,
    AWS_ACCESS_KEY_ID: accessKeyId,
    AWS_SECRET_ACCESS_KEY: secretAccessKey,
    AWS_SESSION_TOKEN: sessionToken,
  } = process.env
  if (!region || !accessKeyId || !secretAccessKey)
    throw new Error(
      'set AWS_REGION, AWS_ACCESS_KEY_ID and AWS_SECRET_ACCESS_KEY',
    )
  return { region, accessKeyId, secretAccessKey, sessionToken }
}

export class AwsError extends Error {
  readonly status: number
  readonly code: string
  constructor(message: string, status: number, code: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

/** The text of each `<name>` element in `xml`. */
export const tags = (xml: string, name: string) =>
  [...xml.matchAll(new RegExp(`<${name}>([^<]*)</${name}>`, 'g'))].map(
    ([, text]) =>
      text.replace(
        /&(lt|gt|quot|apos|amp);/g,
        (_, entity: string) =>
          ({ lt: '<', gt: '>', quot: '"', apos: "'", amp: '&' })[entity]!,
      ),
  )

export const escapeXml = (s: string) =>
  s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')

async function check(res: Response, what: string) {
  const text = await res.text()
  if (res.ok) return text
  const [code = String(res.status)] = tags(text, 'Code')
  const [message = text] = tags(text, 'Message')
  throw new AwsError(`${what}: ${code}: ${message}`, res.status, code)
}

export type S3 = (
  method: string,
  bucket: string,
  options?: {
    query?: string
    body?: string
    headers?: Record<string, string>
  },
) => Promise<string>

/** Bucket calls on the path-style endpoint of the credentials' region. */
export function s3Client(credentials: AwsCredentials): S3 {
  const aws = new AwsClient({ ...credentials, service: 's3' })
  return async (method, bucket, { query, body, headers } = {}) => {
    const url = `https://s3.${credentials.region}.amazonaws.com/${bucket}${query ? `?${query}` : ''}`
    return check(
      await aws.fetch(url, { method, body, headers }),
      `${method} ${bucket}${query ? `?${query}` : ''}`,
    )
  }
}

export type Iam = (
  action: string,
  params?: Record<string, string>,
) => Promise<string>

/** IAM's query API, which is global and signed for us-east-1. */
export function iamClient(credentials: AwsCredentials): Iam {
  const aws = new AwsClient({
    ...credentials,
    service: 'iam',
    region: 'us-east-1',
  })
  return async (action, params = {}) =>
    check(
      await aws.fetch('https://iam.amazonaws.com/', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          Action: action,
          Version: '2010-05-08',
          ...params,
        }).toString(),
      }),
      `IAM ${action}`,
    )
}

/** Whether `call` found something: false for a 404 or a NoSuchEntity. */
export const exists = (call: Promise<unknown>) =>
  call.then(
    () => true,
    (error: unknown) => {
      if (
        error instanceof AwsError &&
        (error.status === 404 || error.code === 'NoSuchEntity')
      )
        return false
      throw error
    },
  )

/**
 * The bucket's website endpoint. The older regions name it with a dash rather
 * than a dot.
 */
export function websiteHost(bucket: string, region: string) {
  const dash = [
    'us-east-1',
    'us-west-1',
    'us-west-2',
    'eu-west-1',
    'ap-southeast-1',
    'ap-southeast-2',
    'ap-northeast-1',
    'sa-east-1',
    'us-gov-west-1',
  ].includes(region)
  return `${bucket}.s3-website${dash ? '-' : '.'}${region}.amazonaws.com`
}
