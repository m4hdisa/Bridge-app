// Ways the user sets up once, for days when the free ones don't open: Psiphon through a friend abroad who
// runs Conduit, the user's own script on Google, and a tunnel inside DNS questions to the user's own server.
// What they need is kept in own-ways.json in Bridge's data folder and never leaves this computer, except
// in a link or a kit file the user makes to share.
//
// Psiphon through a friend is Psiphon's own "personal pairing", so it runs in the Psiphon program Bridge
// already has. The other two are programs of their own (see scripts/fetch-core.mjs, fetchOwnWays).
import { createSocket } from 'node:dgram'
import { execFile } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { getServers } from 'node:dns'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { connect, createServer, type Server, type Socket } from 'node:net'
import { join } from 'node:path'
import type { DnsFound, DnsSetup, GoogleSetup, OwnWaysInfo } from '../shared/types'
import type { OwnKind } from '../shared/ways'
import { linuxCaTrusted, linuxRelayCa, linuxSetCa } from './linuxcert'
import { exeName, LINUX, OS_NAME } from './platform'
import { answers, quickPing, trustOn } from './speedtest'
import { freePort } from './system'
import type { FreeWays, OpenOptions, Opened } from './ways'

interface Saved {
  friend?: { id: string; name?: string }
  google?: { ids: string[]; key: string }
  dns?: DnsSetup & { resolvers?: string[]; foundAt?: number }
}

/** The public key Psiphon signs its server list with: an overlay of the settings has to repeat it. */
const PSIPHON_ENTRY_KEY = 'sHuUVTWaRyh5pZwy4UguSgkwmBe0EHtJJkoF5WrxmvA='

const DNS_READY_MS = 90_000
const GOOGLE_READY_MS = 40_000
/** The certificate the Google relay makes on this computer, under this name. */
const GOOGLE_CA = 'MasterHttpRelayVPN'

/**
 * Open resolvers in Iran and abroad. When the international line is cut, the ones inside are often still
 * allowed to ask servers abroad; which ones changes, so each is tried (see findDns).
 */
const RESOLVERS = [
  '178.22.122.100', '185.51.200.2', '78.157.42.100', '78.157.42.101', '10.202.10.10', '10.202.10.11', '10.202.10.202', '10.202.10.102', '185.55.226.26', '185.55.225.25',
  '85.15.1.14', '85.15.1.15', '5.202.100.100', '5.202.100.101', '217.218.127.127', '217.218.155.155', '8.8.8.8', '1.1.1.1', '9.9.9.9'
]

const isIpv4 = (s: string) => /^(\d{1,3}\.){3}\d{1,3}$/.test(s) && s.split('.').every((n) => Number(n) < 256)
const isDomain = (s: string) => s.length <= 120 && /^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$/i.test(s)

// ---------- links ----------

/**
 * A friend's pairing: the link Conduit shows (psiphon://pair/…), the web address around it, or the bare ID.
 * The ID is 32 bytes in base64 without padding.
 */
export function friendFrom(text: string): { id: string; name?: string } | undefined {
  const isId = (s: unknown): boolean => typeof s === 'string' && /^[A-Za-z0-9+/]{43}$/.test(s)
  const t = text.trim()
  if (isId(t)) return { id: t }
  const token = t.match(/\/pair\/([A-Za-z0-9_-]+)/)?.[1] ?? t.match(/^psiphon:\/\/pair\/?\?.*?\b(?:data|token)=([A-Za-z0-9_-]+)/)?.[1]
  if (!token) return undefined
  try {
    const { data } = JSON.parse(Buffer.from(token, 'base64url').toString('utf8')) as { data?: { id?: unknown; name?: unknown } }
    if (!isId(data?.id)) return undefined
    const name = typeof data?.name === 'string' ? data.name.replace(/[\x00-\x1f<>]/g, '').trim().slice(0, 40) : ''
    return { id: data!.id as string, name: name || undefined }
  } catch {
    return undefined
  }
}

