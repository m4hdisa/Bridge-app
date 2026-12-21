// The Free page: every free way to connect, no server of one's own needed. Auto connection and the advanced
// connection on top, the other ways in a grid under them, and the chosen way's settings in a panel beside
// them (under them in a narrow window); then the full test and the free configs from public lists. The user's own configs are on the Servers page.
import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { Check, ChevronDown, Ellipsis, Eye, EyeOff, KeyRound, LoaderCircle, Plus, RefreshCw, Share2, Sparkles, Trash2, TriangleAlert, X, Zap } from 'lucide-react'
import { WARP_FIREFOX, WARP_FULL_SPEED_REGIONS, PSIPHON_REGIONS, WARP_METHODS, warpFullSpeedRegion, type AppState, type FirefoxAccount, type FirefoxInfo, type FirefoxSignIn, type ServerProfile, type Subscription } from '../../../shared/types'
import { api, type PageProps } from '../App'
import { ago, bytes } from '../format'
import { cn } from '@/lib/utils'
import { t } from '@/i18n'
import { AUTO_FREE_ORDER, FREE_KINDS, OWN_KINDS, WAY_NAMES, type FreeKind, type Hop, type WayTry } from '../../../shared/ways'
import { byPing, CloudflareMark, countryName, FASTEST, FirefoxMark, Flag, LatencyPill, PageHeader, RoundFlag, warpLocation, warpUsesPsiphon } from '@/components/common'
import { byPublicScore } from '../../../shared/publicscore'
import { AdvancedTile } from '@/components/Advanced'
import { COLOR, FreeRow, hopName, PlaceGrid, showPanel, useTested, warpPlaces, WayAdvanced, WayIcon, WayLayout, WayRow, type OpenWay, type Place } from '@/components/Ways'
import { CloudRow, EmergencyRow, OwnWayRow, PrepareRow, useOwnWays } from '@/components/OwnWays'
import { FullTestCard } from '@/components/WayTest'
import { ProtonRow } from '@/components/Proton'
import { importMessage, ServerRow } from './Servers'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Alert, AlertDescription } from '@/components/ui/misc'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { WarpTestButton } from '@/components/WarpTest'
import { Emoji } from '@/components/Emoji'

const DAY = 86400_000

/** The free networks' tiles, in this order after Free WARP and Firefox VPN. */
const GRID_KINDS: FreeKind[] = ['proton', 'psiphon', 'lantern', 'opera', 'veepn', 'onevpn', 'vpngate', 'tor']
const GRID_IDS: string[] = ['warp', 'firefox', ...GRID_KINDS]
/** How many of the public configs show before "Show all". */
const PUBLIC_SHOWN = 5

