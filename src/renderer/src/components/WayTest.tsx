// The Servers page's full test: every way in, opened on the user's own internet, and the best one picked.
import { useEffect, useState } from 'react'
import { ChevronDown, LoaderCircle, Phone, Play, Square } from 'lucide-react'
import type { ServerProfile } from '../../../shared/types'
import { wayScore, type FreeKind, type WayTest, type WayTry } from '../../../shared/ways'
import { api, type PageProps } from '../App'
import { ago } from '../format'
import { cn } from '@/lib/utils'
import { t } from '@/i18n'
import { RoundFlag } from '@/components/common'
import { hopName, HopsLabel, PathDiagram, WayIcon } from '@/components/Ways'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardAction, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'

const RUNNING = ['connecting', 'measuring', 'holding']
const ERRORS: Record<string, string> = {
  'did not answer': 'Did not answer',
  'worked once, but not when opened again': 'Worked once, but not when opened again',
  'connected, but no blocked site opened through it': 'Connected, but no blocked site opened',
  'connected, but nothing got through': 'Connected, but nothing got through'
}

/** What a way is doing, or how it ended, in one line. */
function outcome(x: WayTry): string {
  switch (x.state) {
    case 'waiting':
      return t('Waiting')
    case 'connecting':
      return x.again ? t('Trying once more…') : t('Connecting…')
    case 'measuring':
      return t('Measuring the speed…')
    case 'holding':
      return t('Checking that it stays up…')
    case 'skipped':
      return t('Skipped: enough good ways were found')
    case 'ok':
      return x.lost ? t('{n} of {total} requests got lost', { n: x.lost, total: x.probes ?? 0 }) : x.slower ? t('Works, but slower than the others') : t('Works and stays up')
    case 'cut':
      return t('Connected, then was cut')
    case 'fail': {
      const outer = x.error?.match(/^(.+) didn't work$/)
      return outer ? t("{name} didn't work", { name: outer[1] }) : t(ERRORS[x.error ?? ''] ?? "Couldn't connect")
    }
  }
}

function Sites({ x }: { x: WayTry }) {
  if (!x.sites) return null
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span className="flex items-center gap-1" aria-label={t('{n} of {total} blocked sites open', { n: x.sites.filter((s) => s.state === 'ok').length, total: x.sites.length })}>
          {x.sites.map((s) => (
            <span key={s.name} className={cn('size-1.5 rounded-full', s.state === 'ok' ? 'bg-success' : s.state === 'refused' ? 'bg-warning' : 'bg-destructive')} />
          ))}
        </span>
      </TooltipTrigger>
      <TooltipContent>
        {x.sites.map((s) => (
          <div key={s.name}>
            {s.name}: {s.state === 'ok' ? t('opens') : s.state === 'refused' ? t('refuses this exit') : t('does not open')}
          </div>
        ))}
      </TooltipContent>
    </Tooltip>
  )
}