const DNS_LINK = 'bridge://dns/'
export function dnsLink(d: DnsSetup): string {
  return DNS_LINK + Buffer.from(JSON.stringify({ d: d.domain, k: d.key })).toString('base64url')
}

/** From the link the server's script prints, or typed by hand. Throws when it can't be right. */
export function dnsFrom(text: string | Partial<DnsSetup>): DnsSetup {
  let domain: unknown
  let key: unknown
  if (typeof text === 'string') {
    const token = text.trim().match(/^bridge:\/\/dns\/([A-Za-z0-9_-]+)$/)?.[1]
    if (!token) throw new Error("This isn't a DNS tunnel link")
    try {
      ;({ d: domain, k: key } = JSON.parse(Buffer.from(token, 'base64url').toString('utf8')) as { d?: unknown; k?: unknown })
    } catch {
      throw new Error("This isn't a DNS tunnel link")
    }
  } else ({ domain, key } = text ?? {})
  const d = String(domain ?? '').trim().toLowerCase().replace(/\.$/, '')
  const k = String(key ?? '').trim()
  if (!isDomain(d)) throw new Error('The tunnel name has to be a domain, such as t.example.com')
  // It goes into the client's settings file between quotes.
  if (!/^[A-Za-z0-9_-]{16,64}$/.test(k)) throw new Error("The key isn't right; copy it again from the server")
  return { domain: d, key: k }
}

/** Google's IDs of the deployed script: the bare ID, or the address Google shows (…/macros/s/<ID>/exec). */
export function scriptIds(text: string): string[] {
  return [...new Set((text.match(/AKfyc[A-Za-z0-9_-]{20,200}/g) ?? []) as string[])].slice(0, 10)
}

// ---------- finding resolvers ----------

/** A DNS question for an address, as bytes. */
function question(name: string, id: number): Buffer {
  const head = Buffer.alloc(12)
  head.writeUInt16BE(id, 0)
  head.writeUInt16BE(0x0100, 2)
  head.writeUInt16BE(1, 4)
  const labels = name.split('.').map((l) => Buffer.concat([Buffer.from([l.length]), Buffer.from(l, 'ascii')]))
  return Buffer.concat([head, ...labels, Buffer.from([0, 0, 16, 0, 1])])
}

/** Whether this resolver brings questions to the tunnel's server and its answers back: only that server answers for a name made up just now. */
export function asksThrough(resolver: string, domain: string, ms: number, port = 53): Promise<number | undefined> {
  return new Promise((resolve) => {
    const id = randomBytes(2).readUInt16BE(0)
    const socket = createSocket('udp4')
    const began = Date.now()
    const end = (took?: number) => {
      clearTimeout(timer)
      clearTimeout(again)
      try {
        socket.close()
      } catch {
        // Closed already.
      }
      resolve(took)
    }
    const timer = setTimeout(end, ms)
    const ask = () => socket.send(question(`${randomBytes(6).toString('hex')}.${domain}`, id), port, resolver, (e) => e && end())
    const again = setTimeout(ask, ms / 2)
    socket.on('error', () => end())
    socket.on('message', (m) => {
      if (m.length < 12 || m.readUInt16BE(0) !== id || !(m[2] & 0x80)) return
      // SERVFAIL, REFUSED and "no such name" are the resolver's own: the question didn't get there.
      end((m[3] & 0x0f) === 0 ? Date.now() - began : undefined)
    })
    ask()
  })
}

// ---------- Google: only the web ----------

/**
 * The Google relay carries web pages only, and what isn't one it would send straight out of the computer,
 * past the VPN (Telegram, for one). So this stands before it: plain web requests and TLS on the web's ports go
 * on, everything else is refused.
 */
export class WebOnlyPort {
  private server?: Server
  private readonly sockets = new Set<Socket>()
  port = 0