export function Free({ state, status, run, tab }: PageProps) {
  const [publicOpen, setPublicOpen] = useState(false)
  const [testing, setTesting] = useState(false)
  const warp = state.servers.find((s) => s.engine === 'aether' && !s.warp?.peer)
  const warpConfigs = state.servers.filter((s) => s.engine === 'aether' && !!s.warp?.peer)
  const firefox = state.servers.find((s) => s.firefox)
  const publicSub = state.subscriptions.find((s) => s.public)
  // With Auto on, no free way is the one picked: Auto uses only configs.
  const pickedId = state.settings.autoServer ? undefined : state.selectedServerId
  const connected = status.state !== 'stopped'
  const tested = useTested()
  const [ownWays, setOwnWays] = useOwnWays()
  const byKind = (kind: string) => state.servers.find((s) => s.protocol === kind)
  // The panel beside the grid shows one way's settings: the one asked for (the Dashboard's picker opens
  // Proton VPN or Firefox VPN here to sign in), else the one in use, else Auto connection. Pressing another
  // tile shows that one instead; one is always shown.
  const inUse = state.servers.find((s) => s.id === pickedId)
  const inUseId = !inUse ? undefined : inUse.protocol === 'autofree' ? 'autofree' : inUse.protocol === 'chain' ? 'chain' : inUse.engine === 'aether' ? 'warp' : inUse.firefox ? 'firefox' : (FREE_KINDS as readonly string[]).includes(inUse.protocol) ? inUse.protocol : undefined
  const [openId, setOpenId] = useState<string>(tab ?? inUseId ?? 'autofree')
  useEffect(() => void (tab && setOpenId(tab)), [tab])
  const [panel, setPanel] = useState<HTMLElement | null>(null)
  const openWay: OpenWay = { id: openId, toggle: (id) => id && (id === openId ? setOpenId('') : (setOpenId(id), showPanel(panel))) }
  // The grid has 4 columns in a wide window, 3 or 2 in narrower ones; the panel goes after the open tile's row.
  const [grid, setGrid] = useState<HTMLElement | null>(null)
  const [cols, setCols] = useState(4)
  useEffect(() => {
    if (!grid) return
    const fit = () => setCols(grid.clientWidth >= 1120 ? 4 : grid.clientWidth >= 600 ? 3 : 2)
    fit()
    const o = new ResizeObserver(fit)
    o.observe(grid)
    return () => o.disconnect()
  }, [grid])
  const topOpen = openId === 'autofree' || openId === 'chain' || !GRID_IDS.includes(openId)
  const openAt = Math.max(0, GRID_IDS.indexOf(openId))
  const panelOrder = (Math.min(GRID_IDS.length - 1, Math.floor(openAt / cols) * cols + cols - 1)) * 2 + 1
  // The cut-off ways stay rows that open under themselves, as before.
  const [cutOpen, setCutOpen] = useState<string>()
  const cutWay: OpenWay = { id: cutOpen, toggle: (id) => setCutOpen(id === cutOpen ? undefined : id) }
  const autoFree = state.servers.find((s) => s.protocol === 'autofree')
  const running = (id?: string) => (connected && !!id && status.serverId === id ? status.hops : undefined)
  const testPublic = async (ids: string[]) => {
    setTesting(true)
    await run(() => api.testLatency(ids))
    setTesting(false)
  }

  return (
    <>
      <PageHeader title={t('Free')} description={t('Ways to connect without a server of your own. Pick one, or let Auto connection find one that works on your network.')} />

      <div className="@container flex flex-col gap-4">
        {/* Auto and the advanced connection on top, the other ways in a grid; the chosen way's settings open full width under its row. */}
        <WayLayout.Provider value={{ layout: 'tile', panel }}>
          <div className="grid gap-3 @min-[36rem]:grid-cols-2">
            <AutoFreeRow selected={!!autoFree && autoFree.id === pickedId} hops={running(autoFree?.id)} servers={state.servers} open={openWay} run={run} />
            <AdvancedTile state={state} status={status} run={run} open={openWay} />
          </div>
          {topOpen && <div ref={setPanel} className="flex min-w-0 flex-col" />}
          <div ref={setGrid} className="grid gap-3" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
            {GRID_IDS.map((id, i) => (
              <div key={id} className="flex min-w-0 *:flex-1" style={{ order: i * 2 }}>
                {id === 'warp' ? (
                  <WarpRow server={warp} servers={state.servers} configs={warpConfigs} plus={!!state.warpPlus} psiphon={state.settings.warpPsiphon} firefox={!!firefox} selectedId={pickedId} connected={connected} tested={tested('warp')} open={openWay} run={run} />
                ) : id === 'firefox' ? (
                  <FirefoxRow server={firefox} selectedId={pickedId} connected={connected} tested={tested('firefox')} open={openWay} run={run} />
                ) : id === 'proton' ? (
                  <ProtonRow server={byKind(id)} servers={state.servers} selected={!!byKind(id) && byKind(id)!.id === pickedId} tested={tested(id as FreeKind)} open={openWay} run={run} />
                ) : (
                  <FreeRow kind={id as FreeKind} server={byKind(id)} servers={state.servers} selected={!!byKind(id) && byKind(id)!.id === pickedId} tested={tested(id as FreeKind)} open={openWay} run={run} />
                )}
              </div>
            ))}
            {!topOpen && <div ref={setPanel} className="col-span-full flex min-w-0 flex-col" style={{ order: panelOrder }} />}
          </div>
        </WayLayout.Provider>

        <FullTestCard servers={state.servers} connected={connected} run={run} />

        <FreeConfigs
          sub={publicSub}
          servers={publicSub ? byPublicScore(state.servers.filter((s) => s.subscriptionId === publicSub.id)) : []}
          all={state.servers}
          through={state.settings.through ?? ''}
          selectedId={state.selectedServerId}
          pinging={state.pinging}
          status={state.publicStatus}
          testing={testing}
          onTest={testPublic}
          onAdd={() => setPublicOpen(true)}
          run={run}
        />

        {state.settings.cutoffWays && (
          <>
            <div className="mt-3">
              <h2 className="text-base font-semibold tracking-[-0.01em]">{t('For days when the internet is cut off')}</h2>
              <p className="text-muted-foreground mt-1 max-w-[70ch] text-sm">{t('Set these up while the internet is open. Emergency mode then uses them by itself.')}</p>
            </div>
            <Card className="@container gap-0 overflow-hidden py-0">
              <div className="divide-y">
                <EmergencyRow server={byKind('emergency')} selected={!!pickedId && byKind('emergency')?.id === pickedId} status={status} open={cutWay} run={run} />
                <PrepareRow state={state} open={cutWay} run={run} onOwnWays={setOwnWays} />
                {OWN_KINDS.map((kind) => (
                  <OwnWayRow key={kind} kind={kind} info={ownWays} onInfo={setOwnWays} server={byKind(kind)} selected={!!pickedId && byKind(kind)?.id === pickedId} open={cutWay} run={run} />
                ))}
                <CloudRow open={cutWay} run={run} />
              </div>
            </Card>
          </>
        )}
      </div>

      <PublicDialog open={publicOpen} onOpenChange={setPublicOpen} run={run} />
    </>
  )
}

