import { useEffect, useState, type ReactNode } from 'react'
import { toast } from 'sonner'
import { Check, ChevronDown, ChevronRight, ClipboardPaste, Cloud, Copy, Ellipsis, FileText, Globe, KeyRound, Link2, LoaderCircle, Plus, RefreshCw, Repeat, Share2, Trash2, TriangleAlert, X, Zap } from 'lucide-react'
import { PSIPHON_REGIONS, WARP_FIREFOX, WARP_FULL_SPEED, WARP_FULL_SPEED_REGIONS, WARP_METHODS, warpFullSpeedRegion, type AppState, type FirefoxAccount, type FirefoxInfo, type FirefoxSignIn, type ImportResult, type ServerProfile, type Subscription } from '../../../shared/types'
import { api, type PageProps } from '../App'
import { ago, bytes } from '../format'
import { cn } from '@/lib/utils'
import { t } from '@/i18n'
import { CloudflareMark, countryName, EmptyState, FASTEST, Flag, FOX, LatencyPill, PageHeader, RoundFlag, warpLocation, warpUsesPsiphon } from '@/components/common'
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

/** Whether a card on this page is folded down to its title, remembered per card between visits. */
function useFolded(id: string): [boolean, () => void] {
  const key = `bridge.folded.${id}`
  const [folded, setFolded] = useState(() => localStorage.getItem(key) === '1')
  const toggle = () =>
    setFolded((v) => {
      localStorage.setItem(key, v ? '0' : '1')
      return !v
    })
  return [folded, toggle]
}

/** The arrow at the end of a card's header that folds the card. */
function FoldButton({ folded, onToggle }: { folded: boolean; onToggle: () => void }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button variant="ghost" size="icon-sm" aria-expanded={!folded} aria-label={folded ? t('Expand') : t('Collapse')} onClick={onToggle}>
          <ChevronDown className={cn('transition-transform', folded && '-rotate-90 rtl:rotate-90')} />
        </Button>
      </TooltipTrigger>
      <TooltipContent>{folded ? t('Expand') : t('Collapse')}</TooltipContent>
    </Tooltip>
  )
}

/** A card title that folds the card when clicked, like its arrow. */
const foldTitle = 'flex cursor-pointer items-center gap-2 select-none'
/** A folded card is just its header: one row, title and buttons centred on each other. */
const foldedCard = 'py-3'
const foldedHeader = 'grid-rows-1 items-center *:data-[slot=card-action]:row-span-1 *:data-[slot=card-action]:self-center'

/** A free way in that isn't on the page: what it is, and a button that adds it. */
function FreeOption({ icon, title, description, onAdd }: { icon: ReactNode; title: string; description: string; onAdd: () => void }) {
  return (
    <button
      type="button"
      onClick={onAdd}
      className="group hover:border-brand/40 hover:bg-primary/5 flex flex-col gap-2 rounded-lg border border-dashed p-3 text-start transition-colors active:scale-[0.99]"
    >
      <span className="flex items-center justify-between gap-2">
        <span className="bg-muted grid size-10 shrink-0 place-items-center rounded-md">{icon}</span>
        <span className="text-muted-foreground group-hover:text-foreground flex shrink-0 items-center gap-1 text-xs font-medium">
          <Plus className="size-3.5" />
          {t('Add')}
        </span>
      </span>
      <span className="flex min-w-0 flex-col gap-0.5">
        <span className="text-sm font-medium">{title}</span>
        <span className="text-muted-foreground text-xs">{description}</span>
      </span>
    </button>
  )
}

/** Lowest ping first, then the ones not tested yet, then the ones that didn't answer; otherwise as they came. */
export function byPing<T extends { latency?: number; pingMs?: number }>(list: T[]): T[] {
  const rank = (x: T) => {
    const ms = x.latency ?? x.pingMs
    return ms === undefined ? 1e7 : ms < 0 ? 2e7 : ms
  }
  return list.map((x, i) => ({ x, i })).sort((a, b) => rank(a.x) - rank(b.x) || a.i - b.i).map((e) => e.x)
}