  async open(target: number): Promise<number> {
    this.server = createServer((from) => {
      this.keep(from)
      from.setNoDelay(true)
      let got = Buffer.alloc(0)
      let step: 'hello' | 'request' | 'first' = 'hello'
      let request = Buffer.alloc(0)
      let web = 0
      const timer = setTimeout(() => from.destroy(), 30_000)
      from.once('close', () => clearTimeout(timer))
      const refuse = (code: number) => from.end(Buffer.from([5, code, 0, 1, 0, 0, 0, 0, 0, 0]))
      const read = (d: Buffer) => {
        got = Buffer.concat([got, d])
        if (step === 'hello') {
          if (got.length < 2 || got.length < 2 + got[1]) return
          if (got[0] !== 5) return void from.destroy()
          got = got.subarray(2 + got[1])
          step = 'request'
          from.write(Buffer.from([5, 0]))
        }
        if (step === 'request') {
          if (got.length < 5) return
          const length = got[3] === 1 ? 10 : got[3] === 4 ? 22 : got[3] === 3 ? 7 + got[4] : 0
          if (!length) return refuse(8)
          if (got.length < length) return
          request = Buffer.from(got.subarray(0, length))
          got = got.subarray(length)
          web = request.readUInt16BE(length - 2)
          if (request[1] !== 1) return refuse(7)
          if (web !== 443 && web !== 80) return refuse(2)
          step = 'first'
          // The answer comes before the relay is asked: what it is shows only in the first bytes.
          from.write(Buffer.from([5, 0, 0, 1, 0, 0, 0, 0, 0, 0]))
        }
        if (step === 'first' && got.length >= 3) {
          const fits = web === 443 ? got[0] === 0x16 && got[1] === 3 : /^[A-Z]{3}/.test(got.toString('latin1', 0, 3))
          if (!fits) return void from.destroy()
          clearTimeout(timer)
          from.off('data', read)
          from.pause()
          this.relay(from, target, request, got)
        }
      }
      from.on('data', read)
      from.on('error', () => from.destroy())
    })
    await new Promise<void>((resolve, reject) => {
      this.server!.once('error', reject)
      this.server!.listen(0, '127.0.0.1', resolve)
    })
    this.port = (this.server.address() as { port: number }).port
    return this.port
  }

  private keep(s: Socket): void {
    this.sockets.add(s)
    s.once('close', () => this.sockets.delete(s))
  }

  private relay(from: Socket, target: number, request: Buffer, first: Buffer): void {
    const to = connect({ host: '127.0.0.1', port: target }, () => to.write(Buffer.from([5, 1, 0])))
    this.keep(to)
    to.setNoDelay(true)
    to.on('error', () => from.destroy())
    to.on('close', () => from.destroy())
    from.on('close', () => to.destroy())
    let got = Buffer.alloc(0)
    let greeted = false
    const read = (d: Buffer) => {
      got = Buffer.concat([got, d])
      if (!greeted) {
        if (got.length < 2) return
        got = got.subarray(2)
        greeted = true
        to.write(request)
      }
      if (got.length < 10) return
      if (got[1] !== 0) return void from.destroy()
      const length = got[3] === 1 ? 10 : got[3] === 4 ? 22 : 7 + got[4]
      if (got.length < length) return
      to.off('data', read)
      if (got.length > length) from.write(got.subarray(length))
      to.write(first)
      from.pipe(to)
      to.pipe(from)
    }
    to.on('data', read)
  }

  close(): void {
    this.server?.close()
    for (const s of this.sockets) s.destroy()
  }
}

// ---------- the ways themselves ----------

export class OwnWays {
  constructor(
    /** The folder of their programs (resources/ownways). */
    private readonly dir: string | undefined,
    private readonly dataDir: string,
    private readonly free: FreeWays,
    private readonly log: (text: string, level?: 'info' | 'warn' | 'error') => void,
    private readonly kill: (child: Opened['child']) => Promise<void>
  ) {}

  get dnsExe(): string | undefined {
    return this.dir && join(this.dir, exeName('masterdnsvpn'))
  }
  get googleExe(): string | undefined {
    return this.dir && join(this.dir, exeName('mhrv-rs'))
  }

