import { useEffect, useState, type ReactNode } from 'react'
import { toast } from 'sonner'
import { Check, ChevronDown, ChevronRight, ClipboardPaste, Copy, Ellipsis, Eye, EyeOff, FileText, KeyRound, Link2, LoaderCircle, Plus, RefreshCw, Repeat, Share2, Sparkles, Trash2, TriangleAlert, X, Zap } from 'lucide-react'
import { PSIPHON_REGIONS, WARP_FIREFOX, WARP_FULL_SPEED_REGIONS, WARP_METHODS, warpFullSpeedRegion, type AppState, type CoreStatus, type FirefoxAccount, type FirefoxInfo, type FirefoxSignIn, type ImportResult, type ServerProfile, type Subscription } from '../../../shared/types'
import { api, type PageProps } from '../App'
import { ago, bytes } from '../format'
import { cn } from '@/lib/utils'
import { t } from '@/i18n'
import { AUTO_FREE_ORDER, FREE_KINDS, OWN_KINDS, THROUGH_KINDS, WAY_NAMES, type FreeKind, type Hop } from '../../../shared/ways'
import { byPing, CloudflareMark, countryName, FASTEST, Flag, LatencyPill, PageHeader, RoundFlag, warpLocation, warpUsesPsiphon, FirefoxMark } from '@/components/common'
import { byPublicScore } from '../../../shared/publicscore'
import { AdvancedCard } from '@/components/Advanced'
import { FoldButton, foldedCard, foldedHeader, foldTitle, useFolded } from '@/components/Fold'
import { COLOR, FreeRow, hopName, PlaceGrid, useTested, warpPlaces, WayIcon, WayRow, type OpenWay, type Place } from '@/components/Ways'
import type { WayTry } from '../../../shared/ways'
import { CloudRow, EmergencyRow, OwnWayRow, PrepareRow, useOwnWays } from '@/components/OwnWays'
import { FullTestCard } from '@/components/WayTest'
import { ProtonRow } from '@/components/Proton'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Input, Textarea } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Alert, AlertDescription, Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/misc'
import { Progress } from '@/components/ui/progress'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { WarpTestButton } from '@/components/WarpTest'
import { Emoji } from '@/components/Emoji'

const DAY = 86400_000

function importMessage(r: ImportResult): string {
  return r.errors.length ? t('{added} added · {skipped} not supported', { added: r.added, skipped: r.errors.length }) : t(r.added === 1 ? '{n} server added' : '{n} servers added', { n: r.added })
}

export function Servers({ state, status, run }: PageProps) {
  const [testing, setTesting] = useState<string>()
  const [pasteOpen, setPasteOpen] = useState(false)
  const [subOpen, setSubOpen] = useState(false)
  const [publicOpen, setPublicOpen] = useState(false)
  const [manualFolded, foldManual] = useFolded('manual')

  const test = async (key: string, ids?: string[]) => {
    setTesting(key)
    await run(() => api.testLatency(ids))
    setTesting(undefined)
  }
  const warp = state.servers.find((s) => s.engine === 'aether' && !s.warp?.peer)
  const warpConfigs = state.servers.filter((s) => s.engine === 'aether' && !!s.warp?.peer)
  const firefox = state.servers.find((s) => s.firefox)
  const manual = byPing(state.servers.filter((s) => !s.subscriptionId && s.engine !== 'aether' && !s.firefox && !s.way))
  const publicSub = state.subscriptions.find((s) => s.public)
  const ownSubs = state.subscriptions.filter((s) => !s.public)
  // With Auto on the highlighted server is only the one Auto uses now; the built-in ways are never Auto's.
  const pickedId = state.settings.autoServer ? undefined : state.selectedServerId
  const connected = status.state !== 'stopped'
  const tested = useTested()
  const [ownWays, setOwnWays] = useOwnWays()
  const byKind = (kind: string) => state.servers.find((s) => s.protocol === kind)
  // The way in use shows its locations at first.
  const [openId, setOpenId] = useState<string | undefined>(() => {
    const s = state.servers.find((x) => x.id === pickedId)
    return s?.engine === 'aether' ? 'warp' : s?.firefox ? 'firefox' : s?.way && s.protocol !== 'chain' ? s.protocol : undefined
  })
  const openWay: OpenWay = { id: openId, toggle: (id) => setOpenId(id === openId ? undefined : id) }
  // The free ways fold to their header, which then says which one is in use.
  const [waysFolded, foldWays] = useFolded('free-ways')
  const autoFree = state.servers.find((s) => s.protocol === 'autofree')
  const inUse = state.servers.find((s) => s.id === pickedId)
  const running = connected && status.serverId === inUse?.id ? status.hops : undefined
  const freeInUse = !inUse
    ? undefined
    : inUse.engine === 'aether' && !inUse.warp?.peer
      ? t('Free WARP')
      : inUse.firefox
        ? t('Firefox VPN')
        : inUse.protocol === 'autofree'
          ? running?.length
            ? `${t('Free, auto')} · ${running.map((h) => hopName(h, state.servers)).join(' → ')}`
            : t('Free, auto')
          : inUse.way && (FREE_KINDS as readonly string[]).includes(inUse.protocol)
            ? WAY_NAMES[inUse.protocol as FreeKind]
            : inUse.publicConfig || state.subscriptions.some((s) => s.public && s.id === inUse.subscriptionId)
              ? t('Public configs')
              : undefined

  return (
    <>
      <PageHeader
        title={t('Servers')}
        description={
          state.settings.autoServer
            ? t('Auto is on: Bridge uses the server with the best ping (highlighted). Picking a server here turns Auto off.')
            : t('Pick how Bridge connects: a free way, one tunnel inside another, or a server of your own.')
        }
        actions={
          <>
                <Button variant="outline" disabled={!!testing || !state.servers.length} onClick={() => test('all')}>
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

      <div className="flex flex-col gap-4">
        <FullTestCard servers={state.servers} connected={connected} run={run} />
        <AdvancedCard state={state} status={status} run={run} />

        <div className="mt-3 flex min-h-8 items-center justify-between gap-3">
          <h2 className={cn(foldTitle, 'text-base font-semibold tracking-[-0.01em]')} onClick={() => foldWays()}>
            {t('Free ways to connect')}
          </h2>
          <div className="flex min-w-0 items-center gap-2">
            {waysFolded && freeInUse && (
              <Badge variant="primary" className="min-w-0">
                <Check />
                <span className="truncate">{t('In use: {name}', { name: freeInUse })}</span>
              </Badge>
            )}
            <FoldButton folded={waysFolded} onToggle={() => foldWays()} />
          </div>
        </div>
        {!waysFolded && (
        <Card className="@container gap-0 overflow-hidden py-0">
          <div className="divide-y">
            <AutoFreeRow selected={!!autoFree && autoFree.id === pickedId} hops={autoFree && autoFree.id === pickedId ? running : undefined} servers={state.servers} open={openWay} run={run} />
            <WarpRow server={warp} configs={warpConfigs} plus={!!state.warpPlus} psiphon={state.settings.warpPsiphon} firefox={!!firefox} selectedId={pickedId} connected={connected} tested={tested('warp')} open={openWay} run={run} />
            {FREE_KINDS.map((kind) => {
              const server = state.servers.find((s) => s.protocol === kind)
              if (kind === 'proton') return <ProtonRow key={kind} server={server} selected={!!server && server.id === pickedId} tested={tested(kind)} open={openWay} run={run} />
              return <FreeRow key={kind} kind={kind} server={server} selected={!!server && server.id === pickedId} tested={tested(kind)} open={openWay} run={run} />
            })}
            <FirefoxRow server={firefox} selectedId={pickedId} connected={connected} tested={tested('firefox')} open={openWay} run={run} />
            <PublicRow
              sub={publicSub}
              servers={publicSub ? byPublicScore(state.servers.filter((s) => s.subscriptionId === publicSub.id)) : []}
              selectedId={state.selectedServerId}
              pinging={state.pinging}
              status={state.publicStatus}
              testing={testing === publicSub?.id}
              onTest={(ids) => publicSub && test(publicSub.id, ids)}
              onAdd={() => setPublicOpen(true)}
              open={openWay}
              run={run}
            />
          </div>
        </Card>
        )}

        {state.settings.cutoffWays && (
          <>
            <div className="mt-3">
              <h2 className="text-base font-semibold tracking-[-0.01em]">{t('For days when the internet is cut off')}</h2>
              <p className="text-muted-foreground mt-1 max-w-[70ch] text-sm">{t('Set these up while the internet is open. Emergency mode then uses them by itself.')}</p>
            </div>
            <Card className="@container gap-0 overflow-hidden py-0">
              <div className="divide-y">
                <EmergencyRow server={byKind('emergency')} selected={!!pickedId && byKind('emergency')?.id === pickedId} status={status} open={openWay} run={run} />
                <PrepareRow state={state} open={openWay} run={run} onOwnWays={setOwnWays} />
                {OWN_KINDS.map((kind) => (
                  <OwnWayRow key={kind} kind={kind} info={ownWays} onInfo={setOwnWays} server={byKind(kind)} selected={!!pickedId && byKind(kind)?.id === pickedId} open={openWay} run={run} />
                ))}
                <CloudRow open={openWay} run={run} />
              </div>
            </Card>
          </>
        )}

        <h2 className="mt-3 text-base font-semibold tracking-[-0.01em]">{t('Your own servers')}</h2>
        <ThroughCard through={state.settings.through ?? ''} firefox={!!firefox} status={status} run={run} />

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
          <SubscriptionCard
            key={sub.id}
            sub={sub}
            servers={byPing(state.servers.filter((s) => s.subscriptionId === sub.id))}
            selectedId={state.selectedServerId}
            pinging={state.pinging}
            testing={testing === sub.id}
            onTest={(ids) => test(sub.id, ids)}
            run={run}
          />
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
            {!manualFolded && (
              <CardContent className="flex flex-col gap-1.5">
                {manual.map((s) => (
                  <ServerRow key={s.id} server={s} selected={s.id === state.selectedServerId} pinging={state.pinging?.includes(s.id)} run={run} />
                ))}
              </CardContent>
            )}
          </Card>
        )}
      </div>

      <PasteDialog open={pasteOpen} onOpenChange={setPasteOpen} run={run} />
      <SubscriptionDialog open={subOpen} onOpenChange={setSubOpen} run={run} />
      <PublicDialog open={publicOpen} onOpenChange={setPublicOpen} run={run} />
    </>
  )
}

