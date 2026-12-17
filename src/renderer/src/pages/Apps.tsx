import { useEffect, useState } from 'react'
import { AppWindow, Ban, Download, FolderOpen, Globe, Info, LoaderCircle, Plus, Search, Shield, Trash2, TriangleAlert, Waypoints } from 'lucide-react'
import { normalizeSite, SITE_COMPANIONS } from '../../../shared/sites'
import type { AppAction, AppRule, RunningProcess } from '../../../shared/types'
import { api, type PageProps } from '../App'
import { cn } from '@/lib/utils'
import { t } from '@/i18n'
import { AppIcon, EmptyState, PageHeader } from '@/components/common'
import { Button } from '@/components/ui/button'
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Alert, AlertDescription, AlertTitle, ScrollArea } from '@/components/ui/misc'
import { Switch } from '@/components/ui/switch'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'

/** Each action's color in the summary bar and its icon. */
const ACTION_TONE: Record<AppAction, { bar: string; text: string }> = {
  proxy: { bar: 'bg-primary', text: 'text-brand' },
  direct: { bar: 'bg-foreground/45', text: 'text-foreground' },
  other: { bar: 'bg-warning', text: 'text-warning' },
  block: { bar: 'bg-destructive', text: 'text-destructive' }
}

/** Each action has its own color, so a list of rules can be read at a glance. */
const ACTIONS: { id: AppAction; label: string; icon: typeof Shield; tip: string; on: string }[] = [
  { id: 'proxy', label: 'VPN', icon: Shield, tip: 'Through Bridge’s VPN server', on: 'data-[state=on]:bg-primary data-[state=on]:text-primary-foreground' },
  { id: 'direct', label: 'Direct', icon: Globe, tip: 'Your normal internet (Wi-Fi / Ethernet)', on: 'data-[state=on]:bg-foreground/90 data-[state=on]:text-background' },
  { id: 'other', label: 'Other VPN', icon: Waypoints, tip: 'Handed to another VPN / game tool running next to Bridge (e.g. EZConnect)', on: 'data-[state=on]:bg-warning data-[state=on]:text-black' },
  { id: 'block', label: 'Block', icon: Ban, tip: 'No network at all', on: 'data-[state=on]:bg-destructive data-[state=on]:text-white' }
]

const LINUX = window.bridge.platform === 'linux'

const MODE_HELP: Record<string, { title: string; text: string } | undefined> = {
  tun: { title: 'Full VPN mode', text: 'Every app uses the VPN, except the ones set to Direct, Other VPN or Block here.' },
  'system-proxy': { title: 'System Proxy mode', text: LINUX ? "Rules apply to apps that use your desktop's proxy. Switch to Per-App on the Dashboard for full per-app control." : 'Rules apply to apps that use the Windows proxy. Switch to Per-App on the Dashboard for full per-app control.' },
  'proxy-only': { title: 'Proxy only mode', text: 'Rules apply to apps you point at Bridge’s local proxy. Switch to Per-App for full per-app control.' }
}

function newRule(p: RunningProcess, action: AppAction): AppRule {
  return { id: crypto.randomUUID(), name: p.name, path: p.path, icon: p.icon, action, enabled: true }
}

