// Hidden name: bridge-hello.exe (native/hello), a small local relay between aether.exe and
// Cloudflare's WARP gateways. It sends the tunnel's first message so that the firewall can't read
// the server name in it, while Cloudflare can, so the tunnel doesn't depend on a clean name. Each
// tunnel gets a relay of its own, which ends with it.
import { execFile, spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { freePort } from './system'

/** The two ways it hides the name (see split in native/hello/hello.go); which one a firewall misses may differ. */
export type HelloStyle = 0 | 1

const RELAY_READY_MS = 5_000
/** The router is asked for its hardware address, which takes a few seconds when it doesn't answer. */
const NETWORK_MS = 4_000

export interface HelloRelay {
  port: number
  stop: () => void
}

export async function startHelloRelay(exe: string | undefined, style: HelloStyle): Promise<HelloRelay> {
  if (!exe || !existsSync(exe)) throw new Error('bridge-hello.exe not found; reinstall Bridge')
  const port = await freePort()
  // Its stdin stays open: it ends by itself when Bridge does.
  const child = spawn(exe, ['relay', String(port), String(style)], { windowsHide: true })
  child.stdin.on('error', () => undefined)
  child.stderr.resume()
  return new Promise((resolve, reject) => {
    const fail = (why: string) => {
      clearTimeout(timer)
      child.kill()
      reject(new Error(`bridge-hello.exe did not start (${why})`))
    }
    const timer = setTimeout(() => fail('no answer'), RELAY_READY_MS)
    child.once('error', (e) => fail(e.message))
    child.once('exit', (code) => fail(`exit code ${code}`))
    child.stdout.once('data', () => {
      clearTimeout(timer)
      child.stdout.resume()
      resolve({ port, stop: () => void child.kill() })
    })
  })
}

export interface NetworkId {
  adapter?: string
  gateway?: string
  mac?: string
}

/**
 * A short code for the internet connection in use, so Bridge can remember what works on each. The
 * router's hardware address tells two networks with the same addresses apart; without one (dial-up,
 * a SIM modem) it is the adapter. Only a hash is kept.
 */
export function networkCode(n: NetworkId): string | undefined {
  const id = n.mac || (n.adapter ? `${n.adapter}|${n.gateway ?? ''}` : '')
  return id ? createHash('sha256').update(id).digest('hex').slice(0, 12) : undefined
}

export function currentNetwork(exe: string | undefined): Promise<string | undefined> {
  if (!exe || !existsSync(exe)) return Promise.resolve(undefined)
  return new Promise((resolve) =>
    execFile(exe, ['network'], { windowsHide: true, timeout: NETWORK_MS }, (_e, stdout) => {
      try {
        resolve(networkCode(JSON.parse(String(stdout)) as NetworkId))
      } catch {
        resolve(undefined)
      }
    })
  )
}