const AUTO_FREE_MORE =
  'Bridge tries the free ways one after another, each with its own location and relay, and stays on the first that connects. The one that worked is tried first next time. Firefox VPN is never used by itself, since it spends your monthly data with Mozilla.'

/** "Free, auto": the free ways in turn, in this order, the one that worked last first (see openAutoFree in core.ts). */
function AutoFreeRow({ selected, hops, servers, open, run }: { selected: boolean; /** Connected: the way it found. */ hops?: Hop[]; servers: ServerProfile[]; open: OpenWay; run: PageProps['run'] }) {
  return (
    <WayRow
      id="autofree"
      icon={<Sparkles className="text-brand size-5" />}
      color="var(--brand)"
      title={t('Free, auto')}
      description={hops?.length ? t('Now: {name}', { name: hops.map((h) => hopName(h, servers)).join(' → ') }) : t('Bridge picks the free way that works')}
      where={t('Picked by Bridge')}
      selected={selected}
      onUse={() => run(() => api.useAutoFree())}
      open={open}
    >
      <div className="flex flex-col gap-1.5">
        <div className="text-sm font-medium">{t('Tried in this order')}</div>
        <div className="flex flex-wrap items-center gap-1.5">
          {AUTO_FREE_ORDER.map((kind, i) => (
            <span key={kind} className="bg-muted/40 flex items-center gap-1.5 rounded-lg px-2 py-1 text-xs">
              <span className="text-muted-foreground tabular">{i + 1}</span>
              <WayIcon kind={kind} small />
              {kind === 'warp' ? t('Free WARP') : t(WAY_NAMES[kind as Exclude<typeof kind, 'server'>])}
            </span>
          ))}
        </div>
      </div>
      <p className="text-muted-foreground max-w-[85ch] text-xs leading-relaxed">{t(AUTO_FREE_MORE)} {t('Proton VPN only with your own account signed in.')}</p>
    </WayRow>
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
          <SelectTrigger className="w-60" aria-label={t('Your configs go through')}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent align="end">
            <SelectItem value={STRAIGHT}>{t('Straight (no free way)')}</SelectItem>
            <SelectItem value="auto">
              <span className="flex items-center gap-2">
                <Sparkles className="text-brand size-4" />
                {t('Free, auto')}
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
      {through && status.state === 'running' && status.hops?.some((h) => h.kind === 'server') && (
        <p className="text-muted-foreground border-t border-dashed px-5 py-2.5 text-xs">{t('Changing this reconnects.')}</p>
      )}
    </Card>
  )
}

const PUBLIC_WARNING = 'Nobody knows who runs these servers. They can see your IP address and which sites you open, and any of them could be run by someone watching its users. Use them to get online and for ordinary browsing, not for logins, banking or anything sensitive.'

