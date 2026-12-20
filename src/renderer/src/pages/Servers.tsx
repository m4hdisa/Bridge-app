import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { Check, ChevronRight, ClipboardPaste, Copy, Ellipsis, FileText, Globe, Info, Link2, Monitor, Plus, RefreshCw, Repeat, Route, Shuffle, Sparkles, Trash2, TriangleAlert, Unplug, Zap } from 'lucide-react'
import { AUTO_SERVER, type CoreStatus, type FirefoxInfo, type ImportResult, type ServerProfile, type Subscription } from '../../../shared/types'
import { api, type PageProps } from '../App'
import { ago, bytes } from '../format'
import { cn } from '@/lib/utils'
import { t } from '@/i18n'
import { THROUGH_KINDS, WAY_NAMES, type FreeKind, type Hop } from '../../../shared/ways'
import { byPing, Flag, LatencyPill, PageHeader } from '@/components/common'
import { FoldButton, foldedCard, foldedHeader, foldTitle, useFolded } from '@/components/Fold'
import { hopName, Path, relayConfigs, showPanel, WayIcon, type PathStop } from '@/components/Ways'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Input, Textarea } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Alert, AlertDescription, Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/misc'
import { Progress } from '@/components/ui/progress'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { Emoji } from '@/components/Emoji'


const DAY = 86400_000

export function importMessage(r: ImportResult): string {
  return r.errors.length ? t('{added} added · {skipped} not supported', { added: r.added, skipped: r.errors.length }) : t(r.added === 1 ? '{n} server added' : '{n} servers added', { n: r.added })
}

