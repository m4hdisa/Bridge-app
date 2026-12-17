// A tunnel that another can stand in for without anything noticing: sing-box, or the tunnel inside it, is
// given one local port (see SwitchPort), and a second tunnel waits behind it. WARP needs this most when it
// carries another tunnel or runs inside one: it can go silent seconds after it opened, and before 0.9.8 the
// only cure there was to disconnect and connect everything again.
import { connect, createServer, type Server, type Socket } from 'node:net'
import type { Opened } from './ways'

/**
 * A local port whose connections go to whichever tunnel is in use. It only passes bytes on, so the SOCKS
 * handshake is the tunnel's own; its answer to a UDP request names the tunnel's own UDP port, which is why
 * calls and games work through it as well.
 */
export class SwitchPort {
  private server?: Server
  private readonly sockets = new Set<Socket>()
  private target = 0
  port = 0

  async open(target: number): Promise<number> {
    this.target = target
    this.server = createServer((from) => {
      if (!this.target) return void from.destroy()
      const to = connect({ host: '127.0.0.1', port: this.target })
      for (const [a, b] of [[from, to], [to, from]]) {
        this.sockets.add(a)
        a.setNoDelay(true)
        a.on('error', () => b.destroy())
        a.on('close', () => {
          this.sockets.delete(a)
          b.destroy()
        })
      }
      from.pipe(to)
      to.pipe(from)
    })
    await new Promise<void>((resolve, reject) => {
      this.server!.once('error', reject)
      this.server!.listen(0, '127.0.0.1', resolve)
    })
    this.port = (this.server.address() as { port: number }).port
    return this.port
  }

  /** New connections go to `target`; the ones through the old tunnel are closed, so apps open them again at once. */
  switchTo(target: number): void {
    this.target = target
    for (const s of this.sockets) s.destroy()
  }

  close(): void {
    this.server?.close()
    this.server = undefined
    this.target = 0
    for (const s of this.sockets) s.destroy()
  }
}

export interface SteadyHooks {
  /** For the log: "WARP through Firefox VPN". */
  name: string
  /** Opens one more tunnel of the kind and proves it carries traffic; throws when it doesn't. A `spare` has time: it takes its ways one by one, not all at once. */
  open: (halt: () => boolean, spare: boolean) => Promise<Opened>
  /** Without a second tunnel standing by: another is opened only when this one is dead. */
  noSpare?: boolean
  /** Whether a small request through this local port is answered in time. */
  answers: (port: number, ms: number, halt?: () => boolean) => Promise<boolean>
  /** Whether what carries this tunnel answers; the computer's own line when it runs on that. */
  carrier: () => Promise<boolean>
  /** True while connected: a spare is only worth its traffic then. */
  inUse: () => boolean
  log: (text: string, level?: 'info' | 'warn') => void
}

export const STEADY = {
  /** How long after connecting the spare is opened: connecting itself gets the line first. */
  spareAfterMs: 3_000,
  /** How often the spare is asked whether it still works. */
  spareCheckMs: 20_000,
  /** After a spare that didn't open, longer each time. */
  spareAgainMs: 5_000,
  spareAgainMaxMs: 2 * 60_000,
  /** Nothing heard through the tunnel for this long: it is asked itself. */
  quietMs: 3_000,
  /**
   * Silent for this long it counts as dead. On Iranian lines a good tunnel holds everything for 5 to 13 seconds
   * every half a minute and then goes on with nothing lost (a log of 2026-12-17); 0.9.8 moved after 8, and each
   * move cut every open connection. Below the 15 s after which Bridge connects all over (FAILOVER_AFTER_MS).
   */
  deadMs: 14_000,
  /** How long a spare gets to answer. */
  answerMs: 5_000,
  /** How long finding another tunnel may keep Bridge from connecting all over. */
  rescueMs: 25_000
}

const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

export class SteadyTunnel {
  private readonly gate = new SwitchPort()
  private spare?: Opened
  private lastHeard = Date.now()
  private timer?: NodeJS.Timeout
  private busy = false
  private opening = false
  private closed = false
  private spareDue = 0
  private spareFails = 0
  private spareChecked = 0
  private rescueSince = 0
  /** How often another tunnel took over. */
  moves = 0

  constructor(
    private active: Opened,
    private readonly hooks: SteadyHooks,
    private readonly times = STEADY
  ) {}

  async start(): Promise<Opened> {
    const port = await this.gate.open(this.active.port)
    this.lastHeard = Date.now()
    this.timer = setInterval(() => void this.tick(), 500)
    return { port, via: this.active.via, stop: () => this.close() }
  }

  /** Something got an answer through it, so it doesn't have to be asked. */
  heard(): void {
    this.lastHeard = Date.now()
  }

  /** It went silent and another is being opened in its place: connecting all over would only take longer. */
  get rescuing(): boolean {
    return this.rescueSince > 0 && Date.now() - this.rescueSince < this.times.rescueMs
  }