  private get file(): string {
    return join(this.dataDir, 'own-ways.json')
  }
  private read(): Saved {
    try {
      return JSON.parse(readFileSync(this.file, 'utf8')) as Saved
    } catch {
      return {}
    }
  }
  private save(change: Partial<Saved>): void {
    mkdirSync(this.dataDir, { recursive: true })
    writeFileSync(this.file, JSON.stringify({ ...this.read(), ...change }))
  }

  /** The ways that are set up and can be opened now. */
  ready(): OwnKind[] {
    const s = this.read()
    return [...(s.friend ? (['friend'] as const) : []), ...(s.google?.ids.length && this.googleCa() ? (['google'] as const) : []), ...(s.dns ? (['dns'] as const) : [])]
  }

  info(): OwnWaysInfo {
    const { friend, google, dns } = this.read()
    return {
      friend: friend && { name: friend.name },
      google: google?.ids.length ? { scripts: google.ids.length, trusted: !!this.googleCa() && this.caTrusted } : undefined,
      dns: dns && { domain: dns.domain, link: dnsLink(dns), resolvers: dns.resolvers?.length }
    }
  }

  setFriend(text: string): void {
    const friend = friendFrom(text)
    if (!friend) throw new Error("This isn't a pairing link from Conduit")
    this.save({ friend })
  }

  setDns(d: string | Partial<DnsSetup>): void {
    this.save({ dns: dnsFrom(d) })
  }

  remove(kind: OwnKind): void {
    const s = this.read()
    delete s[kind]
    mkdirSync(this.dataDir, { recursive: true })
    writeFileSync(this.file, JSON.stringify(s))
  }

  /** What a kit for the user's own other computer holds, and taking it in again (see kit.ts). */
  export(): Saved {
    const { friend, google, dns } = this.read()
    return { friend, google, dns: dns && { domain: dns.domain, key: dns.key } }
  }
  import(raw: unknown): OwnKind[] {
    const s = (raw && typeof raw === 'object' ? raw : {}) as { friend?: { id?: unknown; name?: unknown }; google?: { ids?: unknown; key?: unknown }; dns?: Partial<DnsSetup> }
    const got: OwnKind[] = []
    const friend = friendFrom(String(s.friend?.id ?? ''))
    if (friend) {
      this.save({ friend: { ...friend, name: typeof s.friend?.name === 'string' ? s.friend.name.slice(0, 40) : undefined } })
      got.push('friend')
    }
    const ids = scriptIds(Array.isArray(s.google?.ids) ? s.google.ids.join(' ') : '')
    if (ids.length && /^[A-Za-z0-9_-]{16,64}$/.test(String(s.google?.key))) {
      this.save({ google: { ids, key: String(s.google!.key) } })
      got.push('google')
    }
    if (s.dns) {
      try {
        this.save({ dns: dnsFrom(s.dns) })
        got.push('dns')
      } catch {
        // A damaged or made-up file: the rest of it still counts.
      }
    }
    return got
  }

  // ---------- Psiphon through a friend ----------

  /** The settings that make Psiphon go only through this friend, as a file for aether's --psiphon-config. */
  friendConfig(): string {
    const { friend } = this.read()
    if (!friend) throw new Error('Set up Psiphon through a friend first, on the Servers page')
    const file = join(this.dataDir, 'friend.json')
    writeFileSync(
      file,
      JSON.stringify({
        InproxyClientPersonalCompartmentID: friend.id,
        LimitTunnelProtocols: [],
        InproxyTunnelProtocolPreferProbability: 1,
        InproxyTunnelProtocolSelectionProbability: 1,
        ServerEntrySignaturePublicKey: PSIPHON_ENTRY_KEY
      })
    )
    return file
  }

  // ---------- Google ----------