export function Apps({ state, run }: PageProps) {
  const [pickerOpen, setPickerOpen] = useState(false)
  const [filter, setFilter] = useState('')
  const mode = state.settings.mode
  // Adding an app usually means "send it through the VPN"; in Full VPN everything already is.
  const defaultAction: AppAction = mode === 'tun' ? 'direct' : 'proxy'
  const help = MODE_HELP[mode]
  const q = filter.trim().toLowerCase()
  const rules = state.appRules.filter((r) => !q || (r.name + r.path).toLowerCase().includes(q))
  const counts = Object.fromEntries(ACTIONS.map((a) => [a.id, state.appRules.filter((r) => r.enabled && r.action === a.id).length])) as Record<AppAction, number>
  const total = Object.values(counts).reduce((a, b) => a + b, 0)

  return (
    <>
      <PageHeader
        title={t('Apps')}
        description={t('Decide, per app, where its traffic goes.')}
        actions={
          <>
            <Button
              variant="outline"
              onClick={() =>
                run(async () => {
                  const p = await api.pickExe()
                  if (p) await api.saveAppRule(newRule(p, defaultAction))
                })
              }
            >
              <FolderOpen />
              {LINUX ? t('Browse files') : t('Browse .exe')}
            </Button>
            <Button onClick={() => setPickerOpen(true)}>
              <Plus />
              {t('Add app')}
            </Button>
          </>
        }
      />

      <div className="flex flex-col gap-4">
        {/* Per-App needs no explaining here (the Dashboard does); other modes limit what the rules can do. */}
        {help && (
          <Alert>
            <Info />
            <AlertTitle>{t(help.title)}</AlertTitle>
            <AlertDescription>{t(help.text)}</AlertDescription>
          </Alert>
        )}

        {mode === 'per-app' && !LINUX && <DriverCard run={run} />}

        <Card className="gap-4 py-4">
          <CardContent className="flex flex-col gap-3">
            <div className="flex h-2 gap-1 overflow-hidden rounded-full" aria-hidden>
              {total ? (
                ACTIONS.filter((a) => counts[a.id]).map((a) => <span key={a.id} className={cn('h-full rounded-full', ACTION_TONE[a.id].bar)} style={{ flexGrow: counts[a.id] }} />)
              ) : (
                <span className="bg-muted h-full flex-1 rounded-full" />
              )}
            </div>
            <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
              {ACTIONS.map(({ id, label, icon: Icon, tip }) => (
                <Tooltip key={id}>
                  <TooltipTrigger asChild>
                    <div className="flex cursor-default items-center gap-2 text-sm">
                      <Icon className={cn('size-4', ACTION_TONE[id].text)} />
                      <span className="tabular font-semibold">{counts[id]}</span>
                      <span className="text-muted-foreground">{t(label)}</span>
                    </div>
                  </TooltipTrigger>
                  <TooltipContent>{t(tip)}</TooltipContent>
                </Tooltip>
              ))}
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>{t('Rules')}</CardTitle>
            <CardDescription>{t('Changes apply instantly, without reconnecting.')}</CardDescription>
            {state.appRules.length > 4 && (
              <CardAction>
                <div className="relative w-56">
                  <Search className="text-muted-foreground absolute top-1/2 start-2.5 size-4 -translate-y-1/2" />
                  <Input className="h-8 ps-8" placeholder={t('Filter apps')} value={filter} onChange={(e) => setFilter(e.target.value)} />
                </div>
              </CardAction>
            )}
          </CardHeader>
          <CardContent className="flex flex-col gap-1.5">
            {!state.appRules.length && (
              <EmptyState
                icon={AppWindow}
                title={t('No apps yet')}
                description={t('Add the apps that should use the VPN (or that another tool should carry). Apps not listed here are left alone.')}
                action={
                  <Button onClick={() => setPickerOpen(true)}>
                    <Plus />
                    {t('Add app')}
                  </Button>
                }
              />
            )}
            {rules.map((r) => (
              <RuleRow key={r.id} rule={r} run={run} />
            ))}
            {state.appRules.length > 0 && !rules.length && <p className="text-muted-foreground py-6 text-center text-sm">{t('No apps match “{q}”.', { q: filter })}</p>}
          </CardContent>
        </Card>

        {mode === 'per-app' && <SitesCard sites={state.vpnSites ?? []} run={run} />}
      </div>

      <AppPicker open={pickerOpen} onOpenChange={setPickerOpen} existing={state.appRules} onAdd={(p) => run(() => api.saveAppRule(newRule(p, defaultAction)), () => `${p.name} added`)} run={run} />
    </>
  )
}

/**
 * Per-App leaves other apps alone only with Bridge's Per-App driver; without it, it runs through the
 * VPN adapter, and connecting or disconnecting can interrupt games and other apps. Shown only then.
 */
