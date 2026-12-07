// The network test on the Free WARP card: where WARP is blocked on this network, and which server
// names (the name a WARP tunnel shows the firewall) get through. The best one becomes the one Free
// WARP uses; the user can pick another, or type a name of their own and test it.
import { useEffect, useState } from 'react'
import { Check, CircleDashed, Copy, LoaderCircle, Minus, Play, RotateCcw, Search, Square, Stethoscope, X } from 'lucide-react'
import type { WarpCheck, WarpDiagnosis, WarpNameResult, WarpNames } from '../../../shared/types'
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

/** Aether's own default: a name the test tries to show whether this network blocks it. */
const AETHER_DEFAULT = 'www.cloudflare.com'

/** The same check Bridge's main process makes (isHostName in warp.ts) before it uses a name. */
const HOST_NAME = /^(?=.{4,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i

const CHECK_LABELS: Record<WarpCheck['id'], string> = {
  internet: 'Your internet',
  address: 'WARP address',
  udp: 'HTTP/3 (UDP)'
}

function checkText(c: WarpCheck): string {
  if (c.state === 'waiting') return t('Waiting')
  if (c.state === 'running') return t('Testing…')
  if (c.state === 'skipped') return t('Not tested')
  if (c.id === 'internet') return c.state === 'ok' ? t('Works ({ms} ms)', { ms: c.ms ?? 0 }) : t("Doesn't work")
  if (c.id === 'address') return c.state === 'ok' ? t('Reachable ({ms} ms)', { ms: c.ms ?? 0 }) : t('Blocked')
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
  if (n.state === 'works') return t('Works, connects in {s} s', { s: ((n.readyMs ?? 0) / 1000).toFixed(1) })
  if (n.state === 'cut') return n.cutAfterS ? t('Connects, then cut after {s} s', { s: n.cutAfterS }) : t('Connects, but no traffic gets through')
  return t("Doesn't connect")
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
  else if (tested.length) parts.push(t('No name got through here. The firewall may be blocking WARP itself now: try a location through Psiphon, or one of your own servers.'))
  return parts.join(' ')
}

/** Plain text of the result, to send to whoever helps with Bridge. */
function report(d: WarpDiagnosis): string {
  const lines = [`Bridge WARP network test, ${new Date(d.startedAt).toISOString()}`]
  for (const c of d.checks) lines.push(`${c.id}: ${c.state}${c.ms !== undefined ? ` ${c.ms} ms` : ''}`)
  for (const n of d.names) {
    const extra = [n.readyMs !== undefined && `ready ${(n.readyMs / 1000).toFixed(1)} s`, n.probes !== undefined && `${n.okProbes}/${n.probes} answered`, n.cutAfterS !== undefined && `cut after ${n.cutAfterS} s`].filter(Boolean)
    lines.push(`${n.name}: ${n.state}${extra.length ? ` (${extra.join(', ')})` : ''}`)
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
  // The test runs on the user's own network, so a connection is ended first.
  const start = (only?: string[]) => {
    setOpen(true)
    void run(async () => {
      if (connected) await api.disconnect()
      return api.diagnoseWarp(only)
    }).then(() => api.getWarpNames().then(setNames))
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
            <Button variant="ghost" size="icon-sm" aria-label={t('Network test')} onClick={() => (d || connected ? setOpen(true) : start())}>
              {running ? <LoaderCircle className="animate-spin" /> : <Stethoscope />}
            </Button>
          </span>
        </TooltipTrigger>
        <TooltipContent className="max-w-72">
          <div className="font-medium">{running ? t('Testing…') : t('Network test')}</div>
          <div>
            {connected && !d
              ? t('Disconnect to run the network test: it tests WARP on your own network. You can still type a server name of your own.')
              : t('Finds where WARP is blocked on your network and which server names get through, then uses the best one. Takes about three minutes.')}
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
            {connected && !running && <p className="text-warning text-xs">{t('Bridge is connected. A test disconnects first, because it runs on your own network.')}</p>}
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
              <Button variant="outline" onClick={() => api.stopWarpDiagnosis()}>
                <Square />
                {t('Stop')}
              </Button>
            ) : (
              <Button onClick={() => start()}>
                <Play />
                {connected ? t('Disconnect and test') : d ? t('Test again') : t('Start test')}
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
  const start = () =>
    void run(async () => {
      if (connected) await api.disconnect()
      return api.findWarpNames(own)
    }).then(() => api.getWarpNames().then(setNames))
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
            <Button variant="outline" size="sm" className="shrink-0" onClick={() => void api.stopWarpDiagnosis()}>
              <Square />
              {t('Stop')}
            </Button>
          ) : (
            <Button size="sm" className="shrink-0" disabled={!!badOwn} onClick={start}>
              <Search />
              {t('Find names')}
            </Button>
          )}
        </div>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {connected && !running && <p className="text-warning text-xs">{t('Bridge is connected. The finder disconnects first, because it tests WARP on your own network.')}</p>}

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
          </div>
        )}

        <div className="flex flex-col gap-1">
          <div className="flex items-center gap-1.5 text-sm font-medium">
            {t('Clean names')}
            {d?.finder && !running && d.names.some((n) => n.state === 'works') && <Emoji name="party-popper" className="size-5" />}
          </div>
          {clean.length === 0 ? (
            <p className="text-muted-foreground text-xs">{t('None yet. Run the finder; Free WARP uses chatgpt.com until then.')}</p>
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