  /** The script to paste at script.google.com, with a key of its own that only this Bridge knows. */
  googleScript(): string {
    const key = this.read().google?.key ?? randomBytes(24).toString('base64url')
    this.save({ google: { ids: this.read().google?.ids ?? [], key } })
    const code = readFileSync(join(this.dir ?? '', 'Code.gs'), 'utf8')
    const mine = code.replace('const AUTH_KEY = "CHANGE_ME_TO_A_STRONG_SECRET";', `const AUTH_KEY = "${key}";`)
    if (mine === code) throw new Error('The script in this version of Bridge is damaged; reinstall Bridge')
    return mine
  }

  setGoogle(text: string): GoogleSetup {
    const ids = scriptIds(text)
    if (!ids.length) throw new Error("This isn't the address Google shows after Deploy")
    const key = this.read().google?.key
    if (!key) throw new Error('Copy the script first: it holds a key that Bridge needs')
    this.save({ google: { ids, key } })
    return { scripts: ids.length, trusted: !!this.googleCa() && this.caTrusted }
  }

  private googleCa(): string | undefined {
    const file = LINUX ? linuxRelayCa() : join(process.env.APPDATA ?? '', 'mhrv-rs', 'config', 'ca', 'ca.crt')
    try {
      return readFileSync(file, 'utf8')
    } catch {
      return undefined
    }
  }
  private caTrusted = false

  /** Asks the system whether it trusts the relay's certificate. Changes nothing. */
  async checkCert(): Promise<boolean> {
    if (LINUX) return (this.caTrusted = linuxCaTrusted())
    this.caTrusted = await new Promise<boolean>((resolve) => execFile('certutil', ['-user', '-verifystore', 'Root', GOOGLE_CA], { windowsHide: true, timeout: 10_000 }, (e) => resolve(!e)))
    return this.caTrusted
  }

  /** Windows asks the user itself before it trusts a new certificate, Linux for the password. Only on the user's own click. */
  async setCert(install: boolean): Promise<boolean> {
    if (LINUX) {
      if (install && !this.googleCa()) throw new Error('Open the Google relay once first: it makes its certificate then')
      await linuxSetCa(install)
      if ((await this.checkCert()) !== install) throw new Error(install ? "Linux didn't take the certificate" : 'Linux still has the certificate; remove it again')
      return this.caTrusted
    }
    const exe = this.googleExe
    if (!exe || !existsSync(exe)) throw new Error('The Google relay (mhrv-rs.exe) is missing; reinstall Bridge')
    const text = await new Promise<string>((resolve) =>
      execFile(exe, ['-c', this.googleConfig(0, 0), install ? '--install-cert' : '--remove-cert'], { windowsHide: true, timeout: 120_000 }, (_, out, err) => resolve(`${out}${err}`))
    )
    const trusted = await this.checkCert()
    if (trusted !== install) {
      this.log(`[google] ${text.trim().split(/\r?\n/).slice(-3).join(' | ')}`, 'warn')
      throw new Error(install ? `${OS_NAME} didn't take the certificate` : `${OS_NAME} still has the certificate; remove it again`)
    }
    return trusted
  }

  private googleConfig(port: number, socks: number): string {
    const { google } = this.read()
    const list = (google?.ids ?? []).map((i) => JSON.stringify(i))
    mkdirSync(this.dataDir, { recursive: true })
    const file = join(this.dataDir, 'google.toml')
    writeFileSync(
      file,
      [
        '[relay]',
        'mode = "apps_script"',
        `script_id = ${list.length > 1 ? `[${list.join(', ')}]` : (list[0] ?? '""')}`,
        `auth_key = ${JSON.stringify(google?.key ?? '')}`,
        '[network]',
        'google_ip = "216.239.38.120"',
        'front_domain = "www.google.com"',
        'listen_host = "127.0.0.1"',
        `listen_port = ${port || 18085}`,
        `socks5_port = ${socks || 18086}`,
        'verify_ssl = true',
        '[network.hosts]',
        '[scan]',
        '[logging]',
        // One level lower it writes down every site that is opened.
        'log_level = "warn"',
        '[exit_node]',
        'enabled = false',
        ''
      ].join('\n')
    )
    return file
  }