function TryRow({ x, best, confirmed, connected, servers, onUse }: { x: WayTry; best: boolean; confirmed: boolean; connected: boolean; servers: ServerProfile[]; onUse: () => void }) {
  const bad = x.state === 'fail' || x.state === 'cut'
  const measured = x.state === 'ok' || x.state === 'holding' || x.state === 'measuring'
  return (
    <div className={cn('flex flex-wrap items-center gap-x-4 gap-y-1.5 px-5 py-2.5', best && 'bg-primary/8', (bad || x.state === 'waiting') && 'opacity-60')}>
      <span className="flex min-w-56 flex-1 items-center gap-3">
        <span className="flex w-[3.25rem] shrink-0 items-center -space-x-1.5" dir="ltr">
          {x.hops.map((h, i) => (
            <span key={i} className="bg-card grid size-7 place-items-center rounded-full border">
              <WayIcon kind={h.kind} small />
            </span>
          ))}
        </span>
        <span className="flex min-w-0 flex-col gap-0.5">
          <span className="flex min-w-0 items-center gap-2 text-sm font-medium">
            <HopsLabel hops={x.hops} servers={servers} />
            {best && <Badge variant="success">{confirmed ? t('Best, confirmed') : t('Best')}</Badge>}
          </span>
          <span className={cn('text-xs', bad ? 'text-destructive' : 'text-muted-foreground')}>{outcome(x)}</span>
        </span>
      </span>
      {RUNNING.includes(x.state) && <LoaderCircle className="text-brand size-4 animate-spin" />}
      {measured && (
        <span dir="ltr" className="text-muted-foreground tabular flex items-center gap-4 text-xs">
          <Sites x={x} />
          {x.udp !== undefined && (
            <Tooltip>
              <TooltipTrigger asChild>
                <span>
                  <Phone className={cn('size-3.5', x.udp ? 'text-success' : 'opacity-25')} />
                </span>
              </TooltipTrigger>
              <TooltipContent>{x.udp ? t('Calls and games work (UDP passes)') : t('No UDP: calls and games may not work')}</TooltipContent>
            </Tooltip>
          )}
          <span className="w-14 text-end">{x.pingMs !== undefined && `${x.pingMs} ms`}</span>
          <Tooltip>
            <TooltipTrigger asChild>
              <span className="text-foreground w-24 text-end font-medium">{x.mbps !== undefined && `↓ ${x.mbps}${x.upMbps !== undefined ? ` ↑ ${x.upMbps}` : ''}`}</span>
            </TooltipTrigger>
            <TooltipContent>{t('Download and upload, in Mbps')}</TooltipContent>
          </Tooltip>
          <span className="w-4">{x.exit && <RoundFlag code={x.exit} className="size-4" />}</span>
        </span>
      )}
      {/* Also while the test runs: connecting ends it. */}
      <span className="flex w-20 justify-end">
        {(x.state === 'ok' || x.state === 'holding') && (
          <Button size="sm" variant={best ? 'default' : 'outline'} onClick={onUse}>
            {connected ? t('Use') : t('Connect')}
          </Button>
        )}
      </span>
    </div>
  )
}

/** Puts a way the test found in use, whichever entry it belongs to. */
async function choose(x: WayTry): Promise<void> {
  const [h] = x.hops
  if (x.hops.length > 1) return api.useAdvanced(x.hops)
  if (h.kind === 'firefox') return api.addFirefoxServer()
  if (h.kind !== 'warp') return api.useFreeWay(h.kind as FreeKind, h.location)
  // What was tested is WARP alone.
  await api.updateSettings({ warpPsiphon: '' })
  return api.addWarpServer()
}