function publicStep(status: NonNullable<AppState['publicStatus']>): string {
  switch (status.step) {
    case 'download':
      return t('Downloading the public lists…')
    case 'warp':
      return t('The lists are blocked on this network. Downloading them through WARP…')
    case 'test':
      return t('Testing {n} configs on your network…', { n: status.n ?? 0 })
    case 'measure':
      return t('Trying real traffic through {n} of them…', { n: status.n ?? 0 })
    case 'speed':
      return t('Checking how fast and steady the best {n} are…', { n: status.n ?? 0 })
  }
}

function PublicRow(props: {
  sub?: Subscription
  servers: ServerProfile[]
  selectedId?: string
  pinging?: string[]
  status: AppState['publicStatus']
  testing: boolean
  onTest: (ids: string[]) => void
  onAdd: () => void
  open: OpenWay
  run: PageProps['run']
}) {
  const { sub, servers, selectedId, pinging, status, testing, onTest, onAdd, open, run } = props
  const responding = servers.filter((s) => s.latency !== undefined && s.latency >= 0).length
  return (
    <WayRow
      id="public"
      color="var(--muted-foreground)"
      open={open}
      icon={<Emoji name="compass" className="size-6" />}
      title={t('Public configs')}
      badge={<Badge variant="warning">{t('Unknown servers')}</Badge>}
      description={
        status ? (
          <span className="flex items-center gap-1.5" role="status">
            <LoaderCircle className="size-3.5 animate-spin" />
            {publicStep(status)}
          </span>
        ) : sub ? (
          `${t('{n} responding', { n: responding })}${sub.updatedAt ? ` · ${t('Updated {when}', { when: ago(sub.updatedAt) })}` : ''}`
        ) : (
          t('Free servers shared online, tested on your network.')
        )
      }
      selected={servers.some((s) => s.id === selectedId)}
      onUse={sub ? (servers.length ? () => run(() => api.selectServer(servers[0].id)) : undefined) : onAdd}
      useLabel={sub ? undefined : t('Find')}
    >
      <Alert>
        <TriangleAlert />
        <AlertDescription>{t(PUBLIC_WARNING)}</AlertDescription>
      </Alert>
      {sub?.lastError && !status && (
        <Alert variant="destructive">
          <TriangleAlert />
          <AlertDescription>{t('Last update failed: {error}', { error: t(sub.lastError) })}</AlertDescription>
        </Alert>
      )}
      {sub && (
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" disabled={!!status} onClick={() => run(() => api.updateSubscription(sub.id), importMessage)}>
            <RefreshCw className={cn(status && 'animate-spin')} />
            {t('Look for new configs')}
          </Button>
          <Button variant="outline" size="sm" disabled={testing || !servers.length} onClick={() => onTest(servers.map((s) => s.id))}>
            <Zap className={cn(testing && 'text-brand animate-pulse')} />
            {t('Test latency')}
          </Button>
          <Button variant="ghost" size="sm" disabled={!!status} onClick={() => run(() => api.removeSubscription(sub.id), () => t('Public configs removed'))}>
            <X />
            {t('Remove public configs')}
          </Button>
        </div>
      )}
      {servers.length > 0 && (
        <div className="flex flex-col gap-1.5">
          {servers.map((s) => (
            <ServerRow key={s.id} server={s} selected={s.id === selectedId} pinging={pinging?.includes(s.id)} run={run} />
          ))}
        </div>
      )}
    </WayRow>
  )
}