  private async openGoogle(o: OpenOptions): Promise<Opened> {
    const exe = this.googleExe
    if (!exe || !existsSync(exe)) throw new Error('The Google relay (mhrv-rs.exe) is missing; reinstall Bridge')
    if (!this.read().google?.ids.length) throw new Error('Set up the Google relay first, on the Servers page')
    const inner = await freePort()
    // What Google answers when the address, or who may open it, is wrong: waiting longer changes nothing.
    let refused = 0
    const child = this.free.run(exe, ['-c', this.googleConfig(await freePort(), inner), '--no-cert-check'], (l) => {
      if (/Relay failed.*(HTTP 40[134]|no json in)/.test(l)) {
        if (refused++) return
        l = l.slice(0, 260)
      }
      this.log(`[google] ${l.replace(/\x1b\[[\d;]*m/g, '').replace(/^\[[^\]]*\]-?\[[^\]]*\]\s*/, '')}`)
    }, this.dataDir)
    const gate = new WebOnlyPort()
    const stop = async () => {
      gate.close()
      trustOn(gate.port, undefined)
      await this.kill(child)
    }
    try {
      const port = await gate.open(inner)
      await this.until(child, o, GOOGLE_READY_MS, 'The Google relay', async () => {
        // It makes its certificate when it first starts; the checks of this port have to know it.
        trustOn(port, this.googleCa())
        if (refused > 2) throw new Error("Google doesn't answer at this address. Deploy the script again with access for Anyone, and paste the new address.")
        // Not a page of Google's: those come through without the script.
        return (await quickPing(port, 12_000, 'cloudflare')) !== undefined
      })
      return { port, child, stop }
    } catch (e) {
      await stop()
      throw e
    }
  }

  // ---------- DNS ----------

  /**
   * Asks the known resolvers, this network's own first, whether they reach the tunnel's server. `near`: also
   * the neighbours of the ones inside Iran, which are often resolvers of the same provider.
   */
  async findDns(near = false, show?: (f: DnsFound) => void, stopped: () => boolean = () => false): Promise<DnsFound> {
    const { dns } = this.read()
    if (!dns) throw new Error('Set up the DNS tunnel first')
    const own = getServers().filter(isIpv4)
    const known = [...new Set([...own, ...own.map((ip) => ip.replace(/\d+$/, '1')), ...RESOLVERS])].filter((ip) => !ip.startsWith('127.'))
    const around = near ? known.filter((ip) => !['8.8.8.8', '1.1.1.1', '9.9.9.9'].includes(ip)).flatMap((ip) => Array.from({ length: 254 }, (_, i) => ip.replace(/\d+$/, String(i + 1)))) : []
    const list = [...new Set([...known, ...around])]
    const found: { ip: string; ms: number }[] = []
    const result: DnsFound = { tried: 0, total: list.length, found: 0 }
    let next = 0
    await Promise.all(
      Array.from({ length: 48 }, async () => {
        while (next < list.length && !stopped()) {
          const ip = list[next++]
          const ms = await asksThrough(ip, dns.domain, 4000)
          if (ms !== undefined) found.push({ ip, ms })
          result.tried++
          result.found = found.length
          if (result.tried % 10 === 0) show?.({ ...result })
        }
      })
    )
    found.sort((a, b) => a.ms - b.ms)
    if (found.length) this.save({ dns: { ...dns, resolvers: found.slice(0, 40).map((f) => f.ip), foundAt: Date.now() } })
    this.log(`DNS tunnel: ${found.length} of ${result.tried} resolvers reach the server${found.length ? ` (${found.slice(0, 5).map((f) => `${f.ip} ${f.ms} ms`).join(', ')})` : ''}`)
    return result
  }