export function FullTestCard({ servers, connected, run }: { servers: ServerProfile[]; connected: boolean; run: PageProps['run'] }) {
  const [test, setTest] = useState<WayTest>()
  const [open, setOpen] = useState(false)
  useEffect(() => {
    void api.getWayTest().then((x) => {
      setTest((cur) => cur ?? x)
      if (x?.running) setOpen(true)
    })
    return api.onWayTest(setTest)
  }, [])
  const running = !!test?.running
  const tries = test?.tries ?? []
  const done = tries.filter((x) => x.state !== 'waiting' && !RUNNING.includes(x.state)).length
  const best = test?.best === undefined ? undefined : tries[test.best]
  // While it runs the order stays put; afterwards the best is on top and the ones that didn't work at the end.
  const rank = (x: WayTry) => (x === best ? 1e6 : x.state === 'ok' ? 1000 + wayScore(x) : x.state === 'cut' ? 2 : x.state === 'skipped' ? 1 : 0)
  const rows = running ? tries : [...tries].sort((a, b) => rank(b) - rank(a))
  // Drawn above the list: the way opened last while it runs, the best one afterwards.
  const drawn = running ? ([...tries].reverse().find((x) => x.state === 'connecting') ?? [...tries].reverse().find((x) => RUNNING.includes(x.state)) ?? best) : best
  const start = () => {
    setOpen(true)
    void run(
      () => api.testWays(),
      (r) => (r.best !== undefined ? t('Best way selected. Connect from the Dashboard.') : r.error ? t(r.error) : t('Test stopped'))
    )
  }
  return (
    <Card className={cn('gap-0 overflow-hidden', open && rows.length > 0 && 'pb-0')}>
      <CardHeader>
        <CardTitle>{t('Find the best way')}</CardTitle>
        <CardDescription className="max-w-[60ch]">
          {running
            ? test!.step === 'confirm'
                ? t('Opening the best one again, to be sure…')
                : t('Testing: {n} of {total} done', { n: done, total: tries.length })
            : best && test?.finishedAt
              ? t('Last test {when}. Best: {name}', { when: ago(test.finishedAt), name: best.hops.map((h) => hopName(h, servers)).join(' + ') })
              : t('Opens every free way, alone and one inside another, and checks blocked sites, speed and calls. Then it picks the best.')}
        </CardDescription>
        <CardAction className="flex items-center gap-1">
          {running ? (
            <Button variant="outline" onClick={() => run(() => api.stopWayTest())}>
              <Square />
              {t('Stop')}
            </Button>
          ) : (
            <Tooltip>
              <TooltipTrigger asChild>
                {/* A span, so the tooltip still shows while the button is disabled. */}
                <span>
                  <Button disabled={connected} onClick={start}>
                    <Play />
                    {t('Full test')}
                  </Button>
                </span>
              </TooltipTrigger>
              <TooltipContent className="max-w-64">
                {connected ? t('Disconnect first: the test opens each way on your own internet.') : t('Takes about a minute, a little more where much is blocked. Your own servers and public configs are not part of it.')}
              </TooltipContent>
            </Tooltip>
          )}
          {rows.length > 0 && (
            <Button variant="ghost" size="icon-sm" aria-expanded={open} aria-label={open ? t('Collapse') : t('Expand')} onClick={() => setOpen(!open)}>
              <ChevronDown className={cn('transition-transform', !open && '-rotate-90 rtl:rotate-90')} />
            </Button>
          )}
        </CardAction>
      </CardHeader>
      {running && (
        <div className="bg-muted mx-5 mt-4 h-1 overflow-hidden rounded-full">
          <div className="bg-brand h-full rounded-full transition-[width] duration-500" style={{ width: `${Math.max(4, (done / Math.max(1, tries.length)) * 100)}%` }} />
        </div>
      )}
      {open && drawn && (
        <div className="bg-muted/25 mx-5 mt-4 rounded-xl border px-4 py-5">
          <PathDiagram hops={drawn.hops} servers={servers} state={!running || drawn.state !== 'connecting' ? 'on' : 'connecting'} exit={drawn.exit} className="mx-auto max-w-2xl" />
          <p className="text-muted-foreground mt-3 text-center text-xs">
            {running ? (
              outcome(drawn)
            ) : (
              <>
                {test?.confirmed ? t('Best, confirmed') : t('Best')} ·{' '}
                <bdi dir="ltr" className="tabular text-foreground font-medium">
                  {[drawn.mbps !== undefined && `↓ ${drawn.mbps} Mbps`, drawn.pingMs !== undefined && `${drawn.pingMs} ms`].filter(Boolean).join(' · ')}
                </bdi>
              </>
            )}
          </p>
        </div>
      )}
      {open && rows.length > 0 && (
        <div className="mt-4 divide-y border-t">
          {rows.map((x, i) => (
            <TryRow key={i} x={x} best={x === best} confirmed={!!test?.confirmed} servers={servers} connected={connected} onUse={() => void run(async () => (await choose(x), connected || (await api.connect())))} />
          ))}
        </div>
      )}
    </Card>
  )
}