  async close(): Promise<void> {
    if (this.closed) return
    this.closed = true
    clearInterval(this.timer)
    this.gate.close()
    await Promise.all([this.active, this.spare].map((t) => t?.stop().catch(() => undefined)))
  }

  private ended(t: Opened): boolean {
    return !!t.child && (t.child.exitCode !== null || t.child.signalCode !== null)
  }

  private async tick(): Promise<void> {
    if (this.closed) return
    if (!this.hooks.inUse()) return void (this.lastHeard = Date.now())
    void this.tendSpare()
    const quiet = Date.now() - this.lastHeard >= this.times.quietMs
    if (this.busy || !(quiet || this.ended(this.active))) return
    this.busy = true
    try {
      await this.check()
    } catch (e) {
      this.hooks.log(`${this.hooks.name}: ${e instanceof Error ? e.message : e}`, 'warn')
    } finally {
      this.busy = false
    }
  }

  private async check(): Promise<void> {
    const { active } = this
    const { answerMs, deadMs, quietMs } = this.times
    // The program connects its tunnel again by itself when the line broke it, so only a long silence counts.
    if (!this.ended(active)) {
      const since = this.lastHeard
      const left = deadMs - (Date.now() - since)
      const ok = await this.hooks.answers(active.port, Math.max(left, quietMs), () => this.closed || this.lastHeard !== since || this.ended(active))
      if (this.closed) return
      if (ok || this.lastHeard !== since) {
        this.rescueSince = 0
        return void (ok && this.heard())
      }
    }
    const spare = this.spare
    if (spare && !this.ended(spare) && (await this.hooks.answers(spare.port, answerMs)) && !this.closed && this.spare === spare) return this.move(spare, 'went silent, so its spare takes over')
    if (this.closed) return
    // What carries it is down: another tunnel through that would be just as silent.
    if (!(await this.hooks.carrier())) return void (this.lastHeard = Date.now() - this.times.quietMs + 1000)
    if (this.closed) return
    if (spare && this.spare === spare) this.dropSpare()
    this.rescueSince ||= Date.now()
    this.hooks.log(`${this.hooks.name} went silent; opening another tunnel in its place without disconnecting`, 'warn')
    let done = false
    const halt = () => done || this.closed || !this.hooks.inUse()
    // Two at once: apps are waiting. One already being opened as a spare counts as well.
    const tries = [0, 1].map(async () => {
      const t = await this.hooks.open(halt, false)
      if (halt()) {
        await t.stop().catch(() => undefined)
        throw new Error('not needed')
      }
      done = true
      return t
    })
    const won = await Promise.any(tries).catch((e: AggregateError) => {
      if (!this.closed) this.hooks.log(`${this.hooks.name}: no other tunnel opened (${e.errors[0] instanceof Error ? e.errors[0].message : e.errors[0]})`, 'warn')
      return undefined
    })
    if (won) await this.move(won, 'is on another tunnel now')
  }

  private async move(to: Opened, how: string): Promise<void> {
    const old = this.active
    this.active = to
    if (this.spare === to) this.spare = undefined
    this.gate.switchTo(to.port)
    this.rescueSince = 0
    this.moves++
    this.heard()
    this.spareDue = Date.now() + 1000
    this.hooks.log(`${this.hooks.name} ${how}; the VPN stayed connected`)
    await old.stop().catch(() => undefined)
  }

  private dropSpare(): void {
    const spare = this.spare
    this.spare = undefined
    void spare?.stop().catch(() => undefined)
    this.spareDue = Date.now() + this.times.spareAgainMs
  }

  private async tendSpare(): Promise<void> {
    if (this.opening || this.closed) return
    this.opening = true
    try {
      const { spare } = this
      if (spare) {
        if (this.ended(spare)) return this.dropSpare()
        if (Date.now() - this.spareChecked < this.times.spareCheckMs) return
        this.spareChecked = Date.now()
        const ok = (await this.hooks.answers(spare.port, this.times.answerMs)) || (await this.hooks.answers(spare.port, this.times.answerMs))
        // With the line itself down neither answers, and that isn't the spare's fault.
        if (!ok && this.spare === spare && Date.now() - this.lastHeard < this.times.quietMs) this.dropSpare()
        return
      }
      if (this.hooks.noSpare) return
      this.spareDue ||= Date.now() + this.times.spareAfterMs
      if (Date.now() < this.spareDue || this.busy) return
      const halt = () => this.closed || !this.hooks.inUse()
      try {
        const t = await this.hooks.open(halt, true)
        // Closed meanwhile, or the tunnel in use was replaced by this time and has a spare of its own.
        if (halt() || this.spare) return void (await t.stop().catch(() => undefined))
        this.spare = t
        this.spareChecked = Date.now()
        this.spareFails = 0
        this.hooks.log(`${this.hooks.name}: a second tunnel is ready; if this one goes silent, apps move to it at once`)
      } catch {
        this.spareDue = Date.now() + Math.min(this.times.spareAgainMs * 2 ** this.spareFails++, this.times.spareAgainMaxMs)
      }
    } finally {
      this.opening = false
    }
  }
}