function DriverCard({ run }: { run: PageProps['run'] }) {
  const [ready, setReady] = useState<boolean>()
  const [installing, setInstalling] = useState(false)
  useEffect(() => {
    void api.perAppDriver().then(setReady, () => setReady(false))
  }, [])
  if (ready !== false) return null
  return (
    <Alert variant="warning">
      <TriangleAlert />
      <AlertTitle>{t('Install the Per-App driver')}</AlertTitle>
      <AlertDescription className="flex flex-col items-start gap-3">
        <span>
          {t('Without it, Per-App passes every app through the VPN adapter, so connecting or disconnecting can cut games and other apps that are not on the VPN. The driver (Windows Packet Filter) comes with Bridge, so nothing is downloaded and no other app is installed; Windows asks for permission once.')}
        </span>
        <Button
          size="sm"
          disabled={installing}
          onClick={() => {
            setInstalling(true)
            void run(
              async () => {
                const ok = await api.installPerAppDriver()
                setReady(ok)
                if (!ok) throw new Error(t('The driver is not installed. Try again, or see Logs.'))
                return ok
              },
              () => t('Per-App driver installed. It is used from the next connection.')
            ).finally(() => setInstalling(false))
          }}
        >
          {installing ? <LoaderCircle className="animate-spin" /> : <Download />}
          {installing ? t('Installing…') : t('Install driver')}
        </Button>
      </AlertDescription>
    </Alert>
  )
}

/** Sites every app reaches through the VPN, e.g. youtube.com, even apps that aren't listed. */
function SitesCard({ sites, run }: { sites: string[]; run: PageProps['run'] }) {
  const [text, setText] = useState('')
  const [error, setError] = useState('')
  const add = () => {
    const site = normalizeSite(text)
    if (!site) return setError(t('Type a site address, like youtube.com'))
    if (sites.includes(site)) return setError(t('{site} is already on the list', { site }))
    setText('')
    setError('')
    void run(() => api.setVpnSites([...sites, site]), () => t('{site} goes through the VPN', { site }))
  }
  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('Sites on the VPN')}</CardTitle>
        <CardDescription>{t('Every app opens these sites through the VPN, even apps not on the list above. Subdomains are included.')}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <form
          className="flex items-start gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            add()
          }}
        >
          <div className="flex-1">
            <Input
              dir="ltr"
              placeholder="youtube.com"
              value={text}
              aria-invalid={!!error}
              onChange={(e) => {
                setText(e.target.value)
                setError('')
              }}
            />
            {error && <p className="text-destructive mt-1.5 text-xs">{error}</p>}
          </div>
          <Button type="submit" disabled={!text.trim()}>
            <Plus />
            {t('Add site')}
          </Button>
        </form>
        {!sites.length && <p className="text-muted-foreground text-sm">{t('No sites yet. Only the apps above use the VPN.')}</p>}
        <div className="flex flex-col gap-1">
          {sites.map((site) => {
            const extra = SITE_COMPANIONS[site]
            return (
              <div key={site} className="hover:bg-muted/30 flex items-center gap-3 rounded-lg px-3 py-2 transition-colors">
                <span className="bg-primary/15 text-brand grid size-8 shrink-0 place-items-center rounded-md">
                  <Globe className="size-4" />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-medium" dir="ltr">
                    {site}
                  </div>
                  {extra && (
                    <div className="text-muted-foreground truncate text-xs" title={extra.join(', ')}>
                      {t('Also covers')} <span dir="ltr">{extra.join(', ')}</span>
                    </div>
                  )}
                </div>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button variant="ghost" size="icon-sm" className="text-muted-foreground hover:text-destructive" onClick={() => run(() => api.setVpnSites(sites.filter((s) => s !== site)))}>
                      <Trash2 />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent>{t('Remove (the site uses your normal internet again)')}</TooltipContent>
                </Tooltip>
              </div>
            )
          })}
        </div>
        {sites.length > 0 && <p className="text-muted-foreground text-xs">{t('If a site still opens without the VPN, close its tab and open it again.')}</p>}
      </CardContent>
    </Card>
  )
}

