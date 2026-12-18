// A server of the user's own on Cloudflare, made with a token they paste. The token goes to Cloudflare only and is
// never kept or logged; what stays is an ordinary VLESS link among their own servers.
import { createHash, randomUUID } from 'node:crypto'
import type { Fetcher } from './download'
import { DNS64, WORKER, WORKER_FILE } from './cloudworker'

const API = 'https://api.cloudflare.com/client/v4'

/** Cloudflare itself said no: another way to reach it changes nothing. */
export class CloudflareError extends Error {}

export interface CloudServer {
  host: string
  link: string
  /** On workers.dev, which is blocked on many networks. */
  shared: boolean
}

/** A host name as typed or pasted, or undefined. */
export function hostName(text: string): string | undefined {
  const host = text.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/[/:].*$/, '').replace(/\.$/, '')
  return /^(?=.{4,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]*[a-z0-9]$/.test(host) ? host : undefined
}

/** `tcpOnly` is Bridge's own (see parser.ts); other programs skip what they don't know. */
export function cloudLink(id: string, host: string): string {
  const q = new URLSearchParams({ encryption: 'none', security: 'tls', sni: host, fp: 'chrome', type: 'ws', host, path: '/?ed=2048', tcpOnly: '1' })
  return `vless://${id}@${host}:443?${q}#${encodeURIComponent('Cloudflare')}`
}

/**
 * Puts the program in the user's account and says how to reach it. Run again it replaces the same program, and
 * `idFor` keeps the ID of a server already in use, so links given to others go on working.
 */
export async function makeCloudServer(o: { token: string; domain?: string; idFor: (hosts: string[]) => string | undefined }, get: Fetcher): Promise<CloudServer> {
  // Copied from Cloudflare's own example it comes with "Bearer" in front.
  const token = o.token.trim().replace(/^Bearer\s+/i, '')
  if (!/^[\w-]{30,200}$/.test(token)) throw new CloudflareError("This isn't a Cloudflare token")
  const domain = o.domain?.trim() ? hostName(o.domain) : undefined
  if (o.domain?.trim() && !domain) throw new CloudflareError("This isn't a domain name")

  const call = async <T>(method: string, path: string, body?: unknown): Promise<{ ok: boolean; result: T; code?: number }> => {
    const form = body instanceof FormData
    const res = await get(API + path, {
      method,
      headers: { Authorization: `Bearer ${token}`, ...(body && !form ? { 'Content-Type': 'application/json' } : {}) },
      ...(body ? { body: form ? body : JSON.stringify(body) } : {}),
      signal: AbortSignal.timeout(30_000)
    })
    const answer = (await res.json().catch(() => undefined)) as { success?: boolean; result: T; errors?: { code: number; message: string }[] } | undefined
    // A page from the provider instead of Cloudflare's answer.
    if (!answer || typeof answer.success !== 'boolean') throw new Error(`Cloudflare didn't answer (HTTP ${res.status})`)
    const error = answer.errors?.[0]
    if (!answer.success && (res.status === 401 || res.status === 403 || [6003, 9109, 10000].includes(error?.code ?? 0))) throw new CloudflareError('Cloudflare refused the token. Make it with the template “Edit Cloudflare Workers”')
    return { ok: answer.success, result: answer.result, code: error?.code }
  }
  const must = async <T>(what: string, method: string, path: string, body?: unknown): Promise<T> => {
    const r = await call<T>(method, path, body)
    if (!r.ok) throw new CloudflareError(`Cloudflare refused: ${what} (${r.code ?? '?'})`)
    return r.result
  }

  const accounts = await must<{ id: string }[]>('the account', 'GET', '/accounts?per_page=5')
  if (!accounts.length) throw new CloudflareError('Cloudflare refused the token. Make it with the template “Edit Cloudflare Workers”')
  if (accounts.length > 1) throw new CloudflareError('This token opens more than one account; choose one when you make it')
  const account = `/accounts/${accounts[0].id}`
  const name = `site-${createHash('sha256').update(accounts[0].id).digest('hex').slice(0, 10)}`

  let zone: { id: string; name: string } | undefined
  if (domain) {
    const zones = await must<{ id: string; name: string }[]>('the list of domains', 'GET', '/zones?per_page=50')
    zone = zones.filter((z) => domain === z.name || domain.endsWith(`.${z.name}`)).sort((a, b) => b.name.length - a.name.length)[0]
    if (!zone) throw new CloudflareError("This domain isn't in the Cloudflare account, or the token may not use it")
    // Attaching the program would replace what is there now.
    const records = await call<unknown[]>('GET', `/zones/${zone.id}/dns_records?name=${domain}`).catch(() => undefined)
    const attached = await must<{ hostname: string; service: string }[]>('the list of domains', 'GET', `${account}/workers/domains?hostname=${domain}`)
    const ours = attached.some((d) => d.hostname === domain && d.service === name)
    if (!ours && (attached.some((d) => d.hostname === domain) || (records?.ok && records.result.length))) throw new CloudflareError('This name is already in use; choose another, such as a new subdomain')
  }

  const sub = await call<{ subdomain?: string } | null>('GET', `${account}/workers/subdomain`)
  let subdomain = sub.ok ? sub.result?.subdomain : undefined
  // An account that never used Workers has none yet.
  if (!subdomain) subdomain = (await must<{ subdomain: string }>('a workers.dev name', 'PUT', `${account}/workers/subdomain`, { subdomain: `s${randomUUID().replace(/-/g, '').slice(0, 12)}` })).subdomain

  const shared = `${name}.${subdomain}.workers.dev`
  const host = domain ?? shared
  const id = o.idFor(domain ? [domain, shared] : [shared]) ?? randomUUID()
  const form = new FormData()
  form.append(
    'metadata',
    new Blob(
      [
        JSON.stringify({
          main_module: WORKER_FILE,
          compatibility_date: '2026-01-01',
          bindings: [
            { type: 'secret_text', name: 'ID', text: id },
            { type: 'plain_text', name: 'DNS64', text: DNS64.join(',') }
          ],
          // Nothing about who opens what is written down in the account.
          observability: { enabled: false }
        })
      ],
      { type: 'application/json' }
    )
  )
  form.append(WORKER_FILE, new Blob([WORKER], { type: 'application/javascript+module' }), WORKER_FILE)
  await must('the program', 'PUT', `${account}/workers/scripts/${name}`, form)
  await must('the address', 'POST', `${account}/workers/scripts/${name}/subdomain`, { enabled: true, previews_enabled: false })
  if (domain && zone) await must('the domain', 'PUT', `${account}/workers/domains`, { enabled: true, previews_enabled: false, hostname: domain, service: name, zone_id: zone.id, zone_name: zone.name, environment: 'production' })
  return { host, link: cloudLink(id, host), shared: !domain }
}
