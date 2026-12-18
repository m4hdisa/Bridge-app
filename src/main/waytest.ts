// The full test (see Core.testWays), and what it asks of each open tunnel with real traffic through its
// local SOCKS port: that sites filtering blocks open with their own certificates, that UDP passes (calls,
// games), and that it keeps carrying requests.
import { createSocket } from 'node:dgram'
import { connect } from 'node:net'
import { connect as tlsConnect } from 'node:tls'
import { bestWay, wayScore, type Hop, type SiteCheck, type WayKind, type WayTest, type WayTry } from '../shared/ways'
import { quickDown, quickExit, quickPing, quickUp, socksDialer, trustFor } from './speedtest'
import type { Opened, OpenOptions } from './ways'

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
const SITE_MS = 7_000

/** The status a site answers with through the tunnel; undefined when nothing came or its certificate is not its own. */
async function siteStatus(port: number, host: string, path: string): Promise<number | undefined> {
  const raw = await socksDialer(port, host)()
  return new Promise((resolve) => {
    const s = tlsConnect({ socket: raw, servername: host, ALPNProtocols: ['http/1.1'], ...trustFor(port) })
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

/** Whether any of the blocked sites answers through it, as soon as one does. */
export async function opensBlocked(port: number): Promise<boolean> {
  const asked = SITES.map(async ({ host, path }) => {
    if ((await Promise.race([siteStatus(port, host, path).catch(() => undefined), new Promise<undefined>((r) => setTimeout(() => r(undefined), SITE_MS + 2000))])) === undefined) throw new Error('dead')
  })
  return Promise.any(asked).then(() => true, () => false)
}

export async function checkSites(port: number): Promise<SiteCheck[]> {
  return Promise.all(
    SITES.map(async ({ name, host, path, ok }) => {
      let status: number | undefined
      // One lost packet isn't a blocked site, but two tries in a row that hang would hold the test up.
      const began = Date.now()
      for (let i = 0; i < 2 && status === undefined && Date.now() - began < SITE_MS / 2; i++) {
        status = await Promise.race([siteStatus(port, host, path).catch(() => undefined), new Promise<undefined>((r) => setTimeout(() => r(undefined), SITE_MS + 2000))])
      }
      return { name, state: status === undefined ? 'dead' : ok.includes(status) ? 'ok' : 'refused' } as SiteCheck
    })
  )
}

/** A DNS question for example.com, as a program sends it over UDP. */
const QUESTION = Buffer.from('4252010000010000000000000765 78616d706c6503636f6d0000010001'.replace(' ', ''), 'hex')

/**
 * Whether a SOCKS5 port says outright that it takes no UDP, as the programs behind TCP-only networks do.
 * Silence or an error is not that answer.
 */
export function refusesUdp(port: number, timeoutMs = 1500): Promise<boolean> {
  return new Promise((resolve) => {
    const s = connect({ host: '127.0.0.1', port })
    const end = (refused: boolean) => {
      clearTimeout(timer)
      s.destroy()
      resolve(refused)
    }
    const timer = setTimeout(() => end(false), timeoutMs)
    s.once('error', () => end(false))
    s.once('close', () => end(false))
    s.once('connect', () => s.write(Buffer.from([5, 1, 0])))
    let got = Buffer.alloc(0)
    let asked = false
    s.on('data', (d: Buffer) => {
      got = Buffer.concat([got, d])
      if (!asked && got.length >= 2) {
        if (got[1] !== 0) return end(false)
        asked = true
        got = got.subarray(2)
        s.write(Buffer.from([5, 3, 0, 1, 0, 0, 0, 0, 0, 0]))
      }
      if (asked && got.length >= 2) end(got[1] !== 0)
    })
  })
}

/** Whether UDP passes: one question to a public DNS server through SOCKS5's UDP ASSOCIATE, three tries. */
export function checkUdp(port: number, timeoutMs = 3000): Promise<boolean> {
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
 * `cut`: the last three (`misses`) went unanswered, which is how filtering ends a tunnel it has recognised.
 */
export async function watchTunnel(port: number, until: number, everyMs: number, stopped: () => boolean, misses = 3): Promise<{ times: number[]; lost: number; cut: boolean }> {
  const times: number[] = []
  let lost = 0
  let missed = 0
  do {
    const at = Date.now()
    const ms = await quickPing(port, 4000)
    if (ms === undefined) {
      lost++
      missed++
    } else {
      missed = 0
      times.push(ms)
    }
    if (missed >= misses) return { times, lost, cut: true }
    while (Date.now() - at < everyMs && Date.now() < until && !stopped()) await new Promise((r) => setTimeout(r, 100))
  } while ((Date.now() < until || missed > 0) && !stopped())
  return { times, lost, cut: !times.length }
}

/** How much one request's time differs from the next one's, on average. */
export function jitterOf(times: number[]): number | undefined {
  if (times.length < 3) return undefined
  return Math.round(times.slice(1).reduce((sum, t, i) => sum + Math.abs(t - times[i]), 0) / (times.length - 1))
}

// ---------- the test itself ----------

/** How long one tunnel gets to open on the computer's own line, and inside another tunnel. */
const OUTER_MS = 40_000
const INNER_MS = 25_000
/** Nothing new opens after this; sooner once a few ways work, so one slow way never holds up the answer. */
const OPEN_MS = 90_000
const ENOUGH_MS = 60_000
const ENOUGH = 3
/** How many tunnels inside others open side by side. */
const AT_ONCE = 8
/** The best few stay open while the rest are tried, and are then watched until they have been up this long. */
const FINALISTS = 3
const HOLD_MS = 20_000
const CONFIRM_HOLD_MS = 5_000
/** Nothing else runs then, so a slow line may take as long as connecting may. */
const ALONE_MS = 75_000
/** The others wait this long for WARP to open. */
const WARP_FIRST_MS = 12_000
/** How long the ways inside WARP get when it only worked alone. */
const INSIDE_LATER_MS = 45_000
/** How long one of the best few may upload. */
const UP_BYTES = 3_000_000
const UP_MS = 4_000
/** At most this much is downloaded per way, for at most this long. */
const DOWN_BYTES = 3_000_000
const DOWN_MS = 2_500
/** A first answer that came too late is worth one more try. */
const RETRY_WITHIN_MS = 25_000

export interface WayTestHost {
  open: (hop: Hop, o: OpenOptions) => Promise<Opened>
  name: (hop: Hop) => string
  log: (text: string, level?: 'info' | 'warn') => void
  show: () => void
  stopped: () => boolean
}

/** An open tunnel, kept while something still uses it: the test, a tunnel inside it, or its place among the best. */
interface Tunnel {
  opened: Opened
  at: number
  users: number
  below?: Tunnel
}

async function release(t: Tunnel): Promise<void> {
  if (--t.users > 0) return
  await t.opened.stop()
  if (t.below) await release(t.below)
}

const middleOf = (times: number[]): number => [...times].sort((a, b) => a - b)[Math.floor(times.length / 2)]

/**
 * Opens each way in `test` with real traffic and picks the best. All the outer tunnels open side by side
 * and stay for the tunnels inside them. Each one has to open blocked sites; speeds are measured one at a
 * time, or each would look slower, and not at all where it couldn't change the outcome. The best few are
 * then watched together. WARP, when it failed or was cut in that crowd, is tried once more with nothing
 * else running, the way connecting opens it. The winner is opened once more from nothing before Bridge
 * believes it.
 */
export async function runWayTest(test: WayTest, host: WayTestHost): Promise<void> {
  const { tries } = test
  const { stopped, show } = host
  const began = Date.now()
  /** Set while WARP, which only worked alone, carries the ways inside it after all. */
  let extra = 0
  const late = () => Date.now() > extra && Date.now() - began > (tries.filter((x) => x.state === 'ok').length >= ENOUGH ? ENOUGH_MS : OPEN_MS)
  const label = (x: WayTry) => x.hops.map(host.name).join(' > ')
  const usesFirefox = (x: WayTry) => x.hops.some((h) => h.kind === 'firefox')

  let measuring: Promise<unknown> = Promise.resolve()
  const oneAtATime = <T>(work: () => Promise<T>): Promise<T> => {
    const next = measuring.then(work, work)
    measuring = next.catch(() => undefined)
    return next
  }
  let busy = 0
  const withSlot = async <T>(work: () => Promise<T>): Promise<T> => {
    while (busy >= AT_ONCE && !stopped()) await new Promise((r) => setTimeout(r, 100))
    busy++
    try {
      return await work()
    } finally {
      busy--
    }
  }

  /** The best ways so far, still open. */
  const podium: { x: WayTry; t: Tunnel }[] = []
  const keep = async (x: WayTry, t: Tunnel): Promise<void> => {
    // Firefox VPN has one program for all its tunnels, which the next way needs.
    if (usesFirefox(x)) return
    t.users++
    podium.push({ x, t })
    podium.sort((a, b) => wayScore(b.x) - wayScore(a.x))
    for (const out of podium.splice(FINALISTS)) await release(out.t)
  }

  const check = async (x: WayTry, port: number, outer?: WayTry): Promise<void> => {
    // As patient as connecting is; on a line that loses packets two answers may come late without the way being bad.
    const first = await watchTunnel(port, Date.now() + 600, 200, stopped, 3)
    if (!first.times.length) throw new Error('connected, but nothing got through')
    x.pingMs = Math.round(middleOf(first.times))
    ;[x.sites, x.udp, x.exit] = await Promise.all([checkSites(port), checkUdp(port), quickExit(port).catch(() => undefined)])
    show()
    if (x.sites.every((c) => c.state === 'dead')) throw new Error('connected, but no blocked site opened through it')
    await oneAtATime(async () => {
      if (stopped()) return
      // With the fastest speed it could have, would it still be behind the best few?
      const top = tries.map(wayScore).sort((a, b) => b - a)[FINALISTS - 1] ?? 0
      const fastest = outer?.mbps === undefined ? 50 : outer.mbps * 2
      if (wayScore({ ...x, state: 'ok', mbps: fastest }) < top) return void (x.slower = true)
      x.state = 'measuring'
      show()
      x.mbps = await quickDown(port, DOWN_BYTES, DOWN_MS)
    })
    x.probes = first.times.length + first.lost
    x.lost = first.lost
    x.jitterMs = jitterOf(first.times)
    x.state = 'ok'
  }

  const tryOnce = async (x: WayTry, outer?: { x: WayTry; t: Tunnel }, isOpen?: () => void): Promise<Tunnel | undefined> => {
    const at = Date.now()
    const until = at + (outer ? INNER_MS : OUTER_MS)
    const off = () => stopped() || late() || Date.now() > until
    x.state = 'connecting'
    show()
    let t: Tunnel | undefined
    if (outer) outer.t.users++
    try {
      const opened = await host.open(x.hops[x.hops.length - 1], { through: outer?.t.opened.port, inside: outer && x.hops[0].kind, cancelled: off })
      t = { opened, at: Date.now(), users: 1, below: outer?.t }
      x.readyMs = t.at - at
      x.via = opened.via
      isOpen?.()
      await check(x, opened.port, outer?.x)
    } catch (e) {
      x.state = 'fail'
      x.error = off() && !t ? 'did not open in time' : e instanceof Error ? e.message : String(e)
    }
    const state = x.state as WayTry['state']
    if (!stopped()) {
      const sites = x.sites?.filter((c) => c.state === 'ok').length
      host.log(
        `Full test: ${label(x)}: ${state === 'ok' ? 'works' : `failed (${x.error})`}${
          x.pingMs === undefined ? '' : `, ready in ${((x.readyMs ?? 0) / 1000).toFixed(1)} s${x.via ? ` (${x.via})` : ''}, ${x.pingMs} ms, ${x.slower ? 'speed not measured, too far behind' : `down ${x.mbps ?? '?'} Mbps`}, ${sites}/${x.sites?.length} sites, UDP ${x.udp ? 'yes' : 'no'}, exit ${x.exit ?? '?'}`
        }`
      )
      show()
    }
    if (state === 'ok') return t
    if (t) await release(t)
    else if (outer) await release(outer.t)
    return undefined
  }

  let warpOpened = !tries.some((x) => x.hops[0].kind === 'warp')
  const group = async (kind: WayKind, firefoxFree: Promise<void>): Promise<void> => {
    // WARP gets the line to itself at first: filtering chokes it when a dozen tunnels open beside it.
    if (kind !== 'warp') {
      const until = Date.now() + WARP_FIRST_MS
      await gaveUp(() => warpOpened || stopped() || Date.now() > until)
      if (stopped()) return
    }
    const alone = tries.find((x) => x.hops.length === 1 && x.hops[0].kind === kind)
    const inner = tries.filter((x) => x.hops.length === 2 && x.hops[0].kind === kind)
    // Only there to carry the others when it isn't asked for itself.
    const x: WayTry = alone ?? { hops: inner[0].hops.slice(0, 1), state: 'waiting' }
    const at = Date.now()
    let t = await tryOnce(x, undefined, () => kind === 'warp' && (warpOpened = true))
    if (!t && !stopped() && !late() && Date.now() - at < RETRY_WITHIN_MS) {
      const { hops } = x
      for (const key of Object.keys(x)) delete (x as unknown as Record<string, unknown>)[key]
      Object.assign(x, { hops, again: true })
      t = await tryOnce(x)
    }
    if (kind === 'warp') warpOpened = true
    if (stopped()) return
    if (!t) {
      for (const i of inner) Object.assign(i, { state: 'fail', error: `${host.name(x.hops[0])} didn't work` })
      return show()
    }
    const tunnel = t
    if (alone) await keep(x, tunnel)
    await Promise.all(
      inner.map(async (i) => {
        const firefox = i.hops[1].kind === 'firefox'
        if (firefox) await Promise.race([firefoxFree, gaveUp(() => stopped() || late())])
        const work = async () => {
          if (stopped()) return
          if (late()) return void (i.state = 'skipped')
          const opened = await tryOnce(i, { x, t: tunnel })
          if (!opened) return
          await keep(i, opened)
          await release(opened)
        }
        await (firefox ? oneFirefox(work) : withSlot(work))
      })
    )
    await release(tunnel)
    show()
  }
  let firefoxTurn: Promise<unknown> = Promise.resolve()
  const oneFirefox = (work: () => Promise<void>): Promise<void> => {
    const next = firefoxTurn.then(work)
    firefoxTurn = next.catch(() => undefined)
    return next
  }

  host.log(`Full test: ${tries.length} way(s)`)
  show()
  const kinds = [...new Set(tries.map((x) => x.hops[0].kind))]
  // Firefox VPN inside the others waits until its own group is done with it.
  const own = kinds.includes('firefox') ? group('firefox', Promise.resolve()) : Promise.resolve()
  await Promise.all([own, ...kinds.filter((k) => k !== 'firefox').map((k) => group(k, own))])
  if (stopped()) return

  if (podium.length) {
    test.step = 'hold'
    for (const { x } of podium) x.state = 'holding'
    show()
    // Before the watching: on a line whose upload is held back, an upload leaves no room for anything
    // else, and every tunnel would look cut.
    for (const { x, t } of podium) if (!stopped()) x.upMbps = (await quickUp(t.opened.port, UP_BYTES, UP_MS)) || undefined
    await Promise.all(podium.map(({ x, t }) => hold(x, t.opened.port, t.at)))
    for (const { t } of podium) await release(t)
    podium.length = 0
  }
  if (stopped()) return

  const warp = tries.find((x) => x.hops.length === 1 && x.hops[0].kind === 'warp')
  if (warp && (warp.state === 'fail' || warp.state === 'cut')) {
    test.step = 'alone'
    await tryAlone(warp)
    if (stopped()) return
  }

  test.step = 'confirm'
  for (let best = bestWay(tries); best !== undefined && !stopped(); best = bestWay(tries)) {
    test.best = best
    show()
    if (await reopens(tries[best].hops)) {
      test.confirmed = true
      return host.log(`Full test: the best way here is ${label(tries[best])}, confirmed with a second connection`)
    }
    if (stopped()) return
    Object.assign(tries[best], { state: 'fail', error: 'worked once, but not when opened again' })
    test.best = undefined
  }
  if (stopped()) return
  host.log('Full test: no way got through on this network now', 'warn')
  test.error = 'No way got through on this network right now. Try again in a few minutes, or on another connection.'

  /** Filtering often lets a tunnel open and cuts it some seconds later. */
  async function hold(x: WayTry, port: number, openedAt: number): Promise<void> {
    const held = await watchTunnel(port, Math.max(Date.now() + 6000, openedAt + HOLD_MS), 1000, stopped)
    if (stopped()) return
    x.probes = (x.probes ?? 0) + held.times.length + held.lost
    x.lost = (x.lost ?? 0) + held.lost
    x.jitterMs = jitterOf(held.times) ?? x.jitterMs
    if (held.times.length) x.pingMs = Math.round(middleOf(held.times))
    x.state = held.cut ? 'cut' : 'ok'
    host.log(`Full test: ${label(x)}: ${held.cut ? 'was cut' : 'stayed up'}, up ${x.upMbps ?? '?'} Mbps, lost ${x.lost}/${x.probes}`)
    show()
  }

  /** One way again with the whole line to itself. One that is cut is opened again at once, as Bridge does while connected. */
  async function tryAlone(x: WayTry): Promise<void> {
    const { hops } = x
    host.log(`Full test: ${label(x)} ${x.state === 'cut' ? 'was cut' : 'failed'} while other ways were being tested, so it is tried once more alone`)
    for (let i = 0; i < 2 && !stopped(); i++) {
      for (const key of Object.keys(x)) delete (x as unknown as Record<string, unknown>)[key]
      Object.assign(x, { hops, again: true, state: 'connecting' })
      show()
      const at = Date.now()
      let opened: Opened | undefined
      try {
        opened = await host.open(hops[0], { patient: true, cancelled: () => stopped() || Date.now() - at > ALONE_MS })
        const openedAt = Date.now()
        x.readyMs = openedAt - at
        x.via = opened.via
        await check(x, opened.port)
        x.state = 'holding'
        show()
        x.upMbps = (await quickUp(opened.port, UP_BYTES, UP_MS)) || undefined
        await hold(x, opened.port, openedAt)
        if ((x.state as WayTry['state']) === 'ok') return void (await insideAlone(x, opened, openedAt))
      } catch (e) {
        if (stopped()) return
        x.state = 'fail'
        x.error = e instanceof Error ? e.message : String(e)
        host.log(`Full test: ${label(x)}: failed alone too (${x.error})`)
        show()
        if (!opened) return
      } finally {
        await opened?.stop()
      }
    }
  }

  /** The ways inside WARP that never had their turn, now that it is up. */
  async function insideAlone(warp: WayTry, opened: Opened, at: number): Promise<void> {
    const inner = tries.filter((x) => x.hops.length === 2 && x.hops[0].kind === 'warp' && x.state !== 'ok' && x.readyMs === undefined)
    if (!inner.length) return
    // They didn't fail: whatever there is no time for is left out.
    for (const x of inner) Object.assign(x, { state: 'waiting', error: undefined })
    extra = Date.now() + INSIDE_LATER_MS
    // The tunnel itself is closed by tryAlone.
    const t: Tunnel = { opened: { ...opened, stop: async () => undefined }, at, users: 1 }
    const one = async (x: WayTry) => {
      if (late()) return
      const up = await tryOnce(x, { x: warp, t })
      if (up) await release(up)
    }
    const firefox = inner.filter((x) => usesFirefox(x))
    await Promise.all([...inner.filter((x) => !usesFirefox(x)).map((x) => withSlot(() => one(x))), (async () => { for (const x of firefox) await one(x) })()])
    for (const x of inner) if (x.state === 'waiting') x.state = 'skipped'
    extra = 0
    show()
  }

  async function reopens(hops: Hop[]): Promise<boolean> {
    const until = Date.now() + ALONE_MS
    const opened: Opened[] = []
    try {
      for (const [i, hop] of hops.entries()) {
        opened.push(await host.open(hop, { through: opened[i - 1]?.port, inside: i ? hops[i - 1].kind : undefined, patient: true, cancelled: () => stopped() || Date.now() > until }))
      }
      const { port } = opened[opened.length - 1]
      const [held, sites] = await Promise.all([watchTunnel(port, Date.now() + CONFIRM_HOLD_MS, 600, stopped), checkSites(port)])
      return !held.cut && sites.some((c) => c.state === 'ok')
    } catch {
      return false
    } finally {
      for (const o of opened.reverse()) await o.stop()
    }
  }
}

async function gaveUp(when: () => boolean): Promise<void> {
  while (!when()) await new Promise((r) => setTimeout(r, 200))
}
