#!/usr/bin/env node
// gratis setup --bucket <domain>          create and configure the bucket, and
//                                         Cloudflare with CLOUDFLARE_API_TOKEN
// gratis editor add <name> --bucket <domain>     an editor's IAM user and login
// gratis editor remove <name> --bucket <domain>
// gratis editor list --bucket <domain>
// gratis deploy --bucket <domain>         pull content, build, upload dist/
// gratis pull --bucket <domain>           copy the bucket's content into the repo
// gratis preview [--port 4321]            serve the local bucket as if it were S3
// gratis teardown --bucket <domain> --confirm <domain>   delete it all
//
// Credentials and region come from the environment or the project's .env:
// AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY, AWS_SESSION_TOKEN (optional) and
// AWS_REGION.
//
// --local instead of --bucket uses the local bucket, a folder that
// `gratis preview` serves.
import { createServer } from 'node:http'
import { join, relative } from 'node:path'
import { pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'

import { encryptCredentials } from '../core/auth.ts'
import { AUTH } from '../core/bucket.ts'
import { createStorage, type Storage } from '../core/storage.ts'
import {
  createEmulator,
  emulatedStorage,
  folderBackend,
  type Backend,
} from '../emulator/index.ts'
import { credentialsFromEnv, iamClient, s3Client, websiteHost } from './aws.ts'
import { removeCloudflare, setupCloudflare } from './cloudflare.ts'
import { catchUp, upload } from './deploy.ts'
import { pull } from './pull.ts'
import {
  addEditor,
  listEditors,
  removeEditor,
  s3Endpoint,
  setupBucket,
  teardown,
} from './setup.ts'

const USAGE = `usage:
  gratis setup --bucket <domain> [--origin <url>]...
  gratis editor (add|remove) <username> --bucket <domain>
  gratis editor list --bucket <domain>
  gratis (deploy|pull) (--bucket <domain> | --local) [--root <dir>]
  gratis preview [--root <dir>] [--port <port>]
  gratis teardown --bucket <domain> --confirm <domain>

The bucket is named after the site's domain, like www.example.com. AWS
credentials and region come from AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY and
AWS_REGION, and Cloudflare's token from CLOUDFLARE_API_TOKEN, in the
environment or in the project's .env.`

const {
  positionals: [command, ...rest],
  values: args,
} = parseArgs({
  allowPositionals: true,
  options: {
    bucket: { type: 'string' },
    local: { type: 'boolean' },
    root: { type: 'string', default: process.cwd() },
    port: { type: 'string', default: '4321' },
    origin: { type: 'string', multiple: true },
    confirm: { type: 'string' },
    help: { type: 'boolean', short: 'h' },
  },
})

function fail(message = USAGE): never {
  console.error(message)
  process.exit(1)
}

const root = args.root!
// Secrets stay out of the shell's history this way, and what the environment
// already has wins.
try {
  process.loadEnvFile(join(root, '.env'))
} catch {}
const dist = join(root, 'dist')
/**
 * Outlives builds, like a real bucket: `deploy --local` seeds the content once
 * and editors' saves in the preview stay until it's deleted.
 */
const localBucket = join(root, '.gratis/bucket')
const show = (dir: string) => relative(process.cwd(), dir) || '.'

function bucketStorage(): Storage {
  if (args.local) return emulatedStorage(folderBackend(localBucket))
  const credentials = credentialsFromEnv()
  return createStorage({
    ...credentials,
    endpoint: s3Endpoint(args.bucket!, credentials.region),
  })
}

/**
 * The local bucket over HTTP on localhost (a secure context, so the admin's
 * WebCrypto works), with a login that needs no `_gratis/auth/` in it.
 */
async function preview() {
  const port = Number(args.port)
  const origin = `http://localhost:${port}`
  const password = process.env.GRATIS_PREVIEW_PASSWORD ?? 'gratis-preview'
  // A login like the real one, for keys the emulator doesn't check.
  const blob = JSON.stringify(
    await encryptCredentials(
      { accessKeyId: 'local', secretAccessKey: 'local' },
      password,
      { endpoint: origin, region: 'local' },
    ),
  )
  const files = folderBackend(localBucket)
  if (!(await files.list('')).length)
    console.warn(
      `${show(localBucket)} is empty: run \`gratis deploy --local\` first`,
    )
  const login = `${AUTH}admin.json`
  const backend: Backend = {
    ...files,
    // Until the editor changes the password, which writes a blob of its own.
    read: async (key) =>
      (await files.read(key)) ??
      (key === login ? new TextEncoder().encode(blob) : null),
  }
  const handle = createEmulator(backend, { website: true })
  createServer((req, res) => handle(req, res)).listen(port, 'localhost', () => {
    console.log(`serving ${show(localBucket)} at ${origin}/`)
    console.log(`admin: ${origin}/admin/, log in as admin / ${password}`)
  })
}

async function aws() {
  if (!args.bucket) fail()
  const credentials = credentialsFromEnv()
  return {
    bucket: args.bucket,
    region: credentials.region,
    s3: s3Client(credentials),
    iam: iamClient(credentials),
  }
}

const log = (message: string) => console.log(message)

async function run() {
  if (args.help || !command) fail(USAGE)
  else if (command === 'preview') await preview()
  else if (command === 'setup') {
    const { bucket, region, s3 } = await aws()
    await setupBucket({ bucket, region, origins: args.origin }, s3, log)
    const token = process.env.CLOUDFLARE_API_TOKEN
    const target = websiteHost(bucket, region)
    if (token) await setupCloudflare({ hostname: bucket, target, token }, log)
    else
      log(`
  Without CLOUDFLARE_API_TOKEN, Cloudflare is yours to set up: in the zone of
  ${bucket}, add a proxied CNAME ${bucket} -> ${target}, and a Configuration
  Rule for that hostname with SSL set to Flexible.`)
    log(`
  Next:
    gratis editor add <username> --bucket ${bucket}
    gratis deploy --bucket ${bucket}`)
  } else if (command === 'editor') {
    const [action, username] = rest
    const { bucket, region, s3, iam } = await aws()
    if (action === 'list')
      for (const name of await listEditors(bucket, s3)) log(name)
    else if (action === 'add' && username) {
      const { password } = await addEditor(
        {
          bucket,
          region,
          username,
          password: process.env.GRATIS_EDITOR_PASSWORD,
        },
        { s3, iam },
        log,
      )
      log(`
  Give these to the editor, through a channel you trust:
    https://${bucket}/admin/
    username: ${username}
    password: ${password}
  They can change the password in the admin, under Account.`)
    } else if (action === 'remove' && username)
      await removeEditor({ bucket, username }, { s3, iam }, log)
    else fail()
  } else if (command === 'teardown') {
    const { bucket, region, s3, iam } = await aws()
    if (args.confirm !== bucket)
      fail(
        `refusing: pass --confirm ${bucket} to delete ${bucket}, everything in it and its editors`,
      )
    const token = process.env.CLOUDFLARE_API_TOKEN
    if (token)
      await removeCloudflare(
        { hostname: bucket, target: websiteHost(bucket, region), token },
        log,
      )
    await teardown({ bucket }, { s3, iam }, log)
  } else if (
    (command === 'deploy' || command === 'pull') &&
    Boolean(args.bucket) !== Boolean(args.local)
  ) {
    const storage = bucketStorage()
    await pull(storage, pathToFileURL(join(root, '/')))
    if (command === 'deploy') {
      const { build } = await import('astro')
      await build({ root })
      const uploaded = await upload(storage, dist)
      console.log(
        `uploaded ${uploaded} file(s) to ${args.bucket ?? show(localBucket)}`,
      )
      const caughtUp = await catchUp(storage, dist)
      if (caughtUp.length)
        console.log(
          `rendered ${caughtUp.length} page(s) again for edits made during the build`,
        )
    }
  } else fail()
}

try {
  await run()
} catch (error) {
  fail(`gratis ${command}: ${(error as Error).message}`)
}