function RuleRow({ rule: r, run }: { rule: AppRule; run: PageProps['run'] }) {
  return (
    <div className={cn('hover:bg-muted/30 flex items-center gap-3 rounded-lg border border-transparent px-3 py-2 transition-colors', !r.enabled && 'opacity-55')}>
      <Tooltip>
        <TooltipTrigger asChild>
          <span>
            <Switch checked={r.enabled} onCheckedChange={(v) => run(() => api.saveAppRule({ ...r, enabled: v }))} />
          </span>
        </TooltipTrigger>
        <TooltipContent>{r.enabled ? t('Rule on') : t('Rule off (app left alone)')}</TooltipContent>
      </Tooltip>
      <AppIcon src={r.icon} />
      <div className="min-w-0 flex-1">
        <div className="truncate text-sm font-medium">{r.name}</div>
        <div className="text-muted-foreground truncate text-xs" title={r.path}>
          {r.path}
        </div>
      </div>
      <ToggleGroup type="single" value={r.action} onValueChange={(v) => v && run(() => api.saveAppRule({ ...r, action: v as AppAction }))} disabled={!r.enabled}>
        {/* No Tooltip wrapper here: its trigger sets data-state and would hide the selected state. */}
        {ACTIONS.map(({ id, label, icon: Icon, tip, on }) => (
          <ToggleGroupItem key={id} value={id} title={t(tip)} className={cn('h-7 px-2.5 text-xs', on)}>
            <Icon className="size-3.5" />
            {t(label)}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button variant="ghost" size="icon-sm" className="text-muted-foreground hover:text-destructive" onClick={() => run(() => api.removeAppRule(r.id))}>
            <Trash2 />
          </Button>
        </TooltipTrigger>
        <TooltipContent>{t('Remove (the app is left alone again)')}</TooltipContent>
      </Tooltip>
    </div>
  )
}

function AppPicker({
  open,
  onOpenChange,
  existing,
  onAdd,
  run
}: {
  open: boolean
  onOpenChange: (v: boolean) => void
  existing: AppRule[]
  onAdd: (p: RunningProcess) => void
  run: PageProps['run']
}) {
  const [list, setList] = useState<RunningProcess[]>()
  const [search, setSearch] = useState('')
  const taken = new Set(existing.map((r) => r.path.toLowerCase()))
  const q = search.trim().toLowerCase()
  const shown = (list || []).filter((p) => !taken.has(p.path.toLowerCase()) && (p.name + p.path).toLowerCase().includes(q))

  // Load the list every time the dialog opens. Radix only calls onOpenChange when the
  // dialog closes itself, not when the page opens it, so this can't live there.
  useEffect(() => {
    if (!open) return
    setList(undefined)
    setSearch('')
    void run(async () => {
      // On failure show the empty state (and the error toast) instead of spinning forever.
      setList(await api.listProcesses().catch((e) => {
        setList([])
        throw e
      }))
    })
  }, [open])

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{LINUX ? t('Add an app') : t('Add a running app')}</DialogTitle>
          <DialogDescription>{LINUX ? t('Start the app first if it isn\'t listed, or use “Browse files”.') : t('Start the app first if it isn\'t listed, or use “Browse .exe”.')}</DialogDescription>
        </DialogHeader>
        <div className="relative">
          <Search className="text-muted-foreground absolute top-1/2 start-3 size-4 -translate-y-1/2" />
          <Input className="ps-9" placeholder={t('Search apps')} value={search} onChange={(e) => setSearch(e.target.value)} autoFocus />
        </div>
        <ScrollArea className="h-80 rounded-lg border">
          <div className="flex flex-col p-1.5">
            {!list && (
              <div className="text-muted-foreground flex items-center justify-center gap-2 py-16 text-sm">
                <LoaderCircle className="size-4 animate-spin" />
                {t('Looking for running apps…')}
              </div>
            )}
            {list && !shown.length && <p className="text-muted-foreground py-16 text-center text-sm">{t('No other apps found.')}</p>}
            {shown.map((p) => (
              <button key={p.path} onClick={() => onAdd(p)} className="hover:bg-accent group flex cursor-pointer items-center gap-3 rounded-md px-2.5 py-2 text-start">
                <AppIcon src={p.icon} />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-medium">{p.name}</div>
                  <div className="text-muted-foreground truncate text-xs">{p.path}</div>
                </div>
                <Plus className="text-muted-foreground group-hover:text-brand size-4" />
              </button>
            ))}
          </div>
        </ScrollArea>
      </DialogContent>
    </Dialog>
  )
}