export function Servers({ state, status, run }: PageProps) {
  const [testing, setTesting] = useState<string>()
  const [pasteOpen, setPasteOpen] = useState(false)
  const [subOpen, setSubOpen] = useState(false)
  const [publicOpen, setPublicOpen] = useState(false)
  const [manualFolded, foldManual] = useFolded('manual')
  const [freeFolded, foldFree] = useFolded('free')

  const test = async (key: string, ids?: string[]) => {
    setTesting(key)
    await run(() => api.testLatency(ids))
    setTesting(undefined)
  }
  const warp = state.servers.find((s) => s.engine === 'aether' && !s.warp?.peer)
  const warpConfigs = state.servers.filter((s) => s.engine === 'aether' && !!s.warp?.peer)
  const firefox = state.servers.find((s) => s.firefox)
  const manual = byPing(state.servers.filter((s) => !s.subscriptionId && s.engine !== 'aether' && !s.firefox))
  const empty = !state.servers.length && !state.subscriptions.length
  const addWarp = () => run(() => api.addWarpServer(), () => t('Free WARP server selected'))
  const hasPublic = state.subscriptions.some((s) => s.public)
  const addFirefox = () => run(() => api.addFirefoxServer())

  return (
    <>
      <PageHeader
        title={t('Servers')}
        description={
          state.settings.autoServer
            ? t('Auto is on: Bridge uses the server with the best ping (highlighted). Picking a server here turns Auto off.')
            : t('Subscriptions and configs. The highlighted server is the one Bridge connects to.')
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
                {(!warp || !hasPublic || !firefox) && <DropdownMenuSeparator />}
                {!warp && (
                  <DropdownMenuItem onClick={addWarp}>
                    <Cloud />
                    {t('Free WARP server')}
                  </DropdownMenuItem>
                )}
                {!firefox && (
                  <DropdownMenuItem onClick={addFirefox}>
                    <Emoji name="fox" className="size-4" />
                    {t('Firefox VPN')}
                  </DropdownMenuItem>
                )}
                {!hasPublic && (
                  <DropdownMenuItem onClick={() => setPublicOpen(true)}>
                    <Globe />
                    {t('Free public configs…')}
                  </DropdownMenuItem>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          </>
        }
      />

      <div className="flex flex-col gap-4">
        {empty && (
          <Card>
            <EmptyState
              icon={() => <Emoji name="rocket" className="size-9" />}
              title={t('No servers yet')}
              description={t('Add your subscription link, or copy a vless:// / vmess:// / trojan:// / ss:// / hysteria2:// link and import it from the clipboard. No server yet? Use the free Cloudflare WARP server.')}
              action={
                <div className="flex flex-wrap justify-center gap-2">
                  <Button variant="outline" onClick={addWarp}>
                    <Cloud />
                    {t('Use free WARP')}
                  </Button>
                  <Button variant="outline" onClick={() => setPublicOpen(true)}>
                    <Globe />
                    {t('Free public configs…')}
                  </Button>
                  <Button variant="outline" onClick={() => run(() => api.importClipboard(), importMessage)}>
                    <ClipboardPaste />
                    {t('Import from clipboard')}
                  </Button>
                  <Button onClick={() => setSubOpen(true)}>
                    <Plus />
                    {t('Add subscription')}
                  </Button>
                </div>
              }
            />
          </Card>
        )}

        {/* While no free way is on the page, one card offers them; once one is chosen it becomes its own card and this goes. */}
        {!warp && !hasPublic && !firefox && !empty && (
          <Card className={cn(freeFolded && foldedCard)}>
            <CardHeader className={cn(freeFolded && foldedHeader)}>
              <CardTitle className={foldTitle} onClick={foldFree}>
                <Emoji name="sparkles" className="size-6" />
                {t('Free ways to connect')}
              </CardTitle>
              {!freeFolded && <CardDescription>{t('No account or config of your own needed.')}</CardDescription>}
              <CardAction>
                <FoldButton folded={freeFolded} onToggle={foldFree} />
              </CardAction>
            </CardHeader>
            {!freeFolded && (
              <CardContent className="grid gap-2 sm:grid-cols-3">
                <FreeOption icon={<CloudflareMark className="h-4 w-6" />} title={t('Free WARP')} description={t('Cloudflare’s network. Gets through on most connections.')} onAdd={addWarp} />
                <FreeOption icon={<Emoji name="fox" className="size-7" />} title={t('Firefox VPN')} description={t('Mozilla’s free proxies. Needs a free Mozilla account.')} onAdd={addFirefox} />
                <FreeOption
                  icon={<Emoji name="compass" className="size-7" />}
                  title={t('Public configs')}
                  description={t('Free servers shared online, tested on your network.')}
                  onAdd={() => setPublicOpen(true)}
                />
              </CardContent>
            )}
          </Card>
        )}

        {warp && (
          <WarpCard
            server={warp}
            configs={warpConfigs}
            plus={!!state.warpPlus}
            psiphon={state.settings.warpPsiphon}
            firefox={!!firefox}
            selectedId={state.settings.autoServer ? undefined : state.selectedServerId}
            connected={status.state !== 'stopped'}
            run={run}
          />
        )}

        {firefox && <FirefoxCard server={firefox} selectedId={state.settings.autoServer ? undefined : state.selectedServerId} connected={status.state !== 'stopped'} run={run} />}

        {state.subscriptions
          .filter((sub) => sub.public)
          .map((sub) => (
            <PublicCard
              key={sub.id}
              sub={sub}
              servers={state.servers.filter((s) => s.subscriptionId === sub.id)}
              selectedId={state.selectedServerId}
              pinging={state.pinging}
              status={state.publicStatus}
              testing={testing === sub.id}
              onTest={(ids) => test(sub.id, ids)}
              run={run}
            />
          ))}

        {state.subscriptions
          .filter((sub) => !sub.public)
          .map((sub) => (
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
              <CardTitle className={foldTitle} onClick={foldManual}>
                <Emoji name="memo" className="size-6" />
                {t('Manual configs')}
              </CardTitle>
              {!manualFolded && <CardDescription>{t('Imported from links.')}</CardDescription>}
              <CardAction className="flex items-center gap-1">
                <Button variant="ghost" size="sm" disabled={!!testing} onClick={() => test('manual', manual.map((s) => s.id))}>
                  <Zap />
                  {t('Test')}
                </Button>
                <FoldButton folded={manualFolded} onToggle={foldManual} />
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
      return t('Measuring the speed and ping of the best {n}…', { n: status.n ?? 0 })
  }
}

function PublicCard(props: { sub: Subscription; servers: ServerProfile[]; selectedId?: string; pinging?: string[]; status: AppState['publicStatus']; testing: boolean; onTest: (ids: string[]) => void; run: PageProps['run'] }) {
  const { sub, servers, selectedId, pinging, status, testing, onTest, run } = props
  const responding = servers.filter((s) => s.latency !== undefined && s.latency >= 0).length
  const [folded, fold] = useFolded(`public-${sub.id}`)
  return (
    <Card className={cn(sub.lastError && !status && 'border-destructive/40', folded && foldedCard)}>
      <CardHeader className={cn(folded && foldedHeader)}>
        <CardTitle className={foldTitle} onClick={fold}>
          <Emoji name="compass" className="size-6" />
          {t('Public configs')}
          <Badge variant="warning">{t('Unknown servers')}</Badge>
        </CardTitle>
        <CardDescription>
          {servers.length > 0 && t('{n} responding', { n: responding })}
          {servers.length > 0 && sub.updatedAt && ' · '}
          {sub.updatedAt && t('Updated {when}', { when: ago(sub.updatedAt) })}
        </CardDescription>
        <CardAction className="flex items-center gap-1">
          <Tooltip>
            <TooltipTrigger asChild>
              <Button variant="ghost" size="icon-sm" disabled={testing || !servers.length} aria-label={t('Test latency')} onClick={() => onTest(servers.map((s) => s.id))}>
                <Zap className={cn(testing && 'animate-pulse text-brand')} />
              </Button>
            </TooltipTrigger>
            <TooltipContent>{t('Test latency')}</TooltipContent>
          </Tooltip>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button variant="ghost" size="icon-sm" disabled={!!status} onClick={() => run(() => api.updateSubscription(sub.id), importMessage)}>
                <RefreshCw className={cn(status && 'animate-spin')} />
              </Button>
            </TooltipTrigger>
            <TooltipContent>{t('Look for new configs')}</TooltipContent>
          </Tooltip>
          <FoldButton folded={folded} onToggle={fold} />
          <Tooltip>
            <TooltipTrigger asChild>
              <Button variant="ghost" size="icon-sm" disabled={!!status} aria-label={t('Remove public configs')} onClick={() => run(() => api.removeSubscription(sub.id), () => t('Public configs removed'))}>
                <X />
              </Button>
            </TooltipTrigger>
            <TooltipContent>{t('Remove public configs')}</TooltipContent>
          </Tooltip>
        </CardAction>
      </CardHeader>
      {!folded && (
      <CardContent className="flex flex-col gap-3">
        <Alert>
          <TriangleAlert />
          <AlertDescription>{t(PUBLIC_WARNING)}</AlertDescription>
        </Alert>
        {status && (
          <div className="text-muted-foreground flex items-center gap-2 text-sm" role="status">
            <LoaderCircle className="size-4 animate-spin" />
            {publicStep(status)}
          </div>
        )}
        {sub.lastError && !status && (
          <Alert variant="destructive">
            <TriangleAlert />
            <AlertDescription>{t('Last update failed: {error}', { error: t(sub.lastError) })}</AlertDescription>
          </Alert>
        )}
        {servers.length > 0 && (
          <div className="flex flex-col gap-1.5">
            {servers.map((s) => (
              <ServerRow key={s.id} server={s} selected={s.id === selectedId} pinging={pinging?.includes(s.id)} run={run} />
            ))}
          </div>
        )}
      </CardContent>
      )}
    </Card>
  )
}

function PublicDialog({ open, onOpenChange, run }: { open: boolean; onOpenChange: (v: boolean) => void; run: PageProps['run'] }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('Use free public configs?')}</DialogTitle>
          <DialogDescription>{t('Bridge downloads public lists from GitHub, tests about 400 configs on your network and keeps the {n} fastest. This takes up to 3 minutes and uses up to 100 MB.', { n: 8 })}</DialogDescription>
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
        <CardTitle className={foldTitle} onClick={fold}>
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
          <FoldButton folded={folded} onToggle={fold} />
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

/** A key icon for the card's header. The box opens only when asked for: most people have no key. The key goes to Cloudflare and isn't kept, so the box is empty again afterwards. */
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
      <Tooltip>
        <TooltipTrigger asChild>
          <Button variant="ghost" size="icon-sm" aria-label={t('WARP+ key')} className={cn(active && 'text-brand')} onClick={() => setOpen(true)}>
            <KeyRound />
          </Button>
        </TooltipTrigger>
        <TooltipContent>{t('WARP+ key')}</TooltipContent>
      </Tooltip>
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

function WarpCard({
  server: s,
  configs,
  plus,
  psiphon,
  firefox,
  selectedId,
  connected,
  run
}: {
  server: ServerProfile
  configs: ServerProfile[]
  plus: boolean
  psiphon: string
  /** Firefox VPN has been added, so WARP can go through it. */
  firefox: boolean
  selectedId?: string
  connected: boolean
  run: PageProps['run']
}) {
  const [finding, setFinding] = useState(false)
  const { sharing, share } = useWarpShare(s.id, run)
  const selected = s.id === selectedId
  const find = async () => {
    setFinding(true)
    await run(
      () => api.findWarpConfigs(),
      (n) => (n ? t(n === 1 ? '{n} config found' : '{n} configs found', { n }) : t('No way through found on this network right now'))
    )
    setFinding(false)
  }
  // Fastest and Iran are WARP alone; any other location is Psiphon carried inside WARP
  // (Settings.warpPsiphon). Picking one also puts Free WARP in use, unless one of its saved configs already is.
  const location = warpLocation(psiphon)
  const inUse = selected || configs.some((c) => c.id === selectedId)
  const [folded, fold] = useFolded('warp')
  const locate = (v: string) =>
    run(async () => {
      await api.updateSettings({ warpPsiphon: v })
      if (!inUse) await api.selectServer(s.id)
    })
  // The two that pick for you on top, the countries under them.
  const groups = [
    [
      { value: '', code: FASTEST, name: t('Fastest'), note: t('Whatever works now') },
      { value: 'auto', code: undefined, name: t('Any country'), note: t('through Psiphon') },
      ...(firefox || psiphon === WARP_FIREFOX ? [{ value: WARP_FIREFOX, code: FOX, name: t('Firefox VPN'), note: t('WARP through Firefox VPN') }] : [])
    ],
    [
      { value: 'IR', code: 'IR', name: countryName('IR'), note: t('WARP only') },
      ...WARP_FULL_SPEED_REGIONS.map((code) => ({ value: WARP_FULL_SPEED + code, code, name: countryName(code), note: t('full speed, HTTP/3') })),
      ...PSIPHON_REGIONS.map((code) => ({ value: code, code, name: countryName(code), note: t('through Psiphon') }))
    ]
  ]
  const hint = psiphon === WARP_FIREFOX
    ? `${t("WARP's connection starts inside Firefox VPN, where filtering can't see it, and then runs on your own internet at full speed. Where UDP is blocked, all of it goes through Firefox VPN: slower, and it uses your Mozilla account's monthly data. Needs a signed-in Mozilla account.")} ${t("If it doesn't get through on your network at the time, Bridge connects with Fastest instead.")}`
    : warpFullSpeedRegion(psiphon)
    ? `${t('Only the start of the connection goes through Psiphon in this country; then the tunnel moves to your own internet, so it runs at full speed while the exit stays there. Needs UDP (HTTP/3), and connecting can take up to three minutes.')} ${t("If it doesn't get through on your network at the time, Bridge connects with Fastest instead.")}`
    : warpUsesPsiphon(psiphon)
    ? `${t('WARP from Iran usually exits in Iran, even with two hops. Psiphon, carried inside WARP, leaves from another country, so sites that refuse Iranian users open. It is slower, connecting takes up to a minute and a half longer, and calls and games that use UDP may not work. The traffic passes through the Psiphon network.')} ${t("If Psiphon doesn't connect on your network at the time, Bridge connects with Fastest instead.")}`
    : t('Tries every fast way at once and keeps the fastest that works. The exit is usually registered in Iran: filtering is bypassed, but sites that block Iranian users may refuse.') + (firefox ? ` ${t('If nothing gets through on your network, try Firefox VPN here.')}` : '')
  return (
    <Card className={cn(selected && 'border-brand/50', folded && foldedCard)}>
      <CardHeader className={cn(folded && foldedHeader)}>
        <CardTitle className={foldTitle} onClick={fold}>
          <CloudflareMark className="h-4 w-6" />
          {t('Free WARP')}
          <Badge variant="success">{plus ? 'WARP+' : t('Free')}</Badge>
          {/* Folded, the card still says where it leaves from. */}
          {folded && <RoundFlag code={location} className="size-4" />}
        </CardTitle>
        {!folded && (
          <CardDescription>
            {t('No config needed. Connecting can take up to a minute; a saved config connects in seconds.')}
          </CardDescription>
        )}
        <CardAction className="flex items-center gap-1">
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
          <Tooltip>
            <TooltipTrigger asChild>
              {/* A span, so the tooltip still shows while the button is disabled. */}
              <span>
                <Button variant="ghost" size="icon-sm" aria-label={configs.length ? t('Find again') : t('Find configs')} disabled={finding || connected} onClick={find}>
                  <RefreshCw className={cn(finding && 'animate-spin')} />
                </Button>
              </span>
            </TooltipTrigger>
            <TooltipContent className="max-w-72">
              <div className="font-medium">{finding ? t('Finding… (up to 4 min)') : configs.length ? t('Find again') : t('Find configs')}</div>
              <div>
                {connected
                  ? t('Disconnect to find configs: Bridge tests every way on your own network.')
                  : t('Tests every way through your network, looks for several gateways, measures the speed of each (about 10 MB per config) and saves them fastest first. Connecting to a saved config skips the search, so it takes seconds. Got a link from someone? Copy it, then choose Add servers, Links from clipboard.')}
              </div>
            </TooltipContent>
          </Tooltip>
          <WarpTestButton connected={connected} run={run} />
          <WarpPlusKey active={plus} run={run} />
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon-sm">
                <Ellipsis />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem disabled={sharing} onClick={share}>
                <Share2 />
                {sharing ? t('Making a link…') : t('Share with someone')}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <FoldButton folded={folded} onToggle={fold} />
          <Tooltip>
            <TooltipTrigger asChild>
              <Button variant="ghost" size="icon-sm" aria-label={t('Remove Free WARP')} onClick={() => run(() => api.removeServer(s.id), () => t('Free WARP removed'))}>
                <X />
              </Button>
            </TooltipTrigger>
            <TooltipContent>{t('Remove Free WARP')}</TooltipContent>
          </Tooltip>
        </CardAction>
      </CardHeader>
      {!folded && (
      <CardContent className="@container flex flex-col gap-1.5">
        <div className="text-sm font-medium">{t('Location')}</div>
        <div role="radiogroup" aria-label={t('Location')} className="flex flex-col">
          {groups.map((group, g) => (
            <div key={g} className={cn('grid gap-1', g === 0 ? cn('mb-3 border-b pb-3', group.length > 2 ? 'grid-cols-2 @min-[34rem]:grid-cols-3' : 'grid-cols-2') : 'grid-cols-[repeat(auto-fill,minmax(11rem,1fr))]')}>
              {group.map((l) => {
                // Only the server in use shows its location as picked, so Free WARP and Firefox VPN never look picked together.
                const on = inUse && psiphon === l.value
                return (
                  <button
                    key={l.value}
                    role="radio"
                    aria-checked={on}
                    onClick={() => !on && locate(l.value)}
                    className={cn(
                      'flex min-w-0 cursor-pointer items-center gap-2.5 rounded-lg border px-3 py-2 text-start transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring/50',
                      on ? 'border-brand/50 bg-primary/8' : 'hover:bg-muted/40 border-transparent'
                    )}
                  >
                    <RoundFlag code={l.code} className="size-5" />
                    <span className="flex min-w-0 flex-col leading-tight">
                      <span className="truncate text-sm font-medium">{l.name}</span>
                      <span className="text-muted-foreground truncate text-xs">{l.note}</span>
                    </span>
                    {on && <Check className="text-brand ms-auto size-4 shrink-0" />}
                  </button>
                )
              })}
            </div>
          ))}
        </div>
        <p className="text-muted-foreground text-xs">{hint}</p>

        {/* Found with the refresh icon in the header; the section shows only once there are some. */}
        {configs.length > 0 && (
          <div className="mt-3 flex flex-col gap-1 border-t pt-3">
            <div className="text-sm font-medium">{t('Saved configs')}</div>
            {configs.map((c) => (
              <WarpConfigRow key={c.id} server={c} selected={c.id === selectedId} psiphon={psiphon} run={run} />
            ))}
          </div>
        )}
      </CardContent>
      )}
    </Card>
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
                </span>
              </TooltipTrigger>
              <TooltipContent>{t('Speed in Mbps when this config was found')}</TooltipContent>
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

/**
 * Firefox VPN: Mozilla's free proxies, through Arman VPN's core that ships with Bridge. Each Mozilla
 * account the user signs in with has its own monthly data; the core moves on to the next when one runs out.
 */
function FirefoxCard({ server: s, selectedId, connected, run }: { server: ServerProfile; selectedId?: string; connected: boolean; run: PageProps['run'] }) {
  const [info, setInfo] = useState<FirefoxInfo>()
  const [error, setError] = useState<string>()
  const [signingIn, setSigningIn] = useState(false)
  const [folded, fold] = useFolded('firefox')
  const selected = s.id === selectedId
  const location = s.firefox?.location ?? ''
  const load = () =>
    api.firefoxInfo().then(
      (i) => (setInfo(i), setError(undefined)),
      (e: unknown) => setError(e instanceof Error ? e.message : String(e))
    )
  useEffect(() => {
    void load()
    // Bridge measures the locations by itself after connecting through Firefox VPN.
    return api.onFirefoxInfo((i) => (setInfo(i), setError(undefined)))
  }, [])
  const accounts = info?.accounts ?? []
  const ready = accounts.some((a) => a.status === 'ready' || a.active)
  const locate = (code: string) =>
    run(async () => {
      await api.setFirefoxLocation(code)
      if (!selected) await api.selectServer(s.id)
    })
  const places = [{ code: '', name: t('Recommended'), city: t('Picked by Mozilla'), pingMs: undefined as number | undefined }, ...byPing(info?.locations ?? [])]
  // Mozilla's list often gives the country again as the city ("Argentina, Argentina", "South Korea, Korea").
  const cityOf = (l: (typeof places)[number]) => {
    const city = l.city?.trim()
    if (!city || !l.code) return city
    const names = [l.name, countryName(l.code)].map((n) => n.toLowerCase())
    return names.some((n) => n.includes(city.toLowerCase())) ? undefined : city
  }
  // Connected or not: without a connection the core measures with the signed-in account. Opening
  // the card also measures by itself when the last measurement is old (info.pinging meanwhile).
  const [pressed, setPressed] = useState(false)
  const pinging = pressed || !!info?.pinging
  const canPing = ready
  const ping = async () => {
    setPressed(true)
    await run(async () => setInfo(await api.firefoxPingLocations()))
    setPressed(false)
  }

  return (
    <Card className={cn(selected && 'border-brand/50', folded && foldedCard)}>
      <CardHeader className={cn(folded && foldedHeader)}>
        <CardTitle className={foldTitle} onClick={fold}>
          <Emoji name="fox" className="size-6" />
          {t('Firefox VPN')}
          <Badge variant="success">{t('Free')}</Badge>
          {folded && location && <RoundFlag code={location} className="size-4" />}
        </CardTitle>
        {!folded && <CardDescription>{t('Mozilla’s free proxies, the VPN built into Firefox. Sign in with a Mozilla account; each account gets its own monthly data.')}</CardDescription>}
        <CardAction className="flex items-center gap-1">
          {selected ? (
            <Badge variant="primary">
              <Check />
              {t('In use')}
            </Badge>
          ) : (
            <Button size="sm" disabled={!ready} onClick={() => run(() => api.selectServer(s.id))}>
              {t('Use')}
            </Button>
          )}
          <FoldButton folded={folded} onToggle={fold} />
          <Tooltip>
            <TooltipTrigger asChild>
              <Button variant="ghost" size="icon-sm" aria-label={t('Remove Firefox VPN')} onClick={() => run(() => api.removeServer(s.id), () => t('Firefox VPN removed'))}>
                <X />
              </Button>
            </TooltipTrigger>
            <TooltipContent>{t('Remove Firefox VPN')}</TooltipContent>
          </Tooltip>
        </CardAction>
      </CardHeader>
      {!folded && (
        <CardContent className="flex flex-col gap-4">
          {error && (
            <Alert variant="destructive">
              <TriangleAlert />
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          )}
          {!info && !error && (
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

          {info && (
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

          {info && (
            <div className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between gap-2">
                <div className="text-sm font-medium">{t('Location')}</div>
                <Tooltip>
                  <TooltipTrigger asChild>
                    {/* A span, so the tooltip still shows while the button is disabled. */}
                    <span>
                      <Button variant="ghost" size="sm" disabled={!canPing || pinging} onClick={ping}>
                        <Zap className={cn(pinging && 'text-brand animate-pulse')} />
                        {pinging ? t('Testing…') : t('Test ping')}
                      </Button>
                    </span>
                  </TooltipTrigger>
                  <TooltipContent className="max-w-64">
                    {canPing ? t('Measures each location, also without connecting. Takes up to two minutes.') : t('Sign in with a Mozilla account to measure each location.')}
                  </TooltipContent>
                </Tooltip>
              </div>
              <div role="radiogroup" aria-label={t('Location')} className="grid grid-cols-[repeat(auto-fill,minmax(13rem,1fr))] gap-1">
                {places.map((l) => {
                  const on = selected && location === l.code
                  return (
                    <button
                      key={l.code || 'auto'}
                      role="radio"
                      aria-checked={on}
                      onClick={() => !on && locate(l.code)}
                      className={cn(
                        'flex min-w-0 cursor-pointer items-center gap-2.5 rounded-lg border px-3 py-2 text-start transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring/50',
                        on ? 'border-brand/50 bg-primary/8' : 'hover:bg-muted/40 border-transparent'
                      )}
                    >
                      <RoundFlag code={l.code || FASTEST} className="size-5" />
                      <span className="flex min-w-0 flex-1 flex-col leading-tight">
                        <span className="truncate text-sm font-medium">{l.code ? countryName(l.code) : l.name}</span>
                        {cityOf(l) && <span className="text-muted-foreground truncate text-xs">{cityOf(l)}</span>}
                      </span>
                      {l.pingMs !== undefined && <LatencyPill ms={l.pingMs} className="shrink-0" />}
                      {on && <Check className="text-brand size-4 shrink-0" />}
                    </button>
                  )
                })}
              </div>
              <p className="text-muted-foreground text-xs">
                {connected && selected ? t('Changing the location reconnects.') : ''}{' '}
                {t('Mozilla refuses connections from Iran, so the core goes through a shared relay first. Not made or endorsed by Mozilla, and Mozilla may stop it working at any time.')}
              </p>
            </div>
          )}
        </CardContent>
      )}
      <FirefoxSignInDialog
        open={signingIn}
        onOpenChange={setSigningIn}
        onDone={() => {
          void load()
          if (!selected) void run(() => api.selectServer(s.id))
        }}
      />
    </Card>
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
  const failed = (e: unknown) => setError(e instanceof Error ? e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : String(e))
  // Ask the core every 0.7 s, also while a question shows: a CAPTCHA has to be answered within
  // a minute of the sign-in reaching it, so it should show at once, and the step can move on.
  useEffect(() => {
    if (!flow || ['done', 'failed', 'cancelled'].includes(flow.step)) return
    const timer = setTimeout(() => api.firefoxSignInStep(flow.id).then(advance, failed), 700)
    return () => clearTimeout(timer)
  }, [flow])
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
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Emoji name="fox" className="size-7" />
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
                <Input id="ff-password" dir="ltr" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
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
