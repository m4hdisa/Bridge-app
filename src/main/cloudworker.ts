// The program Bridge puts in the user's own Cloudflare account (see cloudflare.ts): VLESS over WebSocket, TCP
// only, because Workers have no UDP. Plain JavaScript in a string, uploaded as it is; no backticks in it.
//
// A Worker may not open connections to Cloudflare's own addresses, so sites behind Cloudflare go through a
// public NAT64 gateway. Their traffic stays encrypted; the gateway sees which address is asked for.

/**
 * The DNS servers of nat64.net. Which gateway to use is asked there each time (RFC 7050) instead of written down
 * here: its terms want the traffic to follow that, and the gateways may change.
 */
export const DNS64 = ['[2a01:4f8:c2c:123f::1]:53', '[2a00:1098:2b::1]:53', '[2a01:4f9:c010:3f02::1]:53', '[2a00:1098:2c::1]:53']

export const WORKER_FILE = 'worker.js'

export const WORKER = String.raw`import { connect } from 'cloudflare:sockets'

const PAGE = '<!doctype html><meta charset="utf-8"><title>Hello</title><p>Hello.</p>'

export default {
  async fetch(request, env) {
    if ((request.headers.get('Upgrade') || '').toLowerCase() !== 'websocket')
      return new Response(PAGE, { headers: { 'content-type': 'text/html; charset=utf-8' } })
    const [client, server] = Object.values(new WebSocketPair())
    server.accept()
    server.binaryType = 'arraybuffer'
    serve(server, early(request.headers.get('sec-websocket-protocol')), env).catch(() => close(server))
    return new Response(null, { status: 101, webSocket: client })
  }
}

// The first bytes come along in a header, which saves a round trip.
function early(header) {
  if (!header) return undefined
  try {
    return Uint8Array.from(atob(header.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0))
  } catch {
    return undefined
  }
}

function close(ws) {
  try {
    ws.close(1000)
  } catch {}
}

function join(a, b) {
  const out = new Uint8Array(a.length + b.length)
  out.set(a)
  out.set(b, a.length)
  return out
}

/** What the client asks for, or undefined while the header isn't whole yet. Throws for anyone without the ID. */
function readHeader(b, id) {
  if (b.length < 18) return undefined
  let same = 0
  for (let i = 0; i < 16; i++) same |= b[1 + i] ^ id[i]
  if (same) throw new Error('not allowed')
  let at = 18 + b[17]
  if (b.length < at + 4) return undefined
  if (b[at] !== 1) throw new Error('TCP only')
  const port = (b[at + 1] << 8) | b[at + 2]
  const kind = b[at + 3]
  at += 4
  let size = kind === 1 ? 4 : kind === 3 ? 16 : 0
  if (kind === 2) {
    if (b.length < at + 1) return undefined
    size = b[at++]
  }
  if (!size) throw new Error('no address')
  if (b.length < at + size) return undefined
  const a = b.subarray(at, at + size)
  const host =
    kind === 1 ? a.join('.') : kind === 2 ? new TextDecoder().decode(a) : ipv6(a)
  return { host, port, rest: b.subarray(at + size) }
}

async function ipv4Of(host) {
  if (/^\d+\.\d+\.\d+\.\d+$/.test(host)) return host
  if (host.startsWith('[')) return undefined
  const r = await fetch('https://cloudflare-dns.com/dns-query?type=A&name=' + encodeURIComponent(host), { headers: { accept: 'application/dns-json' } })
  const answers = (await r.json()).Answer || []
  return answers.filter((x) => x.type === 1).map((x) => x.data)[0]
}

let gateways = { at: 0, list: [] }

/** The gateways nat64.net gives out now, asked over TCP: the first twelve bytes of each answer for ipv4only.arpa. */
async function askGateways(server) {
  const q = new TextEncoder().encode('\0\x1f\x2b\x2b\x01\0\0\x01\0\0\0\0\0\0\x08ipv4only\x04arpa\0\0\x1c\0\x01')
  const socket = connect(server)
  const timer = setTimeout(() => void socket.close().catch(() => undefined), 5000)
  const found = []
  try {
    const writer = socket.writable.getWriter()
    await writer.write(q)
    const reader = socket.readable.getReader()
    let b = new Uint8Array(0)
    while (b.length < 2 || b.length < 2 + ((b[0] << 8) | b[1])) {
      const { done, value } = await reader.read()
      if (done) return found
      b = join(b, value)
    }
    let at = q.length
    for (let n = (b[8] << 8) | b[9]; n > 0 && at < b.length; n--) {
      while (b[at] && b[at] < 192) at += b[at] + 1
      at += b[at] ? 2 : 1
      const size = (b[at + 8] << 8) | b[at + 9]
      const a = b.subarray(at + 10, at + 10 + size)
      if (b[at + 1] === 28 && size === 16 && a[12] === 192 && a[13] === 0 && a[14] === 0 && a[15] === 170) found.push(a.slice(0, 12))
      at += 10 + size
    }
  } finally {
    clearTimeout(timer)
    void socket.close().catch(() => undefined)
  }
  return found
}

async function gatewaysNow(env) {
  if (Date.now() - gateways.at < 600_000) return gateways.list
  for (const server of (env.DNS64 || '').split(',').filter(Boolean)) {
    const list = await askGateways(server).catch(() => [])
    if (list.length) return (gateways = { at: Date.now(), list }).list
  }
  return gateways.list
}

const ipv6 = (a) => '[' + Array.from({ length: 8 }, (_, i) => ((a[i * 2] << 8) | a[i * 2 + 1]).toString(16)).join(':') + ']'

/** The address itself, then the same one through each gateway. */
async function* routes(host, env) {
  yield host
  const ip = await ipv4Of(host).catch(() => undefined)
  if (!ip) return
  for (const prefix of await gatewaysNow(env)) yield ipv6(join(prefix, Uint8Array.from(ip.split('.').map(Number))))
}

async function serve(ws, first, env) {
  const id = Uint8Array.from(env.ID.replace(/-/g, '').match(/../g), (h) => parseInt(h, 16))
  // Messages in order, as a queue the one loop below reads.
  const queue = []
  let wake = () => undefined
  let over = false
  const push = (x) => (queue.push(x), wake())
  if (first && first.length) queue.push(first)
  ws.addEventListener('message', (e) => push(typeof e.data === 'string' ? new TextEncoder().encode(e.data) : new Uint8Array(e.data)))
  const end = () => ((over = true), wake())
  ws.addEventListener('close', end)
  ws.addEventListener('error', end)
  const next = async () => {
    while (!queue.length && !over) await new Promise((r) => (wake = r))
    return queue.shift()
  }

  let head = new Uint8Array(0)
  let target
  while (!target) {
    const part = await next()
    if (!part || head.length > 4096) return close(ws)
    head = join(head, part)
    target = readHeader(head, id)
  }

  // Kept until the first answer, so another route can start over with the same bytes.
  let sent = target.rest.length ? [target.rest] : []
  let kept = 0
  let answered = false
  let current
  const pump = (async () => {
    for (;;) {
      const part = await next()
      if (!part) break
      if (!answered) {
        sent.push(part)
        kept += part.length
        // A long upload on an open route that says nothing: too much to keep, so it stays there.
        if (current && kept > 1_000_000) (answered = true), (sent = [])
      }
      if (current) await current.write(part).catch(() => undefined)
    }
    if (current) current.end()
  })()

  ws.send(new Uint8Array([head[0], 0]))
  for await (const host of routes(target.host, env)) {
    if (over) break
    let socket
    try {
      socket = connect({ hostname: host, port: target.port })
      await Promise.race([socket.opened, new Promise((_, no) => setTimeout(() => no(new Error('timeout')), 8000))])
      const writer = socket.writable.getWriter()
      // One write after the other, also when more arrives while the kept bytes go out.
      let last = Promise.resolve()
      const write = (part) => (last = last.then(() => writer.write(part)))
      const mine = { write, end: () => void socket.close().catch(() => undefined) }
      for (const part of sent) write(part).catch(() => undefined)
      current = mine
      const reader = socket.readable.getReader()
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        answered = true
        sent = []
        ws.send(value)
      }
    } catch {
      // Refused, or cut off: the next route, unless something was answered already.
    }
    if (current) current.end()
    else if (socket) void socket.close().catch(() => undefined)
    current = undefined
    if (answered) break
  }
  close(ws)
  end()
  await pump
}
`