/** The free configs from public lists: their panel (look for new ones, test), and the best few with "Show all". */
function FreeConfigs(props: {
  sub?: Subscription
  servers: ServerProfile[]
  all: ServerProfile[]
  through: string
  selectedId?: string
  pinging?: string[]
  status: AppState['publicStatus']
  testing: boolean
  onTest: (ids: string[]) => void
  onAdd: () => void
  run: PageProps['run']
}) {
  const { sub, servers, all, through, selectedId, pinging, status, testing, onTest, onAdd, run } = props
  const [showAll, setShowAll] = useState(false)
  const responding = servers.filter((s) => s.latency !== undefined && s.latency >= 0).length
  const shown = showAll ? servers : servers.slice(0, PUBLIC_SHOWN)
  const inUse = servers.some((s) => s.id === selectedId)
  return (
    <Card className={cn('mt-3', inUse && 'border-brand/50')}>
      <CardHeader>
        <CardTitle className="flex min-w-0 items-center gap-2">
          <Emoji name="compass" className="size-6" />
          <span className="truncate">{t('Free configs')}</span>
          <Badge variant="warning" className="shrink-0">
            {t('Unknown servers')}
          </Badge>
        </CardTitle>
        <CardDescription className="min-w-0">
          {status ? (
            <span className="flex items-center gap-1.5" role="status">
              <LoaderCircle className="size-3.5 shrink-0 animate-spin" />
              <span className="truncate">{publicStep(status)}</span>
            </span>
          ) : sub ? (
            `${t('{n} responding', { n: responding })}${sub.updatedAt ? ` · ${t('Updated {when}', { when: ago(sub.updatedAt) })}` : ''}`
          ) : (
            t('Free servers shared online, tested on your network.')
          )}
        </CardDescription>
        <CardAction className="flex items-center gap-1">
          {sub ? (
            <>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button variant="ghost" size="icon-sm" aria-label={t('Test latency')} disabled={testing || !servers.length} onClick={() => onTest(servers.map((s) => s.id))}>
                    <Zap className={cn(testing && 'text-brand animate-pulse')} />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>{t('Test latency')}</TooltipContent>
              </Tooltip>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button variant="ghost" size="icon-sm" aria-label={t('Look for new configs')} disabled={!!status} onClick={() => run(() => api.updateSubscription(sub.id), importMessage)}>
                    <RefreshCw className={cn(status && 'animate-spin')} />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>{t('Look for new configs')}</TooltipContent>
              </Tooltip>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="ghost" size="icon-sm">
                    <Ellipsis />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem variant="destructive" disabled={!!status} onClick={() => run(() => api.removeSubscription(sub.id), () => t('Public configs removed'))}>
                    <X />
                    {t('Remove public configs')}
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </>
          ) : (
            <Button size="sm" variant="outline" disabled={!!status} onClick={onAdd}>
              {t('Find')}
            </Button>
          )}
        </CardAction>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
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
        {shown.length > 0 && (
          <div className="flex flex-col gap-1.5">
            {shown.map((s) => (
              <ServerRow key={s.id} server={s} servers={all} through={through} selected={s.id === selectedId} pinging={pinging?.includes(s.id)} run={run} />
            ))}
          </div>
        )}
        {servers.length > PUBLIC_SHOWN && (
          <Button variant="ghost" size="sm" className="self-start" onClick={() => setShowAll(!showAll)}>
            <ChevronDown className={cn('transition-transform', showAll && 'rotate-180')} />
            {showAll ? t('Show fewer') : t('Show all ({n})', { n: servers.length })}
          </Button>
        )}
      </CardContent>
    </Card>
  )
}

const AUTO_FREE_MORE =
  'Bridge tries the free ways one after another, each with its own location and relay, and stays on the first that connects. The one that worked is tried first next time. Firefox VPN is never used by itself, since it spends your monthly data with Mozilla.'

/** "Auto connection": the free ways in turn, in this order, the one that worked last first (see openAutoFree in core.ts). */
function AutoFreeRow({ selected, hops, servers, open, run }: { selected: boolean; /** Connected: the way it found. */ hops?: Hop[]; servers: ServerProfile[]; open: OpenWay; run: PageProps['run'] }) {
  return (
    <WayRow
      id="autofree"
      icon={<Sparkles className="text-brand size-5" />}
      color="var(--brand)"
      title={t('Auto connection')}
      description={hops?.length ? t('Now: {name}', { name: hops.map((h) => hopName(h, servers)).join(' → ') }) : t('Bridge picks the free way that works')}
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
  servers,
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
  servers: ServerProfile[]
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

      <WayAdvanced
        kind="warp"
        hop={{ kind: 'warp' }}
        relay={psiphon === WARP_FIREFOX ? 'firefox' : 'none'}
        servers={servers}
        only={['none', 'firefox']}
        hint={firefox ? t("WARP's connection can start inside Firefox VPN, where filtering can't see it. Needs a signed-in Mozilla account.") : t('WARP goes on your own internet. Sign in to Firefox VPN to start it inside Firefox VPN instead.')}
        leaves={psiphon === WARP_FIREFOX || !psiphon ? undefined : { code: warpLocation(psiphon), name: countryName(warpFullSpeedRegion(psiphon) ?? psiphon) }}
        onRelay={(r) => locate(r === 'firefox' ? WARP_FIREFOX : '')}
      />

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
