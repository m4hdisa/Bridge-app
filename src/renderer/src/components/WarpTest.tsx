// The network test on the Free WARP card: where WARP is blocked on this network, and which server
// names (the name a WARP tunnel shows the firewall) get through. The best one becomes the one Free
// WARP uses; the user can pick another, or type a name of their own and test it.
import { useEffect, useState } from 'react'
import { Check, CircleDashed, Copy, Gauge, LoaderCircle, Minus, Play, RotateCcw, Search, Square, Stethoscope, X } from 'lucide-react'
import type { WarpCheck, WarpDiagnosis, WarpMethod, WarpNameResult, WarpNames, WarpSpeedFind, WarpSpeedTry } from '../../../shared/types'
import { mbps } from '../format'
import { api, type PageProps } from '../App'
import { cn } from '@/lib/utils'
import { t } from '@/i18n'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Emoji } from '@/components/Emoji'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'

/** Stop for a running test or finder: shows "Stopping…" until it has really ended. */
function StopButton({ running, small }: { running: boolean; small?: boolean }) {
  const [stopping, setStopping] = useState(false)
  useEffect(() => {
    if (!running) setStopping(false)
  }, [running])
  return (
    <Button
      variant="outline"
      size={small ? 'sm' : undefined}
      className={small ? 'shrink-0' : undefined}
      disabled={stopping}
      onClick={() => {
        setStopping(true)
        void api.stopWarpDiagnosis()
      }}
    >
      {stopping ? <LoaderCircle className="animate-spin" /> : <Square />}
      {stopping ? t('Stopping the test…') : t('Stop')}
    </Button>
  )
}

/** Aether's own default: a name the test tries to show whether this network blocks it. */
const AETHER_DEFAULT = 'www.cloudflare.com'