function PublicDialog({ open, onOpenChange, run }: { open: boolean; onOpenChange: (v: boolean) => void; run: PageProps['run'] }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('Use free public configs?')}</DialogTitle>
          <DialogDescription>{t('Bridge downloads public lists from GitHub, tests about 400 configs on your network and keeps the {n} best: fast, steady, and able to open blocked sites. This takes up to 5 minutes and uses up to 125 MB.', { n: 12 })}</DialogDescription>
        </DialogHeader>
        <Alert>
          <TriangleAlert />
          <AlertDescription>{t(PUBLIC_WARNING)}</AlertDescription>
        </Alert>
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            {t('Cancel')}
          </Button>
          <Button
            onClick={() => {
              onOpenChange(false)
              void run(() => api.addPublicConfigs(), importMessage)
            }}
          >
            {t('I understand, find configs')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function SubscriptionCard(props: {
  sub: Subscription
  servers: ServerProfile[]
  selectedId?: string
  pinging?: string[]
  testing: boolean
  onTest: (ids: string[]) => void
  run: PageProps['run']
}) {
  const { sub, servers, selectedId, pinging, testing, onTest, run } = props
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
        {!folded && <CardDescription className="truncate font-mono text-xs">{sub.url}</CardDescription>}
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

        <div className="flex flex-col gap-1.5">
          {servers.map((s) => (
            <ServerRow key={s.id} server={s} selected={s.id === selectedId} pinging={pinging?.includes(s.id)} run={run} />
          ))}
        </div>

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

/** Makes a share link (a new WARP account takes a moment, sometimes minutes) and copies it. */
function useWarpShare(id: string, run: PageProps['run']) {
  const [sharing, setSharing] = useState(false)
  const share = async () => {
    setSharing(true)
    await run(
      () => api.shareWarp(id),
      () => t('Share link copied. It has its own WARP account, so send it only to people you trust.')
    )
    setSharing(false)
  }
  return { sharing, share }
}

/** The box for the key opens only when asked for: most people have no key. The key goes to Cloudflare and isn't kept, so the box is empty again afterwards. */
function WarpPlusKey({ active, run }: { active: boolean; run: PageProps['run'] }) {
  const [open, setOpen] = useState(false)
  const [key, setKey] = useState('')
  const [busy, setBusy] = useState(false)
  const act = async (work: () => Promise<void>, done: string) => {
    setBusy(true)
    await run(work, () => {
      setKey('')
      setOpen(false)
      return done
    })
    setBusy(false)
  }
  return (
    <>
      <Button variant="outline" size="sm" onClick={() => setOpen(true)}>
        <KeyRound className={cn(active && 'text-brand')} />
        {t('WARP+ key')}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              {t('WARP+ key')}
              {active && <Badge variant="success">{t('Active')}</Badge>}
            </DialogTitle>
            <DialogDescription>
              {active
                ? t('Free WARP is using your WARP+ key on this account. Saved configs from before need Find again only if they stop connecting. Removing the key frees its place among your five devices.')
                : t('Have a WARP+ subscription? In the 1.1.1.1 app, open Menu, Account, Key and copy your key here. It goes only to Cloudflare and Bridge does not keep it. One key works on up to five devices, and keys from generators or referrals usually fail. WARP+ can be faster, but it does not make WARP harder to block.')}
            </DialogDescription>
          </DialogHeader>
          {!active && (
            <Input
              dir="ltr"
              type="password"
              autoComplete="off"
              spellCheck={false}
              aria-label={t('WARP+ key')}
              placeholder="XXXXXXXX-XXXXXXXX-XXXXXXXX"
              className="font-mono text-xs"
              value={key}
              onChange={(e) => setKey(e.target.value)}
              autoFocus
            />
          )}
          <DialogFooter>
            <Button variant="ghost" onClick={() => setOpen(false)}>
              {t('Cancel')}
            </Button>
            {active ? (
              <Button variant="outline" disabled={busy} onClick={() => act(() => api.clearWarpKey(), t('WARP+ key removed'))}>
                {busy ? <LoaderCircle className="animate-spin" /> : <Trash2 />}
                {t('Remove key')}
              </Button>
            ) : (
              <Button disabled={busy || !key.trim()} onClick={() => act(() => api.setWarpKey(key), t('WARP+ is active'))}>
                {busy && <LoaderCircle className="animate-spin" />}
                {busy ? t('Activating…') : t('Activate')}
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}

function WarpRow({
  server: s,
  configs,
  plus,
  psiphon,
  firefox,
  selectedId,
  connected,
  tested,
  open,
  run
}: {
  /** Missing until Free WARP is used for the first time. */
  server?: ServerProfile
  configs: ServerProfile[]
  plus: boolean
  psiphon: string
  /** Firefox VPN has been added, so WARP can go through it. */
  firefox: boolean
  selectedId?: string
  connected: boolean
  tested?: WayTry
  open: OpenWay
  run: PageProps['run']
}) {
  const [finding, setFinding] = useState(false)
  const { sharing, share } = useWarpShare(s?.id ?? '', run)
  const selected = !!s && s.id === selectedId
  const find = async () => {
    setFinding(true)
    await run(
      () => api.findWarpConfigs(),
      (n) => (n ? t(n === 1 ? '{n} config found' : '{n} configs found', { n }) : t('No way through found on this network right now'))
    )
    setFinding(false)
  }
  // Settings.warpPsiphon: Fastest and Iran are WARP alone, the other countries start it through Psiphon.
  // Picking one also puts Free WARP in use, unless one of its saved configs already is.
  const inUse = selected || configs.some((c) => c.id === selectedId)
  const use = () => (s ? api.selectServer(s.id) : api.addWarpServer())
  const locate = (v: string) =>
    run(async () => {
      await api.updateSettings({ warpPsiphon: v })
      if (!inUse) await use()
    })
  // The ones that pick for you on top, the countries under them.
  const groups = warpPlaces(firefox, psiphon)
  const hint = psiphon === WARP_FIREFOX
    ? `${t("WARP's connection starts inside Firefox VPN, where filtering can't see it, and then runs on your own internet at full speed. Where UDP is blocked, all of it goes through Firefox VPN: slower, and it uses your Mozilla account's monthly data. Needs a signed-in Mozilla account.")} ${t("If it doesn't get through on your network at the time, Bridge connects with Fastest instead.")}`
    : warpFullSpeedRegion(psiphon)
    ? `${t('Only the start of the connection goes through Psiphon in this country; then the tunnel moves to your own internet, so it runs at full speed while the exit stays there. Needs UDP (HTTP/3), and connecting can take up to three minutes.')} ${t("If it doesn't get through on your network at the time, Bridge connects with Fastest instead.")}`
    : t('Tries every fast way at once and keeps the fastest that works. The exit is usually registered in Iran: filtering is bypassed, but sites that block Iranian users may refuse.') + ` ${t('For another country, use Psiphon, Opera or VeePN.')}` + (firefox ? ` ${t('If nothing gets through on your network, try Firefox VPN here.')}` : '')
  return (
    <WayRow
      id="warp"
      icon={<WayIcon kind="warp" />}
      color={COLOR.warp}
      title={t('Free WARP')}
      badge={plus ? <Badge variant="success">WARP+</Badge> : undefined}
      description={t('Cloudflare’s network. No account, gets through on most connections.')}
      place={psiphon ? { code: warpLocation(psiphon), name: psiphon === WARP_FIREFOX ? t('Firefox VPN') : countryName(warpFullSpeedRegion(psiphon) ?? psiphon) } : undefined}
      flags={['IR', ...WARP_FULL_SPEED_REGIONS]}
      tested={tested}
      selected={inUse}
      onUse={() => run(use)}
      open={open}
    >
      <div className="flex flex-col gap-1.5">
        <div className="text-sm font-medium">{t('Location')}</div>
        <PlaceGrid groups={groups} value={inUse ? psiphon : undefined} onPick={locate} />
      </div>
      <p className="text-muted-foreground max-w-[85ch] text-xs leading-relaxed">{hint}</p>
      <div className="flex flex-wrap gap-2">
        <Tooltip>
          <TooltipTrigger asChild>
            {/* A span, so the tooltip still shows while the button is disabled. */}
            <span>
              <Button variant="outline" size="sm" disabled={finding || connected} onClick={find}>
                <RefreshCw className={cn(finding && 'animate-spin')} />
                {finding ? t('Finding… (up to 4 min)') : configs.length ? t('Find again') : t('Find configs')}
              </Button>
            </span>
          </TooltipTrigger>
          <TooltipContent className="max-w-72">
            {connected
              ? t('Disconnect to find configs: Bridge tests every way on your own network.')
              : t('Tests every way through your network, looks for several gateways, measures the speed of each (about 10 MB per config) and saves them fastest first. Connecting to a saved config skips the search, so it takes seconds. Got a link from someone? Copy it, then choose Add servers, Links from clipboard.')}
          </TooltipContent>
        </Tooltip>
        <WarpTestButton connected={connected} run={run} />
        <WarpPlusKey active={plus} run={run} />
        {s && (
          <Button variant="outline" size="sm" disabled={sharing} onClick={share}>
            {sharing ? <LoaderCircle className="animate-spin" /> : <Share2 />}
            {sharing ? t('Making a link…') : t('Share with someone')}
          </Button>
        )}
      </div>

      {/* Made by Find configs; the section shows only once there are some. */}
      {configs.length > 0 && (
        <div className="flex flex-col gap-1">
          <div className="text-sm font-medium">{t('Saved configs')}</div>
          {configs.map((c) => (
            <WarpConfigRow key={c.id} server={c} selected={c.id === selectedId} psiphon={psiphon} run={run} />
          ))}
        </div>
      )}
    </WayRow>
  )
}

/** `psiphon` is Settings.warpPsiphon: with a location outside Iran, every saved config connects through Psiphon. */
function WarpConfigRow({ server: s, selected, psiphon, run }: { server: ServerProfile; selected: boolean; psiphon: string; run: PageProps['run'] }) {
  const location = warpLocation(psiphon)
  const w = s.warp!
  const label = WARP_METHODS.find((m) => m.id === w.method)?.label ?? t('Auto')
  const { sharing, share } = useWarpShare(s.id, run)
  const pick = () => !selected && run(() => api.selectServer(s.id))
  return (
    <div
      role="button"
      tabIndex={0}
      onClick={pick}
      onKeyDown={(e) => e.key === 'Enter' && pick()}
      className={cn(
        'group flex cursor-pointer items-center gap-3 rounded-lg border px-3 py-2 transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring/50',
        selected ? 'border-brand/50 bg-primary/8' : 'hover:bg-muted/40 border-transparent'
      )}
    >
      <span className={cn('flex size-5 shrink-0 items-center justify-center rounded-full border-2', selected ? 'border-brand bg-primary text-primary-foreground' : 'border-muted-foreground/40')}>
        {selected && <Check className="size-3" strokeWidth={3.5} />}
      </span>
      <CloudflareMark />
      <div className="flex min-w-0 flex-1 flex-col">
        <span className="flex items-center gap-2 truncate text-sm font-medium">
          {t(label)}
          {w.shared && <Badge variant="secondary">{t('Received')}</Badge>}
        </span>
        <span className="text-muted-foreground truncate font-mono text-xs">{w.peer}</span>
      </div>
      {w.downMbps !== undefined && (
        <Tooltip>
          <TooltipTrigger asChild>
            <span dir="ltr" className="text-muted-foreground tabular text-xs whitespace-nowrap">
              ↓ {w.downMbps} ↑ {w.upMbps ?? '?'}
            </span>
          </TooltipTrigger>
          <TooltipContent>{t('Speed in Mbps when this config was found')}</TooltipContent>
        </Tooltip>
      )}
      {warpUsesPsiphon(psiphon) ? (
        <Tooltip>
          <TooltipTrigger asChild>
            <span className="text-muted-foreground flex items-center gap-1.5 text-xs">
              <RoundFlag code={location} className="size-3" />
              {location ?? t('Any')}
            </span>
          </TooltipTrigger>
          <TooltipContent>{location ? t('Connects through Psiphon, with an exit in {country}', { country: countryName(location) }) : t('Connects through Psiphon, with an exit in any country')}</TooltipContent>
        </Tooltip>
      ) : (
        w.exit && (
          <Tooltip>
            <TooltipTrigger asChild>
              <span className="text-muted-foreground flex items-center gap-1.5 text-xs">
                <Flag code={w.exit} className="h-3 w-4" />
                {w.exit}
              </span>
            </TooltipTrigger>
            <TooltipContent>{w.exit === 'IR' ? t('Cloudflare registers this exit in Iran: filtering is bypassed, but some sites block Iranian users') : t('Exit country Cloudflare gave this config')}</TooltipContent>
          </Tooltip>
        )
      )}
      {w.readyMs !== undefined && <span className="text-muted-foreground tabular w-12 text-end text-xs">{(w.readyMs / 1000).toFixed(1)} s</span>}
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            variant="ghost"
            size="icon-sm"
            disabled={sharing}
            aria-label={t('Share with someone')}
            className={cn(!sharing && 'opacity-0 group-hover:opacity-100 focus-visible:opacity-100')}
            onClick={(e) => {
              e.stopPropagation()
              void share()
            }}
          >
            {sharing ? <LoaderCircle className="animate-spin" /> : <Share2 />}
          </Button>
        </TooltipTrigger>
        <TooltipContent>{sharing ? t('Making a link…') : t('Share with someone')}</TooltipContent>
      </Tooltip>
      <Button
        variant="ghost"
        size="icon-sm"
        className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
        onClick={(e) => {
          e.stopPropagation()
          run(() => api.removeServer(s.id))
        }}
      >
        <Trash2 />
      </Button>
    </div>
  )
}

function ServerRow({ server: s, selected, pinging, run }: { server: ServerProfile; selected: boolean; pinging?: boolean; run: PageProps['run'] }) {
  const engine = s.engine === 'xray' ? 'xray' : 'sing-box'
  const canSwitch = !!s.xray && !s.xrayOnly
  return (
    <div
      role="button"
      tabIndex={0}
      onClick={() => !selected && run(() => api.selectServer(s.id))}
      onKeyDown={(e) => e.key === 'Enter' && !selected && run(() => api.selectServer(s.id))}
      className={cn(
        'group flex cursor-pointer items-center gap-3 rounded-lg border px-3 py-2 transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring/50',
        selected ? 'border-brand/50 bg-primary/8' : 'hover:bg-muted/40 border-transparent'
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

/** Mozilla's list often gives the country again as the city ("Argentina, Argentina", "South Korea, Korea"). */
function cityOf(l: { code: string; name: string; city?: string }): string | undefined {
  const city = l.city?.trim()
  if (!city) return undefined
  return [l.name, countryName(l.code)].some((n) => n.toLowerCase().includes(city.toLowerCase())) ? undefined : city
}

/**
 * Firefox VPN: Mozilla's free proxies, through Arman VPN's core that ships with Bridge. Each Mozilla
 * account the user signs in with has its own monthly data; the core moves on to the next when one runs out.
 */
function FirefoxRow({ server: s, selectedId, connected, tested, open, run }: { server?: ServerProfile; selectedId?: string; connected: boolean; tested?: WayTry; open: OpenWay; run: PageProps['run'] }) {
  const [info, setInfo] = useState<FirefoxInfo>()
  const [error, setError] = useState<string>()
  const [signingIn, setSigningIn] = useState(false)
  const selected = !!s && s.id === selectedId
  const location = s?.firefox?.location ?? ''
  const added = !!s
  const load = () =>
    api.firefoxInfo().then(
      (i) => (setInfo(i), setError(undefined)),
      (e: unknown) => setError(e instanceof Error ? e.message : String(e))
    )
  useEffect(() => {
    // Its core starts only for people who use it.
    if (!added) return
    void load()
    // Bridge measures the locations by itself after connecting through Firefox VPN.
    return api.onFirefoxInfo((i) => (setInfo(i), setError(undefined)))
  }, [added])
  const accounts = info?.accounts ?? []
  const ready = accounts.some((a) => a.status === 'ready' || a.active)
  const locate = (code: string) =>
    run(async () => {
      await api.setFirefoxLocation(code)
      if (!selected) await api.addFirefoxServer()
    })
  const places: Place[][] = [
    [{ value: '', name: t('Recommended'), code: FASTEST, note: t('Picked by Mozilla') }],
    byPing(info?.locations ?? []).map((l) => ({ value: l.code, code: l.code, name: countryName(l.code), note: cityOf(l), end: l.pingMs !== undefined && <LatencyPill ms={l.pingMs} className="shrink-0" /> }))
  ]
  // Connected or not: without a connection the core measures with the signed-in account. Opening
  // the card also measures by itself when the last measurement is old (info.pinging meanwhile).
  const [pressed, setPressed] = useState(false)
  const pinging = pressed || !!info?.pinging
  const ping = async () => {
    setPressed(true)
    await run(async () => setInfo(await api.firefoxPingLocations()))
    setPressed(false)
  }

  return (
    <>
    <WayRow
      id="firefox"
      icon={<WayIcon kind="firefox" />}
      color={COLOR.firefox}
      title={t('Firefox VPN')}
      description={t('Mozilla’s free proxies. Needs a free Mozilla account, with its own monthly data.')}
      place={location ? { code: location, name: countryName(location) } : undefined}
      where={accounts.length ? t('Picked by Mozilla') : t('Needs a Mozilla account')}
      tested={tested}
      open={open}
      selected={selected && ready}
      onUse={() =>
        run(async () => {
          if (ready) return api.selectServer(s!.id)
          if (!s) await api.addFirefoxServer()
          if (open.id !== 'firefox') open.toggle('firefox')
          setSigningIn(true)
        })
      }
      useLabel={ready ? undefined : t('Sign in')}
    >
          {!s && <p className="text-muted-foreground text-xs leading-relaxed">{t('Sign in with a Mozilla account to connect. No account yet? Make one free at accounts.firefox.com.')}</p>}
          {error && (
            <Alert variant="destructive">
              <TriangleAlert />
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          )}
          {s && !info && !error && (
            <div className="text-muted-foreground flex items-center gap-2 text-sm">
              <LoaderCircle className="size-4 animate-spin" />
              {t('Starting Firefox VPN…')}
            </div>
          )}

          {info && (
            <div className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between gap-2">
                <div className="text-sm font-medium">{t('Mozilla accounts')}</div>
                <Button variant="outline" size="sm" onClick={() => setSigningIn(true)}>
                  <Plus />
                  {t('Add account')}
                </Button>
              </div>
              {accounts.length === 0 ? (
                <button
                  type="button"
                  onClick={() => setSigningIn(true)}
                  className="hover:border-brand/40 hover:bg-primary/5 text-muted-foreground flex items-center gap-3 rounded-lg border border-dashed p-3 text-start text-sm transition-colors"
                >
                  <KeyRound className="size-4 shrink-0" />
                  {t('Sign in with a Mozilla account to connect. No account yet? Make one free at accounts.firefox.com.')}
                </button>
              ) : (
                accounts.map((a) => <FirefoxAccountRow key={a.id} account={a} onRemove={() => run(async () => (await api.firefoxRemoveAccount(a.id), await load()))} />)
              )}
            </div>
          )}

          {s && info && (
            <div className="flex flex-col gap-1.5">
              <div className="text-sm font-medium">{t('Location')}</div>
              <PlaceGrid groups={places} value={selected ? location : undefined} onPick={locate} />
            </div>
          )}

          {s && info && (
            <div className="flex flex-col gap-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-sm font-medium">{t('Psiphon inside it')}</div>
                <Select value={s.firefox?.psiphon ?? 'off'} onValueChange={(v) => run(async () => (await api.setFirefoxPsiphon(v === 'off' ? '' : v), !selected && v !== 'off' && ready && (await api.selectServer(s.id))))}>
                  <SelectTrigger className="w-52" aria-label={t('Psiphon inside it')}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="off">{t('Off')}</SelectItem>
                    <SelectItem value="auto">
                      <span className="flex items-center gap-2">
                        <RoundFlag className="size-4" />
                        {t('Any country')}
                      </span>
                    </SelectItem>
                    {PSIPHON_REGIONS.map((code) => (
                      <SelectItem key={code} value={code}>
                        <span className="flex items-center gap-2">
                          <RoundFlag code={code} className="size-4" />
                          {countryName(code)}
                        </span>
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <p className="text-muted-foreground text-xs">{t("Psiphon connects through Firefox VPN, without WARP, and your traffic leaves from its country. Slower, uses the account's monthly data, and calls and games that use UDP may not work. If Psiphon doesn't connect, Firefox VPN is used alone. The traffic passes through the Psiphon network.")}</p>
            </div>
          )}

          {s && info && (
            <div className="flex flex-wrap items-center gap-2">
              <Tooltip>
                <TooltipTrigger asChild>
                  {/* A span, so the tooltip still shows while the button is disabled. */}
                  <span>
                    <Button variant="outline" size="sm" disabled={!ready || pinging} onClick={ping}>
                      <Zap className={cn(pinging && 'text-brand animate-pulse')} />
                      {pinging ? t('Testing…') : t('Test the locations')}
                    </Button>
                  </span>
                </TooltipTrigger>
                <TooltipContent className="max-w-64">{ready ? t('Measures each location, also without connecting. Takes up to two minutes.') : t('Sign in with a Mozilla account to measure each location.')}</TooltipContent>
              </Tooltip>
              <Button variant="ghost" size="sm" onClick={() => run(() => api.removeServer(s.id), () => t('Firefox VPN removed'))}>
                <X />
                {t('Remove Firefox VPN')}
              </Button>
            </div>
          )}
          <p className="text-muted-foreground max-w-[75ch] text-xs leading-relaxed">
            {connected && selected ? `${t('Changing the location reconnects.')} ` : ''}
            {t('Mozilla refuses connections from Iran, so the core goes through a shared relay first. Not made or endorsed by Mozilla, and Mozilla may stop it working at any time.')}
          </p>
    </WayRow>
    <FirefoxSignInDialog
      open={signingIn}
      onOpenChange={setSigningIn}
      onDone={() => {
        void load()
        if (!selected) void run(() => api.addFirefoxServer())
      }}
    />
    </>
  )
}

/** Laid out like a server row: the account the core uses now is the highlighted one. */
function FirefoxAccountRow({ account: a, onRemove }: { account: FirefoxAccount; onRemove: () => void }) {
  const left = a.unlimited ? undefined : a.remainingBytes
  const share = left !== undefined && a.limitBytes ? Math.max(0, Math.min(100, (left / a.limitBytes) * 100)) : undefined
  const days = a.resetAt ? Math.max(0, Math.ceil((Date.parse(a.resetAt) - Date.now()) / DAY)) : undefined
  const problem = a.status === 'reauth_required' ? t('Sign in again') : a.status === 'unavailable' ? t('Not available') : undefined
  const usage = [a.unlimited ? t('Unlimited') : left !== undefined && (a.limitBytes ? `${bytes(left)} / ${bytes(a.limitBytes)}` : bytes(left)), days !== undefined && t('resets in {n} days', { n: days })]
    .filter(Boolean)
    .join(' · ')
  return (
    <div className={cn('flex items-center gap-3 rounded-lg border px-3 py-2 transition-colors', a.active ? 'border-brand/50 bg-primary/8' : 'border-transparent')}>
      <span className={cn('flex size-5 shrink-0 items-center justify-center rounded-full border-2', a.active ? 'border-brand bg-primary text-primary-foreground' : 'border-muted-foreground/40')}>
        {a.active && <Check className="size-3" strokeWidth={3.5} />}
      </span>
      <div className="min-w-0 flex-1">
        <div dir="ltr" className="truncate text-start text-sm font-medium">
          {a.email || t('Mozilla account')}
        </div>
        {usage && <div className="text-muted-foreground truncate text-xs">{usage}</div>}
      </div>
      {problem && <Badge variant="warning">{problem}</Badge>}
      {share !== undefined && (
        <Tooltip>
          <TooltipTrigger asChild>
            <Badge variant={share < 15 ? 'destructive' : share < 50 ? 'warning' : 'success'} className="tabular-nums">
              {Math.round(share)}%
            </Badge>
          </TooltipTrigger>
          <TooltipContent>{t('{n}% left this month', { n: Math.round(share) })}</TooltipContent>
        </Tooltip>
      )}
      <Tooltip>
        <TooltipTrigger asChild>
          <Button variant="ghost" size="icon-sm" aria-label={t('Sign out')} onClick={onRemove}>
            <X />
          </Button>
        </TooltipTrigger>
        <TooltipContent>{t('Sign out')}</TooltipContent>
      </Tooltip>
    </div>
  )
}

/** Where people make a Mozilla account. It may need a connection to open from Iran. */
const MOZILLA_SIGNUP = 'https://accounts.firefox.com/'
/** Mozilla's sign-in problems (the core's error_code), in Bridge's words. */
const SIGN_IN_PROBLEMS: Record<string, string> = {
  no_account: 'There is no Mozilla account with this email. Make one first, then sign in here.',
  wrong_password: 'Wrong password.',
  no_password: 'This account was made with Google or Apple and has no password. Set one at accounts.firefox.com, then sign in here.',
  too_many_attempts: 'Too many tries. Wait a while, then try again.',
  wrong_code: 'Wrong or expired code. Use the code from the latest email from Mozilla.',
  wrong_totp: 'Wrong code. Use the current code from your authenticator app.',
  timed_out: 'The sign-in took too long. Try again.',
  network: 'Bridge could not reach Mozilla. Check your connection and try again.',
  blocked: 'Mozilla’s bot check refused the sign-in from this network. Try again later or from another network.'
}
/** An error from the core or from the way to it, in the user's words where Bridge has them: "couldn't reach Mozilla" for a network error. */
function signInError(e: unknown): string {
  const text = (e instanceof Error ? e.message : String(e)).replace(/^Error invoking remote method '[^']+': (Error: )?/, '')
  if (/fetch failed|ECONN(REFUSED|RESET|ABORTED)|ETIMEDOUT|ENOTFOUND|EAI_AGAIN|socket hang up|network|timed? ?out|aborted/i.test(text)) return t(SIGN_IN_PROBLEMS.network)
  return text
}
/** How many times an expired CAPTCHA starts the sign-in again by itself. */
const CAPTCHA_RETRIES = 3

/** Signs a Mozilla account in through the core, one step at a time: email codes, 2FA, a CAPTCHA, or a link to open. */
function FirefoxSignInDialog({ open, onOpenChange, onDone }: { open: boolean; onOpenChange: (o: boolean) => void; onDone: () => void }) {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [answer, setAnswer] = useState('')
  const [flow, setFlow] = useState<FirefoxSignIn>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  const [notice, setNotice] = useState<string>()
  const [retries, setRetries] = useState(0)
  const reset = () => {
    setFlow(undefined)
    setPassword('')
    setAnswer('')
    setError(undefined)
    setNotice(undefined)
    setRetries(0)
    setMisses(0)
    setShowPassword(false)
    setBusy(false)
  }
  const close = () => {
    if (flow && !['done', 'failed', 'cancelled'].includes(flow.step)) void api.firefoxSignInCancel(flow.id)
    reset()
    onOpenChange(false)
  }
  const problem = (f: FirefoxSignIn) => (f.errorCode && SIGN_IN_PROBLEMS[f.errorCode] ? t(SIGN_IN_PROBLEMS[f.errorCode]) : f.error)
  const advance = (f: FirefoxSignIn) => {
    if (f.step === 'done') {
      toast.success(t('Signed in to Firefox VPN'))
      reset()
      onOpenChange(false)
      onDone()
      return
    }
    if (f.step === 'failed' || f.step === 'cancelled') {
      setFlow(undefined)
      setNotice(undefined)
      setError(problem(f) || f.message || t('Sign-in failed'))
      return
    }
    setFlow((old) => {
      // A new question, or a new picture: what was typed belongs to the old one.
      if (old?.step !== f.step || old?.captcha !== f.captcha) setAnswer('')
      return f
    })
    setError(problem(f))
  }
  const failed = (e: unknown) => setError(signInError(e))
  // Ask the core every 0.7 s, also while a question shows: a CAPTCHA has to be answered within
  // a minute of the sign-in reaching it, so it should show at once, and the step can move on.
  // Errors in a row wait longer each time (up to 10 s); a sign-in the core no longer knows ends here.
  const [misses, setMisses] = useState(0)
  useEffect(() => {
    if (!open || !flow || ['done', 'failed', 'cancelled'].includes(flow.step)) return
    const id = flow.id
    let gone = false
    const wait = misses === 0 ? 700 : Math.min(700 * 2 ** Math.min(misses, 4), 10_000)
    const timer = setTimeout(
      () =>
        api.firefoxSignInStep(id).then(
          (f) => {
            if (gone) return
            setMisses(0)
            advance(f)
          },
          (e: unknown) => {
            if (gone) return
            if (/not found|unknown sign|404/i.test(String(e instanceof Error ? e.message : e))) {
              setFlow(undefined)
              setNotice(undefined)
              setError(t('The sign-in stopped waiting for that answer. Press Sign in to start again.'))
              return
            }
            failed(e)
            setMisses((n) => n + 1)
          }
        ),
      wait
    )
    return () => {
      gone = true
      clearTimeout(timer)
    }
  }, [flow, misses, open])
  // While a sign-in is going, a click beside the dialog or Escape doesn't close it by mistake; Cancel and ✕ still do.
  const inProgress = busy || (!!flow && !['done', 'failed', 'cancelled'].includes(flow.step))
  const [showPassword, setShowPassword] = useState(false)
  const start = async () => {
    setBusy(true)
    setError(undefined)
    try {
      advance(await api.firefoxSignIn(email.trim(), password))
    } catch (e) {
      failed(e)
    }
    setBusy(false)
  }
  const reply = async () => {
    if (!flow) return
    setBusy(true)
    setError(undefined)
    try {
      advance(await api.firefoxSignInAnswer(flow.id, answer.trim()))
    } catch (e) {
      // The core stopped waiting: the CAPTCHA's minute ran out. Start again for a new picture.
      if (/not waiting for input/i.test(String(e)) && flow.step === 'need_captcha' && retries < CAPTCHA_RETRIES) {
        void api.firefoxSignInCancel(flow.id)
        setRetries((n) => n + 1)
        setNotice(t('That picture expired before Mozilla got the answer. Here is a new one: type it quickly.'))
        setAnswer('')
        try {
          advance(await api.firefoxSignIn(email.trim(), password))
        } catch (e2) {
          failed(e2)
        }
      } else if (/not waiting for input/i.test(String(e))) {
        void api.firefoxSignInCancel(flow.id)
        setFlow(undefined)
        setNotice(undefined)
        setError(t('The sign-in stopped waiting for that answer. Press Sign in to start again.'))
      } else failed(e)
    }
    setBusy(false)
  }
  const ask: Partial<Record<FirefoxSignIn['step'], string>> = {
    need_email_code: t('Mozilla emailed you a code. Type it here.'),
    need_unblock_code: t('Mozilla emailed you an unblock code. Type it here.'),
    need_totp: t('Type the code from your authenticator app.'),
    need_captcha: t('Type the characters in the picture, capitals as shown. Be quick: Mozilla allows about a minute.')
  }
  const question = flow && ask[flow.step]
  const noAccount = !flow && error === t(SIGN_IN_PROBLEMS.no_account)

  return (
    <Dialog open={open} onOpenChange={(o) => (o ? onOpenChange(true) : close())}>
      <DialogContent className="sm:max-w-md" onInteractOutside={(e) => inProgress && e.preventDefault()} onEscapeKeyDown={(e) => inProgress && e.preventDefault()}>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <FirefoxMark className="size-6" />
            {t('Sign in to Firefox VPN')}
          </DialogTitle>
          <DialogDescription>{t('With your Mozilla account. Your password goes only to Mozilla, from the Firefox VPN core on this computer.')}</DialogDescription>
        </DialogHeader>
        <form
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault()
            if (busy) return
            if (!flow) void start()
            else if (question) void reply()
          }}
        >
          {!flow && (
            <>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="ff-email">{t('Email')}</Label>
                <Input id="ff-email" dir="ltr" type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} />
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="ff-password">{t('Password')}</Label>
                <div className="relative">
                  <Input id="ff-password" dir="ltr" type={showPassword ? 'text' : 'password'} autoComplete="current-password" spellCheck={false} autoCorrect="off" autoCapitalize="off" value={password} onChange={(e) => setPassword(e.target.value)} className="pe-10" />
                  <Button type="button" variant="ghost" size="icon-sm" className="absolute end-1 top-1/2 -translate-y-1/2" aria-label={showPassword ? t('Hide password') : t('Show password')} aria-pressed={showPassword} onClick={() => setShowPassword((v) => !v)}>
                    {showPassword ? <EyeOff /> : <Eye />}
                  </Button>
                </div>
              </div>
            </>
          )}
          {flow?.step === 'working' && (
            <div className="text-muted-foreground flex items-center gap-2 text-sm">
              <LoaderCircle className="size-4 animate-spin" />
              {t('Signing in…')}
            </div>
          )}
          {flow?.step === 'need_email_link' && (
            <div className="text-muted-foreground flex items-center gap-2 text-sm">
              <LoaderCircle className="size-4 shrink-0 animate-spin" />
              {t('Mozilla emailed you a link. Open it, then wait here.')}
            </div>
          )}
          {notice && flow && <p className="text-warning text-xs">{notice}</p>}
          {question && (
            <div className="flex flex-col gap-3">
              <Label htmlFor="ff-answer" className="leading-relaxed font-normal">
                {question}
              </Label>
              {/* Mozilla's picture is small: shown across the dialog, so the characters can be read. */}
              {flow?.captcha && <img src={flow.captcha} alt="" className="bg-muted h-32 w-full rounded-lg object-contain" />}
              <Input
                id="ff-answer"
                dir="ltr"
                autoFocus
                autoComplete="one-time-code"
                // CAPTCHA and unblock codes are letters and digits, typed as shown; the others are numbers.
                inputMode={flow?.step === 'need_captcha' || flow?.step === 'need_unblock_code' ? 'text' : 'numeric'}
                spellCheck={false}
                autoCorrect="off"
                autoCapitalize="off"
                value={answer}
                onChange={(e) => setAnswer(e.target.value)}
                className="h-11 text-center font-mono text-lg tracking-[0.25em]"
              />
            </div>
          )}
          {error && (
            <Alert variant="destructive">
              <TriangleAlert />
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          )}
          {/* Signing up happens on Mozilla's site; then the account signs in here. */}
          {(!flow || noAccount) && (
            <p className={cn('text-xs', noAccount ? 'text-foreground' : 'text-muted-foreground')}>
              {t('No Mozilla account?')}{' '}
              <button type="button" className="text-brand font-medium hover:underline" onClick={() => window.open(MOZILLA_SIGNUP, '_blank')}>
                {t('Make one free')}
              </button>{' '}
              {t('(if the page doesn’t open, connect with Free WARP first).')}
            </p>
          )}
          <DialogFooter className="pt-1">
            <Button type="button" variant="ghost" onClick={close}>
              {t('Cancel')}
            </Button>
            {(!flow || question) && (
              <Button type="submit" disabled={busy || (!flow ? !email.includes('@') || !password : !answer.trim())}>
                {busy && <LoaderCircle className="animate-spin" />}
                {flow ? t('Continue') : t('Sign in')}
              </Button>
            )}
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
