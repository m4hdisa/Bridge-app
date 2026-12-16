// What the full test asks of an open tunnel (see Core.testWays), each with real traffic through its local
// SOCKS port: that sites filtering blocks open with their own certificates, that UDP passes (calls, games),
// and that it keeps carrying requests.
import { createSocket } from 'node:dgram'
import { connect } from 'node:net'
import { connect as tlsConnect } from 'node:tls'
import type { SiteCheck } from '../shared/ways'
import { quickPing, socksDialer } from './speedtest'

/**
 * Sites people connect for. `ok` is the answer of a site that serves this exit; another answer means the
 * site was reached and refused the exit's country or address. OpenAI answers 401 (no key) where it serves
 * and 403 where it doesn't.
 */
const SITES: { name: string; host: string; path: string; ok: number[] }[] = [
  { name: 'YouTube', host: 'www.youtube.com', path: '/generate_204', ok: [204] },
  { name: 'Telegram', host: 'web.telegram.org', path: '/', ok: [200, 301, 302] },
  { name: 'Instagram', host: 'www.instagram.com', path: '/robots.txt', ok: [200] },
  { name: 'ChatGPT', host: 'api.openai.com', path: '/v1/models', ok: [401] },
  { name: 'Discord', host: 'discord.com', path: '/api/v9/gateway', ok: [200] }
]
const SITE_MS = 10_000

/** The status a site answers with through the tunnel; undefined when nothing came or its certificate is not its own. */
async function siteStatus(port: number, host: string, path: string): Promise<number | undefined> {
  const raw = await socksDialer(port, host)()
  return new Promise((resolve) => {
    const s = tlsConnect({ socket: raw, servername: host, ALPNProtocols: ['http/1.1'] })
    const end = (status?: number) => {
      clearTimeout(timer)
      s.destroy()
      raw.destroy()
      resolve(status)
    }
    const timer = setTimeout(end, SITE_MS)
    let head = ''
    s.once('secureConnect', () => s.write(`GET ${path} HTTP/1.1\r\nHost: ${host}\r\nUser-Agent: Mozilla/5.0 (Windows NT 10.0; Win64; x64)\r\nAccept: */*\r\nConnection: close\r\n\r\n`))
    s.on('data', (d: Buffer) => {
      head += d.toString('latin1')
      const status = head.match(/^HTTP\/1\.[01] (\d{3})/)
      if (status) end(Number(status[1]))
    })
    s.once('error', () => end())
    s.once('close', () => end())
  })
}

export async function checkSites(port: number): Promise<SiteCheck[]> {
  return Promise.all(
    SITES.map(async ({ name, host, path, ok }) => {
      let status: number | undefined
      for (let i = 0; i < 2 && status === undefined; i++) {
        status = await Promise.race([siteStatus(port, host, path).catch(() => undefined), new Promise<undefined>((r) => setTimeout(() => r(undefined), SITE_MS + 2000))])
      }
      return { name, state: status === undefined ? 'dead' : ok.includes(status) ? 'ok' : 'refused' } as SiteCheck
    })
  )
}

/** A DNS question for example.com, as a program sends it over UDP. */
const QUESTION = Buffer.from('4252010000010000000000000765 78616d706c6503636f6d0000010001'.replace(' ', ''), 'hex')

/** Whether UDP passes: one question to a public DNS server through SOCKS5's UDP ASSOCIATE, three tries. */
export function checkUdp(port: number, timeoutMs = 5000): Promise<boolean> {
  return new Promise((resolve) => {
    const control = connect({ host: '127.0.0.1', port })
    const udp = createSocket('udp4')
    let again: ReturnType<typeof setInterval> | undefined
    let over = false
    const end = (ok: boolean) => {
      if (over) return
      over = true
      clearTimeout(timer)
      clearInterval(again)
      control.destroy()
      udp.close()
      resolve(ok)
    }
    const timer = setTimeout(() => end(false), timeoutMs)
    control.once('error', () => end(false))
    control.once('close', () => end(false))
    udp.on('error', () => end(false))
    // 10 bytes of SOCKS header come before the answer, which carries the question's own id.
    udp.on('message', (m) => m.length > 12 && m.readUInt16BE(10) === QUESTION.readUInt16BE(0) && end(true))
    let got = Buffer.alloc(0)
    let asked = false
    control.once('connect', () => control.write(Buffer.from([5, 1, 0])))
    control.on('data', (d: Buffer) => {
      got = Buffer.concat([got, d])
      if (!asked && got.length >= 2) {
        if (got[1] !== 0) return end(false)
        asked = true
        got = got.subarray(2)
        control.write(Buffer.from([5, 3, 0, 1, 0, 0, 0, 0, 0, 0]))
      }
      if (asked && !again && got.length >= 10) {
        if (got[1] !== 0 || got[3] !== 1) return end(false)
        const to = got.readUInt16BE(8)
        const ask = () => udp.send(Buffer.concat([Buffer.from([0, 0, 0, 1, 8, 8, 8, 8, 0, 53]), QUESTION]), to, '127.0.0.1')
        ask()
        again = setInterval(ask, 1200)
      }
    })
  })
}

/**
 * Sends a small request every `everyMs` until `until`, and once more if that time has passed already.
 * `cut`: the last three went unanswered, which is how filtering ends a tunnel it has recognised.
 */
export async function watchTunnel(port: number, until: number, everyMs: number, stopped: () => boolean): Promise<{ times: number[]; lost: number; cut: boolean }> {
  const times: number[] = []
  let lost = 0
  let missed = 0
  do {
    const at = Date.now()
    const ms = await quickPing(port, 5000)
    if (ms === undefined) {
      lost++
      missed++
    } else {
      missed = 0
      times.push(ms)
    }
    if (missed >= 3) return { times, lost, cut: true }
    while (Date.now() - at < everyMs && Date.now() < until && !stopped()) await new Promise((r) => setTimeout(r, 100))
  } while ((Date.now() < until || missed > 0) && !stopped())
  return { times, lost, cut: !times.length }
}

/** How much one request's time differs from the next one's, on average. */
export function jitterOf(times: number[]): number | undefined {
  if (times.length < 3) return undefined
  return Math.round(times.slice(1).reduce((sum, t, i) => sum + Math.abs(t - times[i]), 0) / (times.length - 1))
}
