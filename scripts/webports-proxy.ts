// A local SOCKS5 proxy with the rules of Mozilla's: TCP to ports 80, 443, 8080 and 8443 only, no UDP.
// It stands in for Firefox VPN in the tests, which have no Mozilla account.
import { connect, createServer, type Server, type Socket } from 'node:net'

export const WEB_PORTS = [80, 443, 8080, 8443]

export interface WebPortsProxy {
  port: number
  /** Bytes carried, both ways. */
  bytes: number
  /** Every target asked for, "host:port", refused ones too. */
  asked: string[]
  /** Breaks every connection and takes no new ones. */
  stop(): void
}

export function webPortsProxy(): Promise<WebPortsProxy> {
  const open = new Set<Socket>()
  const out: WebPortsProxy = { port: 0, bytes: 0, asked: [], stop: () => undefined }
  const server: Server = createServer((c) => {
    open.add(c)
    c.on('close', () => open.delete(c)).on('error', () => c.destroy())
    let step = 0
    let buf = Buffer.alloc(0)
    const onData = (d: Buffer) => {
      buf = Buffer.concat([buf, d])
      if (step === 0) {
        if (buf.length < 2 || buf.length < 2 + buf[1]) return
        buf = buf.subarray(2 + buf[1])
        step = 1
        c.write(Buffer.from([5, 0]))
      }
      if (step !== 1 || buf.length < 5) return
      const type = buf[3]
      const len = type === 1 ? 4 : type === 4 ? 16 : buf[4] + 1
      if (buf.length < 4 + len + 2) return
      const raw = buf.subarray(4, 4 + len)
      const host = type === 1 ? [...raw].join('.') : type === 4 ? (raw.toString('hex').match(/.{4}/g) ?? []).join(':') : raw.subarray(1).toString()
      const port = buf.readUInt16BE(4 + len)
      const rest = buf.subarray(4 + len + 2)
      step = 2
      c.off('data', onData)
      out.asked.push(`${host}:${port}`)
      const answer = (code: number) => c.write(Buffer.from([5, code, 0, 1, 0, 0, 0, 0, 0, 0]))
      if (buf[1] !== 1) return void (answer(7), c.end())
      if (!WEB_PORTS.includes(port)) return void (answer(2), c.end())
      c.pause()
      const up = connect({ host, port, noDelay: true }, () => {
        answer(0)
        if (rest.length) up.write(rest)
        c.pipe(up)
        up.pipe(c)
        c.on('data', (x: Buffer) => (out.bytes += x.length))
        up.on('data', (x: Buffer) => (out.bytes += x.length))
      })
      open.add(up)
      up.on('error', () => c.destroy()).on('close', () => (open.delete(up), c.destroy()))
      c.on('close', () => up.destroy())
    }
    c.on('data', onData)
  })
  out.stop = () => {
    server.close()
    for (const s of open) s.destroy()
  }
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => {
    out.port = (server.address() as { port: number }).port
    resolve(out)
  }))
}