  private async openDns(o: OpenOptions): Promise<Opened> {
    const exe = this.dnsExe
    if (!exe || !existsSync(exe)) throw new Error('The DNS tunnel (masterdnsvpn.exe) is missing; reinstall Bridge')
    let { dns } = this.read()
    if (!dns) throw new Error('Set up the DNS tunnel first, on the Servers page')
    if (!dns.resolvers?.length || Date.now() - (dns.foundAt ?? 0) > 24 * 3600_000) {
      o.progress?.('Looking for DNS servers that reach yours')
      await this.findDns(false, undefined, o.cancelled).catch(() => undefined)
      dns = this.read().dns ?? dns
    }
    const run = join(this.dataDir, 'dns')
    mkdirSync(run, { recursive: true })
    const port = await freePort()
    const set: Record<string, string> = { DOMAINS: `[${JSON.stringify(dns.domain)}]`, ENCRYPTION_KEY: JSON.stringify(dns.key), DATA_ENCRYPTION_METHOD: '5', LISTEN_IP: '"127.0.0.1"', LISTEN_PORT: String(port), LOCAL_DNS_ENABLED: 'false', SOCKS5_AUTH: 'false' }
    let config = readFileSync(join(this.dir!, 'masterdnsvpn.toml'), 'utf8')
    for (const [key, value] of Object.entries(set)) {
      const line = new RegExp(`^${key}\\s*=.*$`, 'm')
      if (!line.test(config)) throw new Error("The DNS tunnel's settings in this version of Bridge are damaged; reinstall Bridge")
      config = config.replace(line, () => `${key} = ${value}`)
    }
    writeFileSync(join(run, 'client_config.toml'), config)
    const test = process.env.BRIDGE_TEST_DNS
    writeFileSync(join(run, 'client_resolvers.txt'), (test ? [test] : dns.resolvers?.length ? dns.resolvers : RESOLVERS).join('\n'))
    const child = this.free.run(exe, ['-config', 'client_config.toml', '-resolvers', 'client_resolvers.txt'], (l) => /\[(WARN|ERROR)|Accepted|Total valid|Session init|error/i.test(l) && this.log(`[dns] ${l.replace(/^[\d/]+ [\d:]+ \[[^\]]*\] /, '')}`), run)
    const stop = () => this.kill(child)
    try {
      await this.until(child, o, DNS_READY_MS, 'The DNS tunnel', () => answers(port, 20_000, o.cancelled))
      return { port, child, stop }
    } catch (e) {
      // The servers that worked last may not any more.
      if (!o.cancelled()) this.save({ dns: { domain: dns.domain, key: dns.key } })
      await stop()
      throw e
    }
  }

  private async until(child: NonNullable<Opened['child']>, o: OpenOptions, ms: number, name: string, works: () => Promise<boolean>): Promise<void> {
    const deadline = Date.now() + ms
    while (Date.now() < deadline) {
      if (o.cancelled()) throw new Error('Cancelled')
      if (child.exitCode !== null) throw new Error(`${name} could not start (see Logs)`)
      if (await works()) return
      await new Promise((r) => setTimeout(r, 500))
    }
    throw new Error(`${name} did not connect within ${ms / 1000} s`)
  }

  open(kind: 'google' | 'dns', o: OpenOptions): Promise<Opened> {
    return kind === 'google' ? this.openGoogle(o) : this.openDns(o)
  }
}

/**
 * What to paste on a fresh Linux server abroad: MasterDnsVPN's server from its own release (checked by its
 * hash), as a service on the DNS port. It prints the link for Bridge at the end.
 */
export function dnsServerScript(domain: string): string {
  const d = dnsFrom({ domain, key: 'x'.repeat(32) }).domain
  return `#!/bin/bash
# The server of Bridge's DNS tunnel (MasterDnsVPN ${DNS_SERVER.version}), for ${d}
set -euo pipefail
[ "$(id -u)" = 0 ] || { echo "Run this as root (sudo -i)"; exit 1; }
case "$(uname -m)" in
  x86_64) a=AMD64; h=${DNS_SERVER.amd64} ;;
  aarch64) a=ARM64; h=${DNS_SERVER.arm64} ;;
  *) echo "This kind of server isn't supported: $(uname -m)"; exit 1 ;;
esac
cd /tmp
curl -fsSL -o bridge-dns.tar.gz "https://github.com/masterking32/MasterDnsVPN/releases/download/${DNS_SERVER.version}/MasterDnsVPN_Server_Linux_$a.tar.gz"
echo "$h  bridge-dns.tar.gz" | sha256sum -c --quiet
rm -rf bridge-dns && mkdir bridge-dns && tar -xzf bridge-dns.tar.gz -C bridge-dns
bin=$(find bridge-dns -type f -name 'MasterDnsVPN_Server_*' | head -n1)
conf=$(find bridge-dns -type f -name 'server_config.toml' | head -n1)
mkdir -p /opt/bridge-dns
systemctl stop bridge-dns 2>/dev/null || true
install -m 755 "$bin" /opt/bridge-dns/server
# A key made before is kept, so links already handed out go on working.
[ -s /opt/bridge-dns/encrypt_key.txt ] || head -c 16 /dev/urandom | od -An -tx1 | tr -d ' \\n' > /opt/bridge-dns/encrypt_key.txt
chmod 600 /opt/bridge-dns/encrypt_key.txt
sed -e 's/^DOMAIN *=.*/DOMAIN = ["${d}"]/' -e 's/^UDP_HOST *=.*/UDP_HOST = "0.0.0.0"/' -e 's/^UDP_PORT *=.*/UDP_PORT = 53/' -e 's/^PROTOCOL_TYPE *=.*/PROTOCOL_TYPE = "SOCKS5"/' -e 's/^DATA_ENCRYPTION_METHOD *=.*/DATA_ENCRYPTION_METHOD = 5/' "$conf" > /opt/bridge-dns/server_config.toml
# Ubuntu's own DNS helper holds the port.
if systemctl is-active --quiet systemd-resolved; then
  mkdir -p /etc/systemd/resolved.conf.d
  printf '[Resolve]\\nDNSStubListener=no\\nDNS=1.1.1.1 8.8.8.8\\n' > /etc/systemd/resolved.conf.d/bridge-dns.conf
  systemctl restart systemd-resolved
  ln -sf /run/systemd/resolve/resolv.conf /etc/resolv.conf
fi
if ss -Hlun 'sport = :53' | grep -q .; then echo "Another program uses the DNS port (53) on this server:"; ss -lunp 'sport = :53'; exit 1; fi
cat > /etc/systemd/system/bridge-dns.service <<'EOF'
[Unit]
Description=Bridge DNS tunnel
After=network-online.target
Wants=network-online.target
[Service]
WorkingDirectory=/opt/bridge-dns
ExecStart=/opt/bridge-dns/server -config server_config.toml
Restart=always
RestartSec=3
LimitNOFILE=1048576
[Install]
WantedBy=multi-user.target
EOF
if command -v ufw >/dev/null && ufw status | grep -qw active; then ufw allow 53/udp >/dev/null; fi
if command -v firewall-cmd >/dev/null && firewall-cmd --state >/dev/null 2>&1; then firewall-cmd --permanent --add-port=53/udp >/dev/null; firewall-cmd --reload >/dev/null; fi
systemctl daemon-reload
systemctl enable --now bridge-dns >/dev/null 2>&1
sleep 2
systemctl is-active --quiet bridge-dns || { journalctl -u bridge-dns -n 20 --no-pager; exit 1; }
key=$(tr -d '\\r\\n' < /opt/bridge-dns/encrypt_key.txt)
echo
echo "Ready. Paste this link in Bridge:"
echo "bridge://dns/$(printf '{"d":"${d}","k":"%s"}' "$key" | base64 -w0 | tr '+/' '-_' | tr -d '=')"
`
}
const DNS_SERVER = {
  version: 'v2026.11.18.210322-7198b45',
  amd64: '3ee8168c101ad80a1cd3ef427228f3398c7e6a8a118d411b81eda94c8f8785e6',
  arm64: 'f11d4db086e700edbed4597ab8882ff2e300974bbb22b1bc4b66218ce726f3ee'
}