/** The same check Bridge's main process makes (isHostName in warp.ts) before it uses a name. */
const HOST_NAME = /^(?=.{4,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i

const CHECK_LABELS: Record<WarpCheck['id'], string> = {
  internet: 'Your internet',
  address: 'WARP address',
  udp: 'HTTP/3 (UDP)',
  hidden: 'Hidden server name'
}

function checkText(c: WarpCheck): string {
  if (c.state === 'waiting') return t('Waiting')
  if (c.state === 'running') return t('Testing…')
  if (c.state === 'skipped') return t('Not tested')
  if (c.id === 'internet') return c.state === 'ok' ? t('Works ({ms} ms)', { ms: c.ms ?? 0 }) : t("Doesn't work")
  if (c.id === 'address' && c.state === 'ok' && c.ipv6) return t('Reachable only over IPv6 ({ms} ms)', { ms: c.ms ?? 0 })
  if (c.id === 'address') return c.state === 'ok' ? t('Reachable ({ms} ms)', { ms: c.ms ?? 0 }) : t('Blocked')
  if (c.id === 'hidden') return c.state === 'ok' ? t('Gets through: no clean name is needed here') : t("Doesn't get through here")
  return c.state === 'ok' ? t('Gets through') : t('Blocked: Bridge uses HTTP/2, which is slower')
}

function StateIcon({ state }: { state: WarpCheck['state'] | WarpNameResult['state'] }) {
  if (state === 'running') return <LoaderCircle className="text-muted-foreground size-4 animate-spin" />
  if (state === 'ok' || state === 'works') return <Check className="text-success size-4" />
  if (state === 'fail' || state === 'no-tunnel') return <X className="text-destructive size-4" />
  if (state === 'cut') return <X className="text-warning size-4" />
  if (state === 'skipped') return <Minus className="text-muted-foreground size-4" />
  return <CircleDashed className="text-muted-foreground/60 size-4" />
}

function nameText(n: WarpNameResult, finished: boolean): string {
  if (n.state === 'waiting') return finished ? t('Not tested') : t('Waiting')
  if (n.state === 'running') return n.probes ? t('Testing… {ok} of {n} answered', { ok: n.okProbes ?? 0, n: n.probes }) : t('Connecting…')
  if (n.state === 'works') return t(n.ipv6 ? 'Works over IPv6, connects in {s} s' : 'Works, connects in {s} s', { s: ((n.readyMs ?? 0) / 1000).toFixed(1) })
  if (n.state === 'cut') return n.cutAfterS ? t('Connects, then cut after {s} s', { s: n.cutAfterS }) : t('Connects, but no traffic gets through')
  return t("Doesn't connect")
}

/** Names matter over HTTP/2 only, so a network that lets HTTP/3 through can do without a clean one. */
const H3_WORKS = 'No name got through over HTTP/2, but HTTP/3 works on this network, and Free WARP connects with it.'

const HIDDEN_WORKS = 'No name got through, but a hidden server name works on this network, and Free WARP connects with it.'

/** Why Free WARP connects even though no name got through, if it does. */
function withoutNames(d: WarpDiagnosis): string | undefined {
  const ok = (id: WarpCheck['id']) => d.checks.some((c) => c.id === id && c.state === 'ok')
  return ok('hidden') ? HIDDEN_WORKS : ok('udp') ? H3_WORKS : undefined
}

/** What the test found, in a sentence or two. */
function verdict(d: WarpDiagnosis): string | undefined {
  if (d.running || d.error) return undefined
  const tested = d.names.filter((n) => n.state !== 'waiting')
  const works = tested.filter((n) => n.state === 'works')
  const parts: string[] = []
  const def = d.names.find((n) => n.name === AETHER_DEFAULT)
  if (def && (def.state === 'cut' || def.state === 'no-tunnel')) parts.push(t("This network blocks WARP's usual server name ({name}).", { name: AETHER_DEFAULT }))
  if (works.length) parts.push(t('{ok} of {n} names get through. Free WARP now uses {name}.', { ok: works.length, n: tested.length, name: d.current }))
  else if (tested.length && withoutNames(d)) parts.push(t(withoutNames(d)!))
  else if (tested.length) parts.push(t('No name got through here. The firewall may be blocking WARP itself now: try a location through Psiphon, or one of your own servers.'))
  return parts.join(' ')
}

/** Plain text of the result, to send to whoever helps with Bridge. */
function report(d: WarpDiagnosis): string {
  const lines = [`Bridge WARP network test, ${new Date(d.startedAt).toISOString()}`]
  for (const c of d.checks) lines.push(`${c.id}: ${c.state}${c.ipv6 ? ' over IPv6 only' : ''}${c.ms !== undefined ? ` ${c.ms} ms` : ''}`)
  for (const n of d.names) {
    const extra = [n.readyMs !== undefined && `ready ${(n.readyMs / 1000).toFixed(1)} s`, n.probes !== undefined && `${n.okProbes}/${n.probes} answered`, n.cutAfterS !== undefined && `cut after ${n.cutAfterS} s`].filter(Boolean)
    lines.push(`${n.name}: ${n.state}${n.ipv6 ? ' over IPv6' : ''}${extra.length ? ` (${extra.join(', ')})` : ''}`)
  }
  lines.push(`server name now: ${d.current}`)
  if (d.error) lines.push(`error: ${d.error}`)
  return lines.join('\n')
}

/** An icon for the Free WARP card's header; its tooltip says what it does and which name is in use. */
export function WarpTestButton({ connected, run }: { connected: boolean; run: PageProps['run'] }) {
  const [open, setOpen] = useState(false)
  const [names, setNames] = useState<WarpNames>()
  const [d, setD] = useState<WarpDiagnosis>()
  const [custom, setCustom] = useState('')

  useEffect(() => {
    void api.getWarpNames().then((n) => {
      setNames(n)
      setD((cur) => cur ?? n.last)
    })
    return api.onWarpDiagnosis((x) => {
      setD(x)
      if (!x.running) void api.getWarpNames().then(setNames)
    })
  }, [])

  const running = !!d?.running
  // The test runs on the user's own network, even while Bridge stays connected.
  const start = (only?: string[]) => {
    setOpen(true)
    void run(() => api.diagnoseWarp(only)).then(() => api.getWarpNames().then(setNames))
  }
  const choose = (name: string) =>
    run(
      async () => setNames(await api.setWarpName(name)),
      () => (name ? t('Free WARP now uses {name}', { name }) : t('Bridge chooses the server name again'))
    )
  const typed = custom.trim().toLowerCase()
  const typedOk = HOST_NAME.test(typed)
  const testCustom = () => {
    if (typedOk) start([typed])
  }
  const useCustom = () => {
    if (typedOk) void choose(typed).then(() => setCustom(''))
  }
  const current = names?.current ?? d?.current
  const text = d && verdict(d)

  return (
    <>
      <Tooltip>
        <TooltipTrigger asChild>
          {/* A span, so the tooltip still shows while the button is disabled. */}
          <span>
            <Button variant="outline" size="sm" onClick={() => (d ? setOpen(true) : start())}>
              {running ? <LoaderCircle className="animate-spin" /> : <Stethoscope />}
              {running ? t('Testing…') : t('Network test')}
            </Button>
          </span>
        </TooltipTrigger>
        <TooltipContent className="max-w-72">
          <div>
            {t('Finds where WARP is blocked on your network and which server names get through, then uses the best one. Takes about three minutes.')}
          </div>
          {current && (
            <div className="mt-1">
              {t('Server name:')} <span dir="ltr" className="font-mono">{current}</span> · {names?.chosen ? t('chosen by you') : t('chosen by Bridge')}
            </div>
          )}
        </TooltipContent>
      </Tooltip>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Emoji name="test-tube" className="size-6" />
              {t('Network test')}
            </DialogTitle>
            <DialogDescription>
              {t('The firewall can let a WARP tunnel connect and cut it seconds later, depending on the server name the tunnel shows it. So each name gets a real tunnel, kept busy for half a minute.')}
            </DialogDescription>
          </DialogHeader>

          {!d && <p className="text-muted-foreground text-sm">{t('No test yet.')}</p>}

          {d && (
            <div className="flex flex-col gap-3">
              {d.checks.length > 0 && (
                <div className="flex flex-col gap-1.5">
                  {d.checks.map((c) => (
                    <div key={c.id} className="flex items-center gap-2.5 text-sm">
                      <StateIcon state={c.state} />
                      <span className="w-32 shrink-0 font-medium">{t(CHECK_LABELS[c.id])}</span>
                      <span className="text-muted-foreground truncate text-xs">{checkText(c)}</span>
                    </div>
                  ))}
                </div>
              )}

              <div className="flex flex-col gap-1">
                <div className="text-sm font-medium">{t('Server names')}</div>
                {d.names.map((n) => {
                  const inUse = n.name === current
                  return (
                    <div key={n.name} className={cn('flex items-center gap-2.5 rounded-lg border px-3 py-1.5', inUse ? 'border-brand/50 bg-primary/8' : 'border-transparent')}>
                      <StateIcon state={n.state} />
                      <div className="flex min-w-0 flex-1 flex-col">
                        <span dir="ltr" className="max-w-full self-start truncate font-mono text-xs">
                          {n.name}
                        </span>
                        <span className="text-muted-foreground truncate text-xs">{nameText(n, !d.running)}</span>
                      </div>
                      {inUse ? (
                        <Badge variant="primary">{t('In use')}</Badge>
                      ) : (
                        n.state === 'works' && (
                          <Button size="sm" variant="ghost" onClick={() => choose(n.name)}>
                            {t('Use')}
                          </Button>
                        )
                      )}
                    </div>
                  )
                })}
              </div>

              {d.error && <p className="text-destructive text-sm">{d.error === 'Stopped' ? t('Stopped') : t(d.error)}</p>}
              {text && (
                <p className="flex items-start gap-2 text-sm">
                  <Emoji name={d.names.some((n) => n.state === 'works') ? 'party-popper' : 'thinking'} className="size-6" />
                  <span>{text}</span>
                </p>
              )}
            </div>
          )}

          <div className="flex flex-col gap-1.5 border-t pt-3">
            <div className="text-sm font-medium">{t('Your own server name')}</div>
            <p className="text-muted-foreground text-xs">
              {t('A site on Cloudflare that the firewall keeps open. Test it first, or use it straight away; Bridge keeps it until you choose another.')}
            </p>
            <div className="flex gap-2">
              <Input
                dir="ltr"
                spellCheck={false}
                placeholder="example.com"
                aria-label={t('Your own server name')}
                aria-invalid={!!typed && !typedOk}
                className="font-mono text-xs"
                value={custom}
                onChange={(e) => setCustom(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && !running && testCustom()}
              />
              <Button size="sm" variant="outline" disabled={running || !typedOk} onClick={testCustom}>
                <Play />
                {t('Test')}
              </Button>
              <Button size="sm" variant="outline" disabled={running || !typedOk || typed === current} onClick={useCustom}>
                <Check />
                {t('Use')}
              </Button>
            </div>
            {!!typed && !typedOk && <p className="text-destructive text-xs">{t('Type a site name, like example.com')}</p>}
            {typedOk && typed === current && <p className="text-muted-foreground text-xs">{t('Free WARP already uses this name.')}</p>}
            {connected && !running && <p className="text-muted-foreground text-xs">{t('Bridge stays connected: the test runs past the VPN, on your own network.')}</p>}
          </div>

          <DialogFooter className="flex-wrap gap-2">
            {names?.chosen && (
              <Button variant="ghost" onClick={() => choose('')}>
                <RotateCcw />
                {t('Let Bridge choose')}
              </Button>
            )}
            {d && !running && (
              <Button variant="ghost" onClick={() => run(() => navigator.clipboard.writeText(report(d)), () => t('Report copied'))}>
                <Copy />
                {t('Copy report')}
              </Button>
            )}
            {running ? (
              <StopButton running={running} />
            ) : (
              <Button onClick={() => start()}>
                <Play />
                {d ? t('Test again') : t('Start test')}
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}

/**
 * The SNI finder on the Tools page: a quick TLS check of a long list of names (and the user's own),
 * a real WARP tunnel for each that passes, and the clean ones kept for Free WARP, best first.
 */
export function SniFinder({ connected, run }: { connected: boolean; run: PageProps['run'] }) {
  const [names, setNames] = useState<WarpNames>()
  const [d, setD] = useState<WarpDiagnosis>()
  const [extra, setExtra] = useState('')

  useEffect(() => {
    void api.getWarpNames().then((n) => {
      setNames(n)
      if (n.last?.finder) setD(n.last)
    })
    return api.onWarpDiagnosis((x) => {
      if (!x.finder) return
      setD(x)
      if (!x.running) void api.getWarpNames().then(setNames)
    })
  }, [])

  const running = !!d?.running
  const own = extra
    .split(/[\s,]+/)
    .map((n) => n.trim().toLowerCase())
    .filter(Boolean)
  const badOwn = own.find((n) => !HOST_NAME.test(n))
  const start = () => void run(() => api.findWarpNames(own)).then(() => api.getWarpNames().then(setNames))
  const choose = (name: string) => run(async () => setNames(await api.setWarpName(name)), () => t('Free WARP now uses {name}', { name }))
  const forget = (name: string) => run(async () => setNames(await api.forgetWarpName(name)))
  const tested = d?.names.filter((n) => n.state !== 'waiting') ?? []
  // Names that pass show up as soon as their tunnel does, not only once the whole search ends.
  const saved = names?.working ?? []
  const found = d?.finder ? d.names.filter((n) => n.state === 'works' && !saved.includes(n.name)).map((n) => n.name) : []
  const clean = [...saved, ...found]

  return (
    <Card>
      <CardHeader>
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <CardTitle className="flex items-center gap-2">
              <Emoji name="magnifier" className="size-6" />
              {t('SNI finder')}
            </CardTitle>
            <CardDescription className="mt-1.5 max-w-lg">
              {t('Checks dozens of server names on your network and keeps the clean ones for Free WARP: a WARP tunnel that shows one of them gets through. Takes a few minutes.')}
            </CardDescription>
          </div>
          {running ? (
            <StopButton running={running} small />
          ) : (
            <Button size="sm" className="shrink-0" disabled={!!badOwn} onClick={start}>
              <Search />
              {t('Find names')}
            </Button>
          )}
        </div>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {connected && !running && <p className="text-muted-foreground text-xs">{t('Bridge stays connected: the finder runs past the VPN, on your own network.')}</p>}
        {running && d?.background && <p className="text-muted-foreground text-xs">{t('Bridge started this by itself: few of its server names still get through, so it looks for new ones while you stay connected.')}</p>}

        <div className="flex flex-col gap-1.5">
          <label className="text-xs font-medium" htmlFor="sni-extra">
            {t('Your own names to include (optional)')}
          </label>
          <Input
            id="sni-extra"
            dir="ltr"
            spellCheck={false}
            placeholder="example.com, another.com"
            aria-invalid={!!badOwn}
            className="font-mono text-xs"
            value={extra}
            disabled={running}
            onChange={(e) => setExtra(e.target.value)}
          />
          {badOwn && <p className="text-destructive text-xs">{t('"{name}" is not a site name', { name: badOwn })}</p>}
        </div>

        {d?.finder && (
          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between gap-3 text-xs">
              <span className="text-muted-foreground">
                {t('TLS check: {checked} of {total}, {passed} passed', { checked: d.finder.checked, total: d.finder.total, passed: d.finder.passed })}
                {tested.length > 0 && ` · ${t('Tunnels: {n} tested, {ok} clean', { n: tested.length, ok: tested.filter((n) => n.state === 'works').length })}`}
              </span>
              {running && <LoaderCircle className="text-muted-foreground size-3.5 shrink-0 animate-spin" />}
            </div>
            <div className="bg-muted h-1 overflow-hidden rounded-full">
              <div
                className="bg-brand h-full rounded-full transition-[width] duration-500"
                style={{ width: `${Math.round(((d.finder.checked + tested.length) / Math.max(1, d.finder.total + d.finder.passed)) * 100)}%` }}
              />
            </div>
            {d.names.some((n) => n.state === 'running') && (
              <div className="flex flex-col gap-1">
                {d.names
                  .filter((n) => n.state === 'running')
                  .map((n) => (
                    <div key={n.name} className="flex items-center gap-2.5 text-xs">
                      <StateIcon state={n.state} />
                      <span dir="ltr" className="font-mono">
                        {n.name}
                      </span>
                      <span className="text-muted-foreground truncate">{nameText(n, false)}</span>
                    </div>
                  ))}
              </div>
            )}
            {d.error && <p className="text-destructive text-xs">{d.error === 'Stopped' ? t('Stopped. The clean names found so far are kept.') : t(d.error)}</p>}
            {!running && !d.error && tested.length > 0 && !tested.some((n) => n.state === 'works') && (
              <p className="text-xs">
                {t(withoutNames(d) ?? 'No name got through this time. Run it again: the next search goes further down the list.')}
              </p>
            )}
          </div>
        )}

        <div className="flex flex-col gap-1">
          <div className="flex items-center gap-1.5 text-sm font-medium">
            {t('Clean names')}
            {d?.finder && !running && d.names.some((n) => n.state === 'works') && <Emoji name="party-popper" className="size-5" />}
          </div>
          {clean.length === 0 ? (
            <p className="text-muted-foreground text-xs">{t('None yet. Run the finder; Free WARP uses {name} until then.', { name: names?.current ?? 'www.chess.com' })}</p>
          ) : (
            clean.map((name) => {
              const inUse = name === names?.current
              return (
                <div key={name} className={cn('flex items-center gap-2.5 rounded-lg border px-3 py-1.5', inUse ? 'border-brand/50 bg-primary/8' : 'border-transparent')}>
                  <Check className="text-success size-4 shrink-0" />
                  <span dir="ltr" className="min-w-0 flex-1 truncate text-start font-mono text-xs">
                    {name}
                  </span>
                  {inUse ? (
                    <Badge variant="primary">{t('In use')}</Badge>
                  ) : (
                    <Button size="sm" variant="ghost" onClick={() => choose(name)}>
                      {t('Use')}
                    </Button>
                  )}
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Button size="icon-sm" variant="ghost" aria-label={t('Forget')} disabled={running} onClick={() => forget(name)}>
                        <X />
                      </Button>
                    </TooltipTrigger>
                    <TooltipContent>{t('Forget')}</TooltipContent>
                  </Tooltip>
                </div>
              )
            })
          )}
        </div>
      </CardContent>
    </Card>
  )
}

const SPEED_METHOD_LABELS: Partial<Record<WarpMethod, string>> = {
  h2: 'HTTP/2',
  'h2-fragment': 'HTTP/2 + fragment',
  'h2-hidden': 'HTTP/2, hidden name',
  h3: 'HTTP/3',
  wireguard: 'WireGuard'
}

function speedText(x: WarpSpeedTry, finished: boolean): string {
  if (x.state === 'waiting') return finished ? t('Not tested') : t('Waiting')
  if (x.state === 'running') return x.mbps ? mbps(x.mbps) : x.peer ? t('Measuring…') : t('Connecting…')
  if (x.state === 'no-tunnel') return t("Doesn't connect")
  if (x.state === 'cut') return x.mbps ? t('{speed}, then cut', { speed: mbps(x.mbps) }) : t('Connects, but no traffic gets through')
  return x.pingMs ? `${mbps(x.mbps ?? 0)} · ${x.pingMs} ms` : mbps(x.mbps ?? 0)
}

/**
 * The WARP speed finder on the Tools page: each way into Free WARP with the best clean names,
 * measured one at a time on your own network. The fastest that holds is what Fastest connects with.
 */
export function WarpSpeedFinder({ connected, run }: { connected: boolean; run: PageProps['run'] }) {
  const [f, setF] = useState<WarpSpeedFind>()
  const [names, setNames] = useState<WarpNames>()

  useEffect(() => {
    void api.getWarpSpeed().then((x) => x && setF(x))
    void api.getWarpNames().then(setNames)
    return api.onWarpSpeed((x) => {
      setF(x)
      if (!x.running) void api.getWarpNames().then(setNames)
    })
  }, [])

  const running = !!f?.running
  const start = () =>
    void run(async () => {
      if (connected) await api.disconnect()
      return api.findWarpSpeed()
    }).then(() => api.getWarpNames().then(setNames))
  const forget = () => run(async () => setNames(await api.forgetWarpSpeed()), () => t('Free WARP races every way again'))
  const done = f?.tries.filter((x) => x.state !== 'waiting' && x.state !== 'running').length ?? 0
  const fast = names?.fast
  // One row only, even when two tries reached the same gateway.
  const best = f?.best
  const bestIndex = best && !running ? f.tries.findIndex((x) => x.state === 'ok' && x.method === best.method && x.name === best.name && x.peer === best.peer && x.mbps === best.mbps) : -1
  const isBest = (i: number) => i === bestIndex

  return (
    <Card>
      <CardHeader>
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <CardTitle className="flex items-center gap-2">
              <Emoji name="rocket" className="size-6" />
              {t('WARP speed finder')}
            </CardTitle>
            <CardDescription className="mt-1.5 max-w-lg">
              {t('Measures the download of each way into Free WARP with your best clean names, on your own network, and Free WARP connects with the fastest. Takes about five minutes and up to 250 MB of data.')}
            </CardDescription>
          </div>
          {running ? (
            <StopButton running={running} small />
          ) : (
            <Button size="sm" className="shrink-0" onClick={start}>
              <Gauge />
              {t('Find the fastest')}
            </Button>
          )}
        </div>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {connected && !running && <p className="text-warning text-xs">{t('Bridge is connected. The finder disconnects first, because it tests WARP on your own network.')}</p>}

        {f && (
          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between gap-3 text-xs">
              <span className="text-muted-foreground">{t('{done} of {total} ways measured', { done, total: f.tries.length })}</span>
              {running && <LoaderCircle className="text-muted-foreground size-3.5 shrink-0 animate-spin" />}
            </div>
            <div className="bg-muted h-1 overflow-hidden rounded-full">
              <div className="bg-brand h-full rounded-full transition-[width] duration-500" style={{ width: `${Math.round((done / Math.max(1, f.tries.length)) * 100)}%` }} />
            </div>
            <div className="flex flex-col">
              {f.tries.map((x, i) => (
                <div key={i} className={cn('flex items-center gap-2.5 rounded-lg border px-3 py-1.5 text-xs', isBest(i) ? 'border-brand/50 bg-primary/8' : 'border-transparent')}>
                  <StateIcon state={x.state === 'ok' ? 'works' : x.state} />
                  <span className="shrink-0 font-medium" dir="ltr">
                    {t(SPEED_METHOD_LABELS[x.method] ?? x.method)}
                  </span>
                  <span dir="ltr" className="text-muted-foreground min-w-0 truncate font-mono">
                    {x.method !== 'wireguard' && x.name}
                  </span>
                  {x.again && <span className="text-muted-foreground shrink-0">{t('another gateway')}</span>}
                  <span dir="auto" className={cn('tabular ms-auto shrink-0', x.state === 'ok' ? 'font-semibold' : 'text-muted-foreground')}>{speedText(x, !running)}</span>
                  {isBest(i) && <Badge variant="primary">{t('Fastest')}</Badge>}
                </div>
              ))}
            </div>
            {f.error && <p className="text-destructive text-xs">{f.error === 'Stopped' ? t('Stopped. Free WARP keeps connecting as before.') : t(f.error)}</p>}
          </div>
        )}

        {fast ? (
          <div className="flex items-center justify-between gap-4">
            <p className="text-sm">
              {t(fast.method === 'wireguard' ? 'Free WARP connects with {way} first ({speed} when measured).' : 'Free WARP connects with {way} and {name} first ({speed} when measured).', {
                way: t(SPEED_METHOD_LABELS[fast.method] ?? fast.method),
                name: fast.name,
                speed: mbps(fast.mbps)
              })}
            </p>
            <Button variant="ghost" size="sm" className="shrink-0" disabled={running} onClick={() => void forget()}>
              {t('Forget')}
            </Button>
          </div>
        ) : (
          !running && <p className="text-muted-foreground text-xs">{t('Not run yet, so Free WARP races every way and takes the first that works.')}</p>
        )}
      </CardContent>
    </Card>
  )
}