/** The user's own configs and subscriptions. The free ways, and the public configs, are on the Free page. */
export function Servers({ state, status, run }: PageProps) {
  const [testing, setTesting] = useState<string>()
  const [pasteOpen, setPasteOpen] = useState(false)
  const [subOpen, setSubOpen] = useState(false)
  const [manualFolded, foldManual] = useFolded('manual')

  const test = async (key: string, ids?: string[]) => {
    setTesting(key)
    await run(() => api.testLatency(ids))
    setTesting(undefined)
  }
  const firefox = state.servers.find((s) => s.firefox)
  const manual = byPing(state.servers.filter((s) => !s.subscriptionId && s.engine !== 'aether' && !s.firefox && !s.way))
  const ownSubs = state.subscriptions.filter((s) => !s.public)
  const ownIds = new Set(ownSubs.map((s) => s.id))
  const own = state.servers.filter((s) => (s.subscriptionId ? ownIds.has(s.subscriptionId) : manual.includes(s)))
  const through = state.settings.through ?? ''
  const row = (s: ServerProfile) => <ServerRow key={s.id} server={s} servers={state.servers} through={through} selected={s.id === state.selectedServerId} pinging={state.pinging?.includes(s.id)} run={run} />
  // The config whose details show beside the list: the one picked there, else the one in use, else the first.
  const [detailId, setDetailId] = useState<string>()
  const panelRef = useRef<HTMLDivElement>(null)
  const detail = own.find((s) => s.id === detailId) ?? own.find((s) => s.id === state.selectedServerId) ?? own[0]

  return (
    <>
      <PageHeader
        title={t('Servers')}
        description={
          state.settings.autoServer
            ? t('Auto is on: Bridge uses the server with the best ping (highlighted). Picking a server here turns Auto off.')
            : t('Your own configs and subscriptions. The free ways to connect are on the Free page.')
        }
        actions={
          <>
            <Button variant="outline" disabled={!!testing || !own.length} onClick={() => test('all', own.map((s) => s.id))}>
              <Zap className={cn(testing === 'all' && 'animate-pulse')} />
              {testing === 'all' ? t('Testing…') : t('Test all')}
            </Button>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button>
                  <Plus />
                  {t('Add servers')}
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-60">
                <DropdownMenuItem onClick={() => setSubOpen(true)}>
                  <Link2 />
                  {t('Subscription link…')}
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => run(() => api.importClipboard(), importMessage)}>
                  <ClipboardPaste />
                  {t('Links from clipboard')}
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => setPasteOpen(true)}>
                  <FileText />
                  {t('Paste links…')}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </>
        }
      />

      <ConfigDetails.Provider value={{ id: detail?.id, show: (id, bring = true) => (setDetailId(id), bring && showPanel(panelRef.current)) }}>
      <div className="@container">
      <div className="grid items-start gap-4 @min-[56rem]:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
      <div className="flex min-w-0 flex-col gap-4">
        <AutoCard on={state.settings.autoServer} count={own.length} run={run} />
        <ThroughCard through={through} firefox={!!firefox} status={status} run={run} />

        {!ownSubs.length && !manual.length && (
          <Card className="border-dashed shadow-none">
            <CardContent className="flex flex-wrap items-center justify-between gap-4">
              <p className="text-muted-foreground max-w-[55ch] text-sm">{t('Have a subscription link, or a vless, vmess, trojan, ss or hysteria2 link? Add it here.')}</p>
              <div className="flex flex-wrap gap-2">
                <Button variant="outline" onClick={() => run(() => api.importClipboard(), importMessage)}>
                  <ClipboardPaste />
                  {t('Import from clipboard')}
                </Button>
                <Button variant="outline" onClick={() => setSubOpen(true)}>
                  <Link2 />
                  {t('Add subscription')}
                </Button>
              </div>
            </CardContent>
          </Card>
        )}

        {ownSubs.map((sub) => (
          <SubscriptionCard key={sub.id} sub={sub} servers={byPing(state.servers.filter((s) => s.subscriptionId === sub.id))} row={row} testing={testing === sub.id} onTest={(ids) => test(sub.id, ids)} run={run} />
        ))}

        {manual.length > 0 && (
          <Card className={cn(manualFolded && foldedCard)}>
            <CardHeader className={cn(manualFolded && foldedHeader)}>
              <CardTitle className={foldTitle} onClick={() => foldManual()}>
                <Emoji name="memo" className="size-6" />
                {t('Manual configs')}
              </CardTitle>
              {!manualFolded && <CardDescription>{t('Imported from links.')}</CardDescription>}
              <CardAction className="flex items-center gap-1">
                <Button variant="ghost" size="sm" disabled={!!testing} onClick={() => test('manual', manual.map((s) => s.id))}>
                  <Zap />
                  {t('Test')}
                </Button>
                <FoldButton folded={manualFolded} onToggle={() => foldManual()} />
              </CardAction>
            </CardHeader>
            {!manualFolded && <CardContent className="flex flex-col gap-1.5">{manual.map(row)}</CardContent>}
          </Card>
        )}
      </div>
      {detail && (
        <div ref={panelRef} className="min-w-0 @min-[56rem]:sticky @min-[56rem]:top-5">
          <ConfigPanel key={detail.id} server={detail} servers={state.servers} through={through} selected={detail.id === state.selectedServerId} run={run} />
        </div>
      )}
      </div>
      </div>
      </ConfigDetails.Provider>

      <PasteDialog open={pasteOpen} onOpenChange={setPasteOpen} run={run} />
      <SubscriptionDialog open={subOpen} onOpenChange={setSubOpen} run={run} />
    </>
  )
}

/** Auto: Bridge uses whichever of the user's own configs answers fastest (Settings.autoServer). */
function AutoCard({ on, count, run }: { on: boolean; count: number; run: PageProps['run'] }) {
  return (
    <Card className={cn('gap-0 py-0', on && 'border-brand/50')}>
      <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
        <div className="flex min-w-0 flex-1 items-center gap-3">
          <span className="bg-primary/10 grid size-10 shrink-0 place-items-center rounded-lg">
            <Zap className="text-brand size-5" />
          </span>
          <div className="min-w-0">
            <div className="font-semibold tracking-[-0.01em]">{t('Auto')}</div>
            <p className="text-muted-foreground mt-0.5 text-xs leading-relaxed">{t('Bridge uses whichever of your configs answers fastest, and moves when it stops.')}</p>
          </div>
        </div>
        {on ? (
          <Badge variant="primary">
            <Check />
            {t('In use')}
          </Badge>
        ) : (
          <Button size="sm" variant="outline" disabled={!count} onClick={() => run(() => api.selectServer(AUTO_SERVER))}>
            {t('Use')}
          </Button>
        )}
      </div>
    </Card>
  )
}

const THROUGH_HINT =
  "The free way connects first, then your config connects inside it, so your server is reached even where it is filtered. Sites see your server's address. Most free ways carry TCP only, so configs that need UDP (Hysteria, TUIC, WireGuard) may not connect through them."
/** Radix' Select takes no empty value. */
const STRAIGHT = 'straight'

