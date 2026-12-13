// Puts the bucket behind Cloudflare: a proxied CNAME to the S3 website
// endpoint, and a Configuration Rule setting SSL to Flexible for this hostname
// only, since the website endpoint is HTTP-only. The zone's own SSL mode and
// its other rules are left alone.

import type { Log } from './setup.ts'

const PHASE = 'rulesets/phases/http_config_settings/entrypoint'

interface DnsRecord {
  id: string
  type: string
  content: string
  proxied: boolean
}
interface Ruleset {
  id: string
  rules?: { id: string; ref?: string; expression: string }[]
}

function client(token: string) {
  /** A 404 on GET or DELETE is returned rather than thrown: nothing's there. */
  return async function cf<T>(method: string, path: string, body?: unknown) {
    const res = await fetch(`https://api.cloudflare.com/client/v4${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    const data = (await res.json()) as {
      success: boolean
      errors: unknown
      result: T
    }
    const absent =
      res.status === 404 && (method === 'GET' || method === 'DELETE')
    if (!data.success && !absent)
      throw new Error(
        `Cloudflare ${method} ${path}: ${res.status} ${JSON.stringify(data.errors)}`,
      )
    return { status: res.status, result: data.result }
  }
}

/**
 * The zone is whichever parent domain of the hostname the token can see, so
 * `www.example.com` finds `example.com` without a public suffix list.
 */
async function findZone(cf: ReturnType<typeof client>, hostname: string) {
  const labels = hostname.split('.')
  for (let i = 0; i < labels.length - 1; i++) {
    const name = labels.slice(i).join('.')
    const { result } = await cf<{ id: string }[]>('GET', `/zones?name=${name}`)
    if (result[0]) return result[0].id
  }
  throw new Error(
    `no Cloudflare zone found for ${hostname}; the token needs Zone read on it`,
  )
}

export async function setupCloudflare(
  {
    hostname,
    target,
    token,
  }: { hostname: string; target: string; token: string },
  log: Log,
) {
  const cf = client(token)
  const zone = await findZone(cf, hostname)

  const record = {
    type: 'CNAME',
    name: hostname,
    content: target,
    proxied: true,
    ttl: 1,
    comment: 'gratis',
  }
  const { result: existing } = await cf<DnsRecord[]>(
    'GET',
    `/zones/${zone}/dns_records?name=${hostname}`,
  )
  const conflicting = existing.filter((r) => r.type !== 'CNAME')
  if (conflicting.length)
    throw new Error(
      `${hostname} already has ${conflicting.map((r) => r.type).join(', ')} records; remove them first`,
    )
  const cname = existing.find((r) => r.type === 'CNAME')
  if (!(cname?.content === target && cname.proxied)) {
    await cf(
      cname ? 'PUT' : 'POST',
      `/zones/${zone}/dns_records${cname ? `/${cname.id}` : ''}`,
      record,
    )
    log(`${cname ? 'updated' : 'created'} CNAME ${hostname} -> ${target}`)
  }

  const rule = {
    // One per hostname, so sites in one zone keep a rule each.
    ref: `gratis_ssl_${hostname.replace(/\W/g, '_')}`,
    description: `gratis: Flexible SSL for ${hostname} (S3 website endpoints are HTTP-only)`,
    expression: `(http.host eq "${hostname}")`,
    action: 'set_config',
    action_parameters: { ssl: 'flexible' },
    enabled: true,
  }
  const entry = await cf<Ruleset>('GET', `/zones/${zone}/${PHASE}`)
  const current = entry.result?.rules?.find(
    (r) => r.ref?.startsWith('gratis') && r.expression === rule.expression,
  )
  if (entry.status === 404)
    await cf('PUT', `/zones/${zone}/${PHASE}`, { rules: [rule] })
  else if (current)
    await cf(
      'PATCH',
      `/zones/${zone}/rulesets/${entry.result.id}/rules/${current.id}`,
      // A rule keeps the ref it was made with.
      { ...rule, ref: current.ref },
    )
  else
    await cf('POST', `/zones/${zone}/rulesets/${entry.result.id}/rules`, rule)
  log(`Cloudflare serves https://${hostname} with Flexible SSL`)
}

export async function removeCloudflare(
  {
    hostname,
    target,
    token,
  }: { hostname: string; target: string; token: string },
  log: Log,
) {
  const cf = client(token)
  const zone = await findZone(cf, hostname)
  const { result: records } = await cf<DnsRecord[]>(
    'GET',
    `/zones/${zone}/dns_records?name=${hostname}&type=CNAME`,
  )
  for (const record of records.filter((r) => r.content === target)) {
    await cf('DELETE', `/zones/${zone}/dns_records/${record.id}`)
    log(`deleted CNAME ${hostname}`)
  }
  const entry = await cf<Ruleset | null>('GET', `/zones/${zone}/${PHASE}`)
  const rule = entry.result?.rules?.find(
    (r) =>
      r.ref?.startsWith('gratis') &&
      r.expression === `(http.host eq "${hostname}")`,
  )
  if (entry.result && rule) {
    await cf(
      'DELETE',
      `/zones/${zone}/rulesets/${entry.result.id}/rules/${rule.id}`,
    )
    log('deleted the Configuration Rule')
  }
}