/** Settings.through: what the user's own configs (and public configs) go through. Firefox VPN only for someone signed in to it. */
function ThroughCard({ through, firefox, status, run }: { through: string; firefox: boolean; status: CoreStatus; run: PageProps['run'] }) {
  const [signedIn, setSignedIn] = useState(false)
  useEffect(() => {
    if (!firefox) return setSignedIn(false)
    const take = (i: FirefoxInfo) => setSignedIn(i.accounts.some((a) => a.status === 'ready' || a.active))
    void api.firefoxInfo().then(take, () => setSignedIn(false))
    return api.onFirefoxInfo(take)
  }, [firefox])
  const kinds = THROUGH_KINDS.filter((k) => k !== 'firefox' || signedIn || through === 'firefox')
  const name = (k: string) => (k === 'warp' ? t('Free WARP') : t(WAY_NAMES[k as FreeKind | 'firefox']))
  return (
    <Card className="gap-0 py-0">
      <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
        <div className="min-w-0 flex-1">
          <div className="font-semibold tracking-[-0.01em]">{t('Your configs go through')}</div>
          <p className="text-muted-foreground mt-1 max-w-[75ch] text-xs leading-relaxed">{t(THROUGH_HINT)}</p>
        </div>
        <Select value={through || STRAIGHT} onValueChange={(v) => run(() => api.updateSettings({ through: v === STRAIGHT ? '' : v }))}>
          <SelectTrigger className="w-60 max-w-full" aria-label={t('Your configs go through')}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent align="end">
            <SelectItem value={STRAIGHT}>{t('Straight (no free way)')}</SelectItem>
            <SelectItem value="auto">
              <span className="flex items-center gap-2">
                <Sparkles className="text-brand size-4" />
                {t('Auto connection')}
              </span>
            </SelectItem>
            {kinds.map((k) => (
              <SelectItem key={k} value={k}>
                <span className="flex items-center gap-2">
                  <WayIcon kind={k} small />
                  {name(k)}
                </span>
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <p className="text-muted-foreground border-t border-dashed px-5 py-2.5 text-xs">
        {through && status.state === 'running' && status.hops?.some((h) => h.kind === 'server') ? `${t('Changing this reconnects.')} ` : ''}
        {t('A config can have its own relay instead: pick it, then Advanced in its details.')}
      </p>
    </Card>
  )
}

function SubscriptionCard(props: {
  sub: Subscription
  servers: ServerProfile[]
  /** Draws one of its configs. */
  row: (s: ServerProfile) => ReactNode
  testing: boolean
  onTest: (ids: string[]) => void
  run: PageProps['run']
}) {
  const { sub, servers, row, testing, onTest, run } = props
  const [updating, setUpdating] = useState(false)
  const skipped = sub.skipped || []
  const u = sub.usage
  const used = u ? u.upload + u.download : 0
  const pct = u && u.total ? Math.min(100, (used / u.total) * 100) : 0
  const daysLeft = u?.expire ? Math.ceil((u.expire * 1000 - Date.now()) / DAY) : undefined
  const expired = daysLeft !== undefined && daysLeft <= 0
  const responding = servers.filter((s) => s.latency !== undefined && s.latency >= 0).length
  const tested = servers.some((s) => s.latency !== undefined)
  const [folded, fold] = useFolded(`sub-${sub.id}`)

  return (
    <Card className={cn((sub.lastError || expired) && 'border-destructive/40', folded && foldedCard)}>
      <CardHeader className={cn(folded && foldedHeader)}>
        <CardTitle className={foldTitle} onClick={() => fold()}>
          <Emoji name="inbox" className="size-6" />
          {sub.name || t('Subscription')}
        </CardTitle>
        {!folded && <CardDescription className="min-w-0 truncate font-mono text-xs">{sub.url}</CardDescription>}
        <CardAction className="flex items-center gap-1">
          <Tooltip>
            <TooltipTrigger asChild>
              <Button variant="ghost" size="icon-sm" disabled={testing || !servers.length} onClick={() => onTest(servers.map((s) => s.id))}>
                <Zap className={cn(testing && 'animate-pulse text-brand')} />
              </Button>
            </TooltipTrigger>
            <TooltipContent>{t('Test latency')}</TooltipContent>
          </Tooltip>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="icon-sm"
                disabled={updating}
                onClick={async () => {
                  setUpdating(true)
                  await run(() => api.updateSubscription(sub.id), importMessage)
                  setUpdating(false)
                }}
              >
                <RefreshCw className={cn(updating && 'animate-spin')} />
              </Button>
            </TooltipTrigger>
            <TooltipContent>{t('Update now')}</TooltipContent>
          </Tooltip>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon-sm">
                <Ellipsis />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onClick={() => run(() => navigator.clipboard.writeText(sub.url), () => t('Subscription URL copied'))}>
                <Copy />
                {t('Copy URL')}
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem variant="destructive" onClick={() => run(() => api.removeSubscription(sub.id), () => `Removed ${sub.name || 'subscription'}`)}>
                <Trash2 />
                {t('Remove subscription')}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <FoldButton folded={folded} onToggle={() => fold()} />
        </CardAction>
      </CardHeader>

      {!folded && (
      <CardContent className="flex flex-col gap-4">
        <div className="bg-muted/20 grid grid-cols-2 overflow-hidden rounded-lg border md:grid-cols-4">
          <Tile label={t('Traffic')} className="border-b md:border-b-0">
            {u && !u.total && u.remaining !== undefined ? (
              <>
                <div className="tabular font-medium">{t('{size} left', { size: bytes(u.remaining) })}</div>
                <div className="text-muted-foreground text-xs">{t('From the config name')}</div>
              </>
            ) : u && (u.total || u.upload || u.download) ? (
              <>
                <div className="tabular font-medium">
                  {bytes(used)} <span className="text-muted-foreground font-normal">/ {u.total ? bytes(u.total) : '∞'}</span>
                </div>
                {u.total > 0 && <Progress value={pct} className="mt-1.5" indicatorClassName={pct > 90 ? 'bg-destructive' : pct > 70 ? 'bg-warning' : undefined} />}
              </>
            ) : (
              <div className="text-muted-foreground">{t('Not reported')}</div>
            )}
          </Tile>
          <Tile label={t('Expires')} className="border-b border-s md:border-b-0">
            {u?.expire ? (
              <>
                <div className={cn('font-medium', expired ? 'text-destructive' : daysLeft! <= 3 && 'text-warning')}>{expired ? t('Expired') : t('{n} days left', { n: daysLeft! })}</div>
                <div className="text-muted-foreground text-xs">{new Date(u.expire * 1000).toLocaleDateString()}</div>
              </>
            ) : (
              <div className="text-muted-foreground">{t('Never')}</div>
            )}
          </Tile>
          <Tile label={t('Configs')} className="md:border-l">
            <div className="font-medium">
              {t('{n} usable', { n: servers.length })} <span className="text-muted-foreground font-normal">{t('of {total}', { total: sub.total ?? servers.length })}</span>
            </div>
            <div className="text-muted-foreground text-xs">{tested ? t('{n} responding', { n: responding }) : t('Not tested yet')}</div>
          </Tile>
          <Tile label={t('Updated')} className="border-s">
            <div className="font-medium">{sub.updatedAt ? ago(sub.updatedAt) : t('Never')}</div>
            <div className="text-muted-foreground text-xs">{t('Auto every {n}h', { n: sub.updateHours || 12 })}</div>
          </Tile>
        </div>

        {sub.lastError && (
          <Alert variant="destructive">
            <TriangleAlert />
            <AlertDescription>{t('Last update failed: {error}', { error: sub.lastError })}</AlertDescription>
          </Alert>
        )}

        <div className="flex flex-col gap-1.5">{servers.map(row)}</div>

        {skipped.length > 0 && (
          <Collapsible>
            <CollapsibleTrigger className="group text-muted-foreground hover:text-foreground flex cursor-pointer items-center gap-1.5 text-xs font-medium">
              <ChevronRight className="size-3.5 transition-transform group-data-[state=open]:rotate-90" />
              {t(skipped.length > 1 ? '{n} configs not supported by either core' : '{n} config not supported by either core', { n: skipped.length })}
            </CollapsibleTrigger>
            <CollapsibleContent className="mt-2 flex flex-col gap-1.5">
              {skipped.map((c, i) => (
                <div key={i} className="bg-muted/20 flex items-center gap-3 rounded-lg border border-dashed px-3 py-2 opacity-80">
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm">{c.name}</div>
                    <div className="text-warning truncate text-xs">{c.reason}</div>
                  </div>
                  <Badge variant="outline">{c.kind}</Badge>
                </div>
              ))}
            </CollapsibleContent>
          </Collapsible>
        )}
      </CardContent>
      )}
    </Card>
  )
}

/** One cell of the subscription's summary box. */
function Tile({ label, className, children }: { label: string; className?: string; children: ReactNode }) {
  return (
    <div className={cn('flex min-w-0 flex-col gap-0.5 px-3.5 py-2.5 text-sm', className)}>
      <div className="text-muted-foreground text-xs font-medium">{label}</div>
      {children}
    </div>
  )
}

/**
 * One config. `servers` and `through` (Settings.through) let it show, and change, what it goes through:
 * its own relay (ServerProfile.through) over "Your configs go through".
 */
export function ServerRow({ server: s, servers, through, selected, pinging, run }: { server: ServerProfile; servers?: ServerProfile[]; through?: string; selected: boolean; pinging?: boolean; run: PageProps['run'] }) {
  const engine = s.engine === 'xray' ? 'xray' : 'sing-box'
  const canSwitch = !!s.xray && !s.xrayOnly
  const details = useContext(ConfigDetails)
  const shown = !!details && details.id === s.id
  const relayable = !!servers
  const own = s.through !== undefined
  const via = own ? s.through! : (through ?? '')
  return (
    <>
    <div
      role="button"
      tabIndex={0}
      onClick={() => (details?.show(s.id, false), !selected && run(() => api.selectServer(s.id)))}
      onKeyDown={(e) => e.key === 'Enter' && (details?.show(s.id, false), !selected && run(() => api.selectServer(s.id)))}
      className={cn(
        'group flex cursor-pointer items-center gap-3 rounded-lg border px-3 py-2 transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring/50',
        selected ? 'border-brand/50 bg-primary/8' : 'hover:bg-muted/40 border-transparent',
        shown && !selected && 'border-border bg-muted/30'
      )}
    >
      <span className={cn('flex size-5 shrink-0 items-center justify-center rounded-full border-2', selected ? 'border-brand bg-primary text-primary-foreground' : 'border-muted-foreground/40')}>
        {selected && <Check className="size-3" strokeWidth={3.5} />}
      </span>
      <div className="min-w-0 flex-1">
        <div className="truncate text-sm font-medium">{s.name}</div>
        <div className="text-muted-foreground truncate font-mono text-xs">
          {s.server}:{s.port}
        </div>
      </div>
      {s.publicConfig && (
        <>
          {s.publicConfig.downMbps !== undefined && (
            <Tooltip>
              <TooltipTrigger asChild>
                <span dir="ltr" className="text-muted-foreground tabular text-xs whitespace-nowrap">
                  ↓ {s.publicConfig.downMbps}
                  {s.publicConfig.upMbps !== undefined && ` ↑ ${s.publicConfig.upMbps}`}
                </span>
              </TooltipTrigger>
              <TooltipContent>
                <p>{t('Speed in Mbps when this config was found')}</p>
                {s.publicConfig.sites && <p>{t('{ok} of {of} blocked sites opened', s.publicConfig.sites)}</p>}
                {!!s.publicConfig.probes && <p>{t('{lost} of {n} requests got no answer', { lost: s.publicConfig.lost ?? 0, n: s.publicConfig.probes })}</p>}
              </TooltipContent>
            </Tooltip>
          )}
          {s.publicConfig.exit && (
            <span className="text-muted-foreground flex items-center gap-1.5 text-xs">
              <Flag code={s.publicConfig.exit} className="h-3 w-4" />
              {s.publicConfig.exit}
            </span>
          )}
          <Badge variant="warning">{t('Public')}</Badge>
        </>
      )}
      {relayable && via && (
        <Tooltip>
          <TooltipTrigger asChild>
            <span className={cn('flex shrink-0 items-center gap-1 text-xs', own ? 'text-brand' : 'text-muted-foreground')}>
              <Route className="size-3.5" />
              <ThroughIcon value={via} />
            </span>
          </TooltipTrigger>
          <TooltipContent>{t(own ? 'Goes through {name} (its own relay)' : 'Goes through {name}', { name: throughName(via, servers) })}</TooltipContent>
        </Tooltip>
      )}
      <Badge variant="outline" className="uppercase">
        {s.protocol}
      </Badge>
      <Tooltip>
        <TooltipTrigger asChild>
          <Badge variant={engine === 'xray' ? 'warning' : 'secondary'}>{engine === 'xray' ? t('Xray') : 'sing-box'}</Badge>
        </TooltipTrigger>
        <TooltipContent>{s.xrayOnly ? t('Only the Xray core supports this config') : canSwitch ? t('Both cores can run this; switch in the menu') : t('Runs on sing-box')}</TooltipContent>
      </Tooltip>
      <LatencyPill ms={s.latency} pinging={pinging} className="w-16 justify-center" />
      <DropdownMenu>
        <DropdownMenuTrigger asChild onClick={(e) => e.stopPropagation()}>
          <Button variant="ghost" size="icon-sm" className="opacity-60 group-hover:opacity-100">
            <Ellipsis />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" onClick={(e) => e.stopPropagation()}>
          {!selected && (
            <DropdownMenuItem onClick={() => run(() => api.selectServer(s.id))}>
              <Check />
              {t('Use this server')}
            </DropdownMenuItem>
          )}
          <DropdownMenuItem onClick={() => run(() => api.testLatency([s.id]))}>
            <Zap />
            {t('Test latency')}
          </DropdownMenuItem>
          {canSwitch && (
            <DropdownMenuItem onClick={() => run(() => api.setServerEngine(s.id, engine === 'xray' ? 'sing-box' : 'xray'), () => t('Now runs on {core}', { core: engine === 'xray' ? 'sing-box' : 'Xray' }))}>
              <Repeat />
              {t('Run on {core}', { core: engine === 'xray' ? 'sing-box' : 'Xray' })}
            </DropdownMenuItem>
          )}
          {details && (
            <DropdownMenuItem onClick={() => details.show(s.id)}>
              <Info />
              {t('Details and relay')}
            </DropdownMenuItem>
          )}
          <DropdownMenuItem onClick={() => run(() => navigator.clipboard.writeText(s.link), () => t('Link copied'))}>
            <Copy />
            {t('Copy link')}
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem variant="destructive" onClick={() => run(() => api.removeServer(s.id))}>
            <Trash2 />
            {t('Delete')}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
    </>
  )
}

/** What a config goes through, by name: Straight, Auto connection, a free way or another config. */
function throughName(value: string, servers: ServerProfile[] = []): string {
  if (!value) return t('Straight (no free way)')
  if (value === 'auto') return t('Auto connection')
  if (value.startsWith('server:')) return servers.find((x) => x.id === value.slice(7))?.name ?? t('Your server')
  return value === 'warp' ? t('Free WARP') : t(WAY_NAMES[value as FreeKind | 'firefox'] ?? value)
}

function ThroughIcon({ value }: { value: string }) {
  if (!value) return <Unplug className="size-3.5" />
  if (value === 'auto') return <Sparkles className="text-brand size-3.5" />
  return <WayIcon kind={value.startsWith('server:') ? 'server' : (value as FreeKind)} small />
}

/** Radix' Select takes no empty value: these stand for "as the setting says" and "straight". */
const FOLLOW = 'follow'

/** Which config's details show beside the list, on the Servers page; elsewhere there is no panel. */
const ConfigDetails = createContext<{ id?: string; show: (id: string, bring?: boolean) => void } | undefined>(undefined)

/**
 * A config's details beside the list, and under Advanced what it goes through: as "Your configs go through"
 * says, or a relay of its own (straight, Auto connection, a free way, or another of the user's configs).
 */
function ConfigPanel({ server: s, servers, through, selected, run }: { server: ServerProfile; servers: ServerProfile[]; through: string; selected: boolean; run: PageProps['run'] }) {
  const engine = s.engine === 'xray' ? 'xray' : 'sing-box'
  const [signedIn, setSignedIn] = useState(false)
  const firefox = servers.some((x) => x.firefox)
  useEffect(() => {
    if (!firefox) return
    const take = (i: FirefoxInfo) => setSignedIn(i.accounts.some((a) => a.status === 'ready' || a.active))
    void api.firefoxInfo().then(take, () => setSignedIn(false))
    return api.onFirefoxInfo(take)
  }, [firefox])
  const value = s.through === undefined ? FOLLOW : s.through || STRAIGHT
  const via = s.through ?? through
  const kinds = THROUGH_KINDS.filter((k) => k !== 'firefox' || signedIn || s.through === 'firefox')
  // Another config can carry this one, but not one that goes through this one.
  const others = relayConfigs(servers).filter((x) => x.id !== s.id && !x.publicConfig && x.through !== `server:${s.id}` && x.engine !== 'xray' && x.protocol !== 'hysteria2' && x.protocol !== 'tuic')
  const relay: Hop | undefined = !via ? undefined : via === 'auto' ? undefined : via.startsWith('server:') ? { kind: 'server', serverId: via.slice(7) } : { kind: via as FreeKind }
  const stops: PathStop[] = [
    { icon: <Monitor className="size-5" />, name: t('You'), note: t('This computer') },
    ...(via
      ? [
          relay
            ? { icon: <WayIcon kind={relay.kind} />, name: hopName(relay, servers), note: t('Relay'), depth: 2, tunnel: true }
            : { icon: <Shuffle className="text-brand size-4.5" />, name: t('Auto connection'), note: t('Relay'), depth: 2, dashed: true }
        ]
      : []),
    { icon: <WayIcon kind="server" />, name: s.name, note: t('Your server'), depth: 1, tunnel: true },
    { icon: <Globe className="size-5" />, name: t('Sites'), note: t('Exit location') }
  ]
  const facts: [string, ReactNode][] = [
    [t('Protocol'), <span className="uppercase">{s.protocol}</span>],
    [t('Core'), engine === 'xray' ? 'Xray' : 'sing-box'],
    [t('Ping'), <LatencyPill ms={s.latency} />],
    [t('Address'), <bdi dir="ltr" className="truncate font-mono text-xs">{`${s.server}:${s.port}`}</bdi>]
  ]
  return (
    <Card className="gap-4">
      <CardHeader>
        <CardTitle className="truncate leading-snug">{s.name}</CardTitle>
        <CardDescription>{s.publicConfig ? t('A config from the public lists.') : t('One of your own configs.')}</CardDescription>
        <CardAction>
          {selected ? (
            <Badge variant="primary">
              <Check />
              {t('In use')}
            </Badge>
          ) : (
            <Button size="sm" onClick={() => run(() => api.selectServer(s.id))}>
              {t('Use')}
            </Button>
          )}
        </CardAction>
      </CardHeader>
      <CardContent className="flex min-w-0 flex-col gap-4">
        <div className="bg-muted/20 grid grid-cols-2 overflow-hidden rounded-lg border">
          {facts.map(([k, v], i) => (
            <div key={k} className={cn('flex min-w-0 flex-col gap-0.5 px-3.5 py-2.5 text-sm', i % 2 === 1 && 'border-s', i < 2 && 'border-b')}>
              <div className="text-muted-foreground text-xs font-medium">{k}</div>
              <div className="flex min-w-0 font-medium">{v}</div>
            </div>
          ))}
        </div>
        <Collapsible defaultOpen={s.through !== undefined}>
          <CollapsibleTrigger className="group text-muted-foreground hover:text-foreground flex cursor-pointer items-center gap-1.5 text-sm font-medium">
            <ChevronRight className="size-4 transition-transform group-data-[state=open]:rotate-90" />
            {t('Advanced')}
            <span className="text-muted-foreground/80 ms-1 truncate text-xs font-normal">{throughName(via, servers)}</span>
          </CollapsibleTrigger>
          <CollapsibleContent className="mt-3 flex flex-col gap-4">
            <div className="flex flex-col gap-2">
              <div className="min-w-0">
                <div className="text-sm font-medium">{t('Relay')}</div>
                <p className="text-muted-foreground mt-0.5 text-xs leading-relaxed">{t('This config connects inside the relay, so your server is reached even where it is filtered. Sites see your server’s address. Most free ways carry TCP only.')}</p>
              </div>
              <Select value={value} onValueChange={(v) => run(() => api.setServerThrough(s.id, v === FOLLOW ? undefined : v === STRAIGHT ? '' : v))}>
                <SelectTrigger className="w-full overflow-hidden *:data-[slot=select-value]:min-w-0" aria-label={t('Relay')}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent align="start">
                  <SelectGroup>
                    <SelectItem value={FOLLOW}>
                      <span className="flex min-w-0 items-center gap-2">
                        <Route className="size-4" />
                        <span className="truncate">{t('Follow the setting')}</span>
                      </span>
                    </SelectItem>
                  </SelectGroup>
                  <SelectGroup className="mt-1 border-t pt-1">
                    <SelectItem value={STRAIGHT}>
                      <span className="flex items-center gap-2">
                        <Unplug className="size-4" />
                        {t('Straight (no free way)')}
                      </span>
                    </SelectItem>
                    <SelectItem value="auto">
                      <span className="flex items-center gap-2">
                        <Sparkles className="text-brand size-4" />
                        {t('Auto connection')}
                      </span>
                    </SelectItem>
                    {kinds.map((k) => (
                      <SelectItem key={k} value={k}>
                        <span className="flex items-center gap-2">
                          <WayIcon kind={k} small />
                          {throughName(k)}
                        </span>
                      </SelectItem>
                    ))}
                  </SelectGroup>
                  {others.length > 0 && (
                    <SelectGroup className="mt-1 border-t pt-1">
                      {others.map((x) => (
                        <SelectItem key={x.id} value={`server:${x.id}`}>
                          <span className="flex min-w-0 items-center gap-2">
                            <WayIcon kind="server" small />
                            <span className="truncate">{x.name}</span>
                          </span>
                        </SelectItem>
                      ))}
                    </SelectGroup>
                  )}
                </SelectContent>
              </Select>
            </div>
            <Path stops={stops} state="idle" className="bg-muted/15 rounded-lg border px-3 py-4" />
          </CollapsibleContent>
        </Collapsible>
        <div className="flex flex-wrap gap-2 border-t pt-4">
          <Button variant="outline" size="sm" onClick={() => run(() => navigator.clipboard.writeText(s.link), () => t('Link copied'))}>
            <Copy />
            {t('Copy link')}
          </Button>
          <Button variant="outline" size="sm" onClick={() => run(() => api.testLatency([s.id]))}>
            <Zap />
            {t('Test latency')}
          </Button>
          <Button variant="ghost" size="sm" className="text-destructive hover:text-destructive ms-auto" onClick={() => run(() => api.removeServer(s.id))}>
            <Trash2 />
            {t('Delete')}
          </Button>
        </div>
      </CardContent>
    </Card>
  )
}

function PasteDialog({ open, onOpenChange, run }: { open: boolean; onOpenChange: (v: boolean) => void; run: PageProps['run'] }) {
  const [text, setText] = useState('')
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('Paste links')}</DialogTitle>
          <DialogDescription>{t('One share link per line, or a base64 subscription body.')}</DialogDescription>
        </DialogHeader>
        <Textarea rows={7} className="font-mono text-xs" placeholder={'vless://…\nvmess://…\ntrojan://…'} value={text} onChange={(e) => setText(e.target.value)} autoFocus />
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            {t('Cancel')}
          </Button>
          <Button
            disabled={!text.trim()}
            onClick={() =>
              run(
                () => api.importText(text),
                (r) => {
                  setText('')
                  onOpenChange(false)
                  return importMessage(r)
                }
              )
            }
          >
            {t('Import')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function SubscriptionDialog({ open, onOpenChange, run }: { open: boolean; onOpenChange: (v: boolean) => void; run: PageProps['run'] }) {
  const [name, setName] = useState('')
  const [url, setUrl] = useState('')
  const [busy, setBusy] = useState(false)
  const valid = /^https?:\/\//.test(url.trim())
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('Add subscription')}</DialogTitle>
          <DialogDescription>{t('Bridge downloads it now and keeps it up to date automatically.')}</DialogDescription>
        </DialogHeader>
        <div className="grid gap-4">
          <div className="grid gap-2">
            <Label htmlFor="sub-url">{t('Subscription URL')}</Label>
            <Input id="sub-url" placeholder={t('https://…')} value={url} onChange={(e) => setUrl(e.target.value)} autoFocus />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="sub-name">
              {t('Name')}{" "}<span className="text-muted-foreground font-normal">{t('(optional, taken from the panel otherwise)')}</span>
            </Label>
            <Input id="sub-name" placeholder={t('My provider')} value={name} onChange={(e) => setName(e.target.value)} />
          </div>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            {t('Cancel')}
          </Button>
          <Button
            disabled={!valid || busy}
            onClick={async () => {
              setBusy(true)
              await run(
                () => api.addSubscription(name.trim(), url.trim()),
                (r) => {
                  setName('')
                  setUrl('')
                  onOpenChange(false)
                  return importMessage(r)
                }
              )
              setBusy(false)
            }}
          >
            {busy ? t('Adding…') : t('Add')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
