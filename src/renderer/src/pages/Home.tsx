import { useEffect, useId, useState, type ReactNode } from 'react'
import { AppWindow, ArrowRight, ArrowDown, ArrowUp, Copy, Globe, LifeBuoy, MonitorCog, MonitorSmartphone, Plug, Plus, Power, RefreshCw, ShieldAlert, ShieldCheck, SlidersHorizontal, Sparkles, Split, TriangleAlert, Wifi, X, Zap } from 'lucide-react'
import { AUTO_SERVER, HEALTH_INTERVAL_MS, usesTun, warpFullSpeedRegion, type AppRule, type AppState, type ConnectionMode, type CoreStatus, type HealthCheck, type ServerProfile, type TrafficStats, type WarpFirefox } from '../../../shared/types'
import { api, connectionSummary, type PageProps } from '../App'
import { ago, bytes, duration, speed } from '../format'
import { cn } from '@/lib/utils'
import { t } from '@/i18n'
import { ConnectButton } from '@/components/ConnectButton'
import { AppsTable, busiestApps } from '@/components/AppsTable'
import { AppIcon, FirefoxMark, countryName, Flag, LatencyPill, RoundFlag, StatusDot, WarpMark, warpLocation } from '@/components/common'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/misc'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectSeparator, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { AdvancedPath, leaveAdvanced, quiet } from '@/components/Advanced'
import { COLOR, hasPlaces, HopPlace, HopsLabel, IconTile, PathDiagram, PlaceSelect, warpPlaces, WayIcon } from '@/components/Ways'
import { EMERGENCY_COLOR, EmergencyTries, startEmergency } from '@/components/OwnWays'
import { FREE_KINDS, isOwnKind, OWN_KINDS, WAY_NAMES, type FreeKind, type Hop } from '../../../shared/ways'

const LINUX = window.bridge.platform === 'linux'

const MODES: {
  id: ConnectionMode
  label: string
  icon: typeof Split
  help: string
}[] = [
  {
    id: 'per-app',
    label: 'Per-App',
    icon: Split,
    help: 'Only the apps you pick on the Apps page use the VPN. Everything else uses your normal internet.'
  },
  {
    id: 'tun',
    label: 'Full VPN',
    icon: Globe,
    help: 'Every app uses the VPN, except apps you set to Direct, Other VPN or Block.'
  },
  {
    id: 'system-proxy',
    label: 'System Proxy',
    icon: MonitorCog,
    help: LINUX
      ? "Sets your desktop's proxy; browsers and apps that respect it use the VPN. No permission needed."
      : 'Sets the Windows proxy; browsers and apps that respect it use the VPN. No admin rights needed.'
  },
  {
    id: 'proxy-only',
    label: 'Proxy only',
    icon: Plug,
    help: LINUX
      ? 'Only runs a local SOCKS5 / HTTP proxy. Nothing on the system changes; point apps at it yourself. No permission needed.'
      : 'Only runs a local SOCKS5 / HTTP proxy. Nothing on the system changes; point apps at it yourself. No admin rights needed.'
  }
]

/** Steps that have a sentence of their own. */
const SAID_WHOLE = { 'Connecting WARP through Firefox VPN': 1, 'Connecting Psiphon through Firefox VPN': 1 }

/** The tunnels traffic is in, outer first. */
function tunnelsOf(status: CoreStatus, { servers, selectedServerId }: AppState): Hop[] {
  if (status.hops) return status.hops
  if (status.warpFirefox === 'all') return [{ kind: 'firefox' }, { kind: 'warp' }]
  if (status.firefoxPsiphon === 'on') return [{ kind: 'firefox' }, { kind: 'psiphon' }]
  // Off: the one it would use.
  const id = status.state === 'running' || status.state === 'starting' ? status.serverId : selectedServerId
  const server = servers.find((s) => s.id === id)
  if (server?.way) return server.way.hops
  return [status.warp || server?.engine === 'aether' ? { kind: 'warp' } : server?.firefox ? { kind: 'firefox' } : { kind: 'server', serverId: id }]
}

/** A connecting step from the core (English, sometimes with a number or a method name in it), translated. */
function progressText(text: string): string {
  const trying = text.match(/^Finding a way through your network \(trying (\d+) at once\)$/)
  if (trying) return t('Finding a way through your network (trying {n} at once)', { n: trying[1] })
  const every = text.match(/^Trying every way: (.+)$/)
  if (every) return t('Trying every way: {name}', { name: t(every[1]) })
  const own = OWN_KINDS.find((k) => text === `Connecting to ${WAY_NAMES[k]}`)
  if (own) return t('Connecting to {name}', { name: t(WAY_NAMES[own]) })
  const tor = text.match(/^Connecting to Tor \((\d+)%\)$/)
  if (tor) return t('Connecting to Tor ({n}%)', { n: tor[1] })
  const signIn = text.match(/^Signing in to (.+) through Tor$/)
  if (signIn) return t('Signing in to {name} through Tor', { name: signIn[1] })
  const auto = text.match(/^Auto: trying (.+)$/)
  if (auto) return t('Auto: trying {name}', { name: t(auto[1]) })
  const opening = text.match(/^Opening (.+) for your config$/)
  if (opening) return t('Opening {name} for your config', { name: opening[1] === 'Auto connection' ? t('Auto connection') : t(opening[1]) })
  const yours = text.match(/^Connecting your config through (.+)$/)
  if (yours) return t('Connecting your config through {name}', { name: t(yours[1]) })
  const moved = text.match(/^Switching the relay: connecting (.+) through (.+)$/)
  if (moved) return t('No answer; trying {inner} through {outer}', { inner: moved[1], outer: moved[2] })
  const inside = text.match(/^Connecting (.+) through ([^ ]+(?: VPN)?)$/)
  if (inside && !(text in SAID_WHOLE)) return t('Connecting {inner} through {outer}', { inner: inside[1], outer: inside[2] })
  const to = text.match(/^Connecting to (Psiphon|Opera|VeePN|1VPN|VPN Gate|Tor|WARP)$/)
  if (to) return t('Connecting to {name}', { name: to[1] })
  const fullSpeed = text.match(/^Connecting with an exit in ([A-Z]{2}) at full speed$/)
  if (fullSpeed) return t('Connecting with an exit in {country} at full speed', { country: countryName(fullSpeed[1]) })
  const method = text.match(/^Connecting with (.+)$/)
  if (method) return t('Connecting with {method}', { method: t(method[1]) })
  const via = text.match(/^Starting Psiphon in ([A-Z]{2}) for the handshake \(up to three minutes\)$/)
  if (via) return t('Starting Psiphon in {country} for the handshake (up to three minutes)', { country: countryName(via[1]) })
  return t(text)
}

/** How many apps the Dashboard lists; the Logs page has them all. */
const TOP_APPS = 5

/** How long the last connects to each server took, in ms, the newest last, kept in this window's storage. */
const CONNECT_TIMES = 'bridge.connectTimes'
function connectTimes(): Record<string, number[]> {
  try {
    return JSON.parse(localStorage.getItem(CONNECT_TIMES) ?? '{}') as Record<string, number[]>
  } catch {
    return {}
  }
}
/** What connecting to this server usually takes, in whole seconds: the middle of the last five. */
function usualConnect(id: string | undefined): number | undefined {
  const times = id ? connectTimes()[id] : undefined
  if (!times?.length) return undefined
  const sorted = [...times].sort((a, b) => a - b)
  return Math.max(1, Math.round(sorted[Math.floor(sorted.length / 2)] / 1000))
}

export function Home({ state, status, stats, run, go }: PageProps) {
  const [admin, setAdmin] = useState(true)
  // On Linux connecting gets the permission too, without a restart.
  useEffect(() => {
    void api.isAdmin().then(setAdmin)
  }, [status.state])
  const [proxySupported, setProxySupported] = useState(true)
  useEffect(() => {
    void api.systemProxySupported().then(setProxySupported)
  }, [])
  // Each connect's time is kept, so the next one can say how long it usually takes and doesn't look stuck.
  useEffect(() => {
    const { serverId, connectingAt, startedAt } = status
    if (status.state !== 'running' || !serverId || !connectingAt || !startedAt || startedAt <= connectingAt) return
    const all = connectTimes()
    all[serverId] = [...(all[serverId] ?? []), startedAt - connectingAt].slice(-5)
    localStorage.setItem(CONNECT_TIMES, JSON.stringify(all))
  }, [status.state, status.startedAt])
  const usual = usualConnect(status.serverId)

  const running = status.state === 'running'
  const busy = status.state === 'starting' || status.state === 'stopping'
  const mode = MODES.find((m) => m.id === state.settings.mode)!
  const server = state.servers.find((s) => s.id === state.selectedServerId)
  // Connected: what the connection itself says. Otherwise the server it would use.
  const viaWarp = status.state === 'running' ? !!status.warp : state.servers.find((s) => s.id === (status.serverId ?? state.selectedServerId))?.engine === 'aether'
  const needsAdmin = usesTun(state.settings.mode) && !admin
  const proxyAddress = `127.0.0.1:${status.proxyPort ?? state.settings.mixedPort}`
  const summary = connectionSummary(status)

  return (
    <>
      <div className="flex flex-col gap-4">
        {needsAdmin && (
          <Alert variant="primary">
            <ShieldAlert />
            <AlertTitle>{t(LINUX ? '{mode} needs your permission once' : '{mode} needs administrator rights', { mode: t(mode.label) })}</AlertTitle>
            <AlertDescription>
              <div className="flex w-full flex-wrap items-center justify-between gap-3">
                <span>
                  {LINUX
                    ? t('Bridge creates a network adapter in this mode, so your system asks for your password, only this time. System Proxy and Proxy only need none.')
                    : t('Bridge creates a network adapter in this mode. Restart Bridge as administrator, or switch to System Proxy / Proxy only.')}
                </span>
                <Button size="sm" onClick={() => run(() => api.relaunchAsAdmin().finally(() => void api.isAdmin().then(setAdmin)))}>
                  {LINUX ? t('Allow') : t('Restart as admin')}
                </Button>
              </div>
            </AlertDescription>
          </Alert>
        )}

        {/* Connection hero, no box: the big power button with the status and key numbers under it
            on the left, the controls on the right. Columns follow the space the page really has (a
            container query), not the window size, and stack when it gets narrow. */}
        <section className="@container">
          <div className="grid gap-x-4 gap-y-6 @min-[640px]:grid-cols-2">
            <div className="flex min-w-0 flex-col items-center gap-4 text-center">
              <ConnectButton
                look={state.settings.buttonStyle}
                state={running ? 'on' : busy ? 'busy' : 'off'}
                label={running ? t('Disconnect') : status.state === 'starting' ? t('Cancel') : status.state === 'stopping' ? t('Stopping…') : t('Connect')}
                // While connecting, pressing it again cancels.
                disabled={status.state === 'stopping' || (!running && !busy && (!server || (needsAdmin && !LINUX)))}
                onClick={() => run(() => (running || status.state === 'starting' ? api.disconnect() : api.connect()))}
              />
              <div className="flex w-full min-w-0 flex-1 flex-col items-center gap-4">
                <div>
                  {/* One line, the dot beside the words: longer labels ("Server not responding") get a smaller size instead of wrapping. */}
                  <div className="flex items-center justify-center gap-2.5 whitespace-nowrap">
                    <StatusDot tone={summary.tone} pulse={busy} />
                    <span className={cn('font-semibold tracking-[-0.025em]', summary.label.length > 14 ? 'text-2xl' : 'text-3xl')}>{summary.label}</span>
                  </div>
                  <div className="text-muted-foreground mt-1.5 max-w-xs text-sm text-balance">
                    {running && status.startedAt ? (
                      <span className="tabular"><Since from={status.startedAt} text="Connected for {time}" /></span>
                    ) : status.state === 'starting' ? (
                      // What connecting is doing now, and for how long: a WARP connect can take a while.
                      <span>
                        {status.progress ? progressText(status.progress) : t('Connecting')}
                        {status.connectingAt && <span className="tabular text-muted-foreground/70"> · <Since from={status.connectingAt} seconds /> s</span>}
                        {usual !== undefined && usual >= 3 && <span className="text-muted-foreground/70"> · {t('usually about {n} s', { n: usual })}</span>}
                      </span>
                    ) : (
                      <span>{server ? t('Press the button to connect') : t('Choose a server')}</span>
                    )}
                  </div>
                  {status.state === 'stopped' && state.settings.cutoffWays && server?.protocol !== 'emergency' && !needsAdmin && (
                    <Button variant="ghost" size="sm" className="text-muted-foreground mt-3" onClick={() => run(startEmergency)}>
                      <LifeBuoy style={{ color: EMERGENCY_COLOR }} />
                      {t('Nothing connects? Try every way')}
                    </Button>
                  )}
                </div>
              </div>
            </div>

            {/* Controls: one column, each with a small label, read top to bottom. */}
            <div className="flex w-full min-w-0 flex-col gap-6 text-start @max-[639px]:order-1">
              <ControlSection label={t('Mode')}>
                <ToggleGroup
                  type="single"
                  value={mode.id}
                  onValueChange={(v) => v && run(() => api.updateSettings({ mode: v as ConnectionMode }))}
                  className="grid w-full grid-cols-2 gap-1 p-1"
                >
                  {MODES.filter((m) => m.id !== 'system-proxy' || proxySupported || mode.id === m.id).map(({ id, label, icon: Icon }) => (
                    <ToggleGroupItem key={id} value={id} className="h-9 w-full">
                      <Icon />
                      {t(label)}
                    </ToggleGroupItem>
                  ))}
                </ToggleGroup>
                <p className="text-muted-foreground mt-2 text-xs leading-relaxed">{t(mode.help)}</p>
              </ControlSection>

              <ControlSection
                label={t('Server')}
                action={
                  <button className="text-muted-foreground hover:text-brand cursor-pointer text-xs font-medium" onClick={() => go('servers')}>
                    {t('Manage servers →')}
                  </button>
                }
              >
                <ServerPicker
                  cutoffWays={state.settings.cutoffWays}
                  servers={state.servers}
                  pinging={state.pinging}
                  subscriptions={state.subscriptions}
                  auto={state.settings.autoServer}
                  selectedId={state.selectedServerId}
                  psiphon={state.settings.warpPsiphon}
                  onChange={(id) =>
                    run(async () => {
                      if (!id.startsWith(NOT_ADDED)) return api.selectServer(id)
                      const kind = id.slice(NOT_ADDED.length)
                      if (kind === 'warp') return api.addWarpServer()
                      if (kind === 'emergency') return api.useEmergency()
                      if (kind === 'autofree') return api.useAutoFree()
                      // Proton VPN needs the user's own account first; its window on the Free page signs in.
                      if (kind === 'proton') return (await api.protonInfo()).user ? api.useFreeWay('proton') : go('free', 'proton')
                      if (kind !== 'firefox') return api.useFreeWay(kind as FreeKind)
                      // It needs a Mozilla account first; its card asks for one.
                      await api.addFirefoxServer()
                      go('free', 'firefox')
                    })
                  }
                />
              </ControlSection>
            </div>

            {/* As tall as each other, with their lines meeting. */}
            <ExitCard status={status} viaWarp={viaWarp} warpCode={warpLocation(state.settings.warpPsiphon)} down={stats?.downSpeed} up={stats?.upSpeed} />
            <div className="bg-card/60 grid min-w-0 grid-cols-1 auto-rows-fr divide-y rounded-xl border shadow-[inset_0_1px_0_oklch(1_0_0/4%)] @max-[639px]:order-2">
              {state.settings.mode === 'per-app' && <VpnAppsRow rules={state.appRules} onAdd={() => go('apps')} />}
              <ProxyRow address={proxyAddress} run={run} />
              {running && status.lan?.addresses[0] && <ProxyRow lan address={`${status.lan.addresses[0]}:${status.lan.port}`} run={run} />}
            </div>
          </div>
        </section>

        {status.state === 'stopped' && status.error && <ConnectError error={status.error} firefox={state.servers.some((s) => s.firefox)} onRetry={() => run(() => api.connect())} onEmergency={server?.protocol === 'emergency' ? undefined : () => run(startEmergency)} onLogs={() => go('logs')} onNames={() => go('tools')} />}

        {state.servers.length > 0 && <ConnectionPanel state={state} status={status} run={run} />}

        {running && status.otherTunnels?.length ? (
          <OtherTunnelsAlert
            tunnels={status.otherTunnels}
            compatible={state.settings.dnsMode === 'real' && !state.settings.strictRoute}
            onCompatible={() => void run(() => api.updateSettings({ dnsMode: 'real', strictRoute: false }), () => t('Settings saved'))}
          />
        ) : null}

        <HealthCard status={status} run={run} />

        <Card>
          <CardHeader>
            <CardTitle>{t('Apps using the network')}</CardTitle>
            <CardDescription>{t('The busiest ones since you connected, and where their traffic went.')}</CardDescription>
            {(stats?.apps.length ?? 0) > TOP_APPS && (
              <CardAction>
                <Button variant="ghost" size="sm" onClick={() => go('logs', 'apps')}>
                  {t('All {n} apps', { n: stats!.apps.length })}
                  <ArrowRight />
                </Button>
              </CardAction>
            )}
          </CardHeader>
          <CardContent className="px-0">
            <AppsTable apps={stats ? busiestApps(stats.apps).slice(0, TOP_APPS) : undefined} rules={state.appRules} running={running} />
          </CardContent>
        </Card>
      </div>
    </>
  )
}

/** Where traffic exits and how fast it moves, as one panel under the connect button. */
function ExitCard({ status, viaWarp, warpCode, down, up }: { status: CoreStatus; viaWarp: boolean; warpCode?: string; down?: number; up?: number }) {
  const on = status.state === 'running'
  const exit = on ? status.exit : undefined
  return (
    <div className="bg-card/60 flex min-w-0 flex-col overflow-hidden rounded-xl border text-start text-sm shadow-[inset_0_1px_0_oklch(1_0_0/4%)]">
      <div className="flex min-h-15 min-w-0 flex-1 items-center gap-3 px-3.5">
        {on && (exit || viaWarp) ? (
          <>
            {/* WARP: the real exit's flag once known, the chosen location until then. */}
            {viaWarp ? <WarpMark large code={exit?.countryCode ?? warpCode} /> : <Flag code={exit?.countryCode} className="h-4 w-6 shrink-0" />}
            <div className="min-w-0 flex-1 leading-tight">
              <div className="truncate font-medium">{viaWarp ? t('Cloudflare WARP') : countryName(exit!.countryCode)}</div>
              <div className="text-muted-foreground truncate text-xs">
                {exit ? (viaWarp ? t('Exit in {country}', { country: countryName(exit.countryCode) }) : (exit.city ?? t('Exit location'))) : t('Finding where your traffic exits…')}
              </div>
            </div>
            {exit && <span className="text-muted-foreground font-mono text-xs">{exit.ip}</span>}
          </>
        ) : (
          <>
            <Globe className={cn('text-muted-foreground mx-0.5 size-5', on && 'animate-pulse')} />
            <span className="text-muted-foreground">{on ? t('Finding where your traffic exits…') : status.state === 'starting' ? t('Connecting') : t('Not connected')}</span>
          </>
        )}
      </div>
      {(status.warpFirefox || status.firefoxPsiphon) && <FirefoxLine use={status.warpFirefox ?? 'all'} psiphon={status.firefoxPsiphon} />}
      <div className="grid min-h-15 flex-1 grid-cols-2 border-t">
        <div className="flex items-center gap-3 px-3.5">
          <ArrowDown className="text-brand size-4" />
          <div className="leading-tight">
            <div className="tabular font-medium">{on && down !== undefined ? speed(down) : '-'}</div>
            <div className="text-muted-foreground text-xs">{t('Download')}</div>
          </div>
        </div>
        <div className="flex items-center gap-3 border-s px-3.5">
          <ArrowUp className="text-muted-foreground size-4" />
          <div className="leading-tight">
            <div className="tabular font-medium">{on && up !== undefined ? speed(up) : '-'}</div>
            <div className="text-muted-foreground text-xs">{t('Upload')}</div>
          </div>
        </div>
      </div>
    </div>
  )
}

/**
 * Where the server in use leaves from, as a choice right in the drawing, without professional mode: a
 * free way's location, Firefox VPN's country, Free WARP's. Undefined for servers that leave from one place,
 * and while Bridge picks the server itself.
 */
function exitChoice(state: AppState, status: CoreStatus, run: PageProps['run']): ReactNode {
  const { servers, settings } = state
  if (settings.autoServer) return undefined
  const s = servers.find((x) => x.id === state.selectedServerId)
  if (!s) return undefined
  // Connected: where it really leaves, whatever was asked for.
  const exit = status.state === 'running' && status.serverId === s.id ? status.exit?.countryCode : undefined
  const shown = exit ? countryName(exit) : undefined
  if (s.way) {
    const { hops, relay } = s.way
    const last = hops[hops.length - 1]
    if (!last || !hasPlaces(last.kind)) return undefined
    const moved = (location: string): Hop[] => [...hops.slice(0, -1), { ...last, location: location || undefined }]
    const apply = (location: string) =>
      s.protocol !== 'chain' && hops.length === 1 && (FREE_KINDS as readonly string[]).includes(last.kind)
        ? api.useFreeWay(last.kind as FreeKind, location || undefined, relay)
        : hops.length > 1
          ? api.useAdvanced(moved(location))
          : api.useAdvanced(moved(location), relay)
    return <HopPlace key={last.kind} className={quiet} shown={shown} hop={last} onChange={(location) => void run(() => apply(location))} />
  }
  if (s.firefox) return <HopPlace key="firefox" className={quiet} shown={shown} hop={{ kind: 'firefox', location: s.firefox.location }} onChange={(location) => void run(() => api.setFirefoxLocation(location))} />
  if (s.engine === 'aether') {
    const value = settings.warpPsiphon ?? ''
    return <PlaceSelect className={quiet} plain shown={shown} groups={warpPlaces(servers.some((x) => x.firefox), value)} value={value} onChange={(v) => void run(() => api.updateSettings({ warpPsiphon: v }))} />
  }
  return undefined
}

/**
 * The way the connection takes, drawn across the page. While connecting that is the way being tried, which
 * changes as Bridge moves from relay to relay. In professional mode each part of it can be changed right
 * here; choosing one makes the advanced connection the server in use.
 */
function ConnectionPanel({ state, status, run }: { state: AppState; status: CoreStatus; run: PageProps['run'] }) {
  const { servers, settings } = state
  const [pro, setPro] = useState(false)
  const picked = settings.autoServer ? undefined : servers.find((s) => s.id === state.selectedServerId)?.protocol
  const advanced = picked === 'chain'
  // Emergency mode and the ways the user set up have no parts to choose.
  const whole = picked === 'emergency' || (!!picked && isOwnKind(picked))
  const editing = !whole && (pro || advanced)
  const on = status.state === 'running'
  const perApp = settings.mode === 'per-app'
  return (
    <div className="bg-card rounded-xl border p-5 text-start shadow-[inset_0_1px_0_oklch(1_0_0/4%)]">
      <div className="mb-4 flex items-center justify-between gap-4">
        <span className="font-semibold tracking-[-0.01em]">{t('Connection path')}</span>
        <label className={cn('text-muted-foreground flex cursor-pointer items-center gap-2.5 text-xs', whole && 'hidden')} title={t('Change each part of the way right here')}>
          {t('Professional')}
          <Switch
            checked={editing}
            onCheckedChange={(v) => {
              setPro(v)
              if (!v && advanced) void run(() => leaveAdvanced(state))
            }}
          />
        </label>
      </div>
      {editing ? (
        <AdvancedPath state={state} status={status} run={run} />
      ) : (
        <PathDiagram
          hops={tunnelsOf(status, state)}
          servers={servers}
          state={on ? 'on' : status.state === 'starting' ? 'connecting' : 'idle'}
          exit={on ? status.exit?.countryCode : undefined}
          ping={on ? status.health?.server : undefined}
          place={exitChoice(state, status, run)}
          direct={(() => {
            // The countries whose sites skip the VPN (Settings → Routing), each shown by its flag.
            const countries = [settings.bypassIran && 'IR', settings.bypassRussia && 'RU', settings.bypassChina && 'CN'].filter((c): c is string => !!c)
            if (!perApp && !countries.length) return undefined
            const onlyIran = countries.length === 1 && countries[0] === 'IR'
            const text = !countries.length
              ? t('Other apps: directly')
              : onlyIran
                ? perApp
                  ? t('Other apps and Iranian sites: directly')
                  : t('Iranian sites go directly')
                : perApp
                  ? t('Other apps and these countries\' sites: directly')
                  : t('These countries\' sites go directly')
            return (
              <>
                {countries.map((c) => (
                  <RoundFlag key={c} code={c} className="size-4" />
                ))}
                {text}
              </>
            )
          })()}
        />
      )}
      {picked === 'emergency' && <EmergencyTries status={status} className="mt-5 justify-center border-t pt-4" />}
    </div>
  )
}

/** WARP or Psiphon goes through Firefox VPN; with all of it inside, also what is left of the Mozilla account's monthly data. */
function FirefoxLine({ use, psiphon }: { use: WarpFirefox; psiphon?: CoreStatus['firefoxPsiphon'] }) {
  const [left, setLeft] = useState<string>()
  useEffect(() => {
    if (use !== 'all') return
    let gone = false
    const load = () =>
      api.firefoxInfo().then(
        ({ accounts }) => {
          const a = accounts.find((x) => x.active) ?? accounts[0]
          if (!gone && a) setLeft(a.unlimited || a.remainingBytes === undefined ? undefined : a.limitBytes ? `${bytes(a.remainingBytes)} / ${bytes(a.limitBytes)}` : bytes(a.remainingBytes))
        },
        () => undefined
      )
    void load()
    const timer = setInterval(load, 30_000)
    return () => {
      gone = true
      clearInterval(timer)
    }
  }, [use])
  return (
    <div className="flex items-center gap-2.5 border-t px-3.5 py-2.5">
      <FirefoxMark />
      <div className="min-w-0 flex-1 text-xs leading-snug">
        <div className="font-medium">{psiphon === 'on' ? t('Psiphon inside Firefox VPN') : psiphon ? t("Psiphon didn't connect; Firefox VPN alone") : use === 'all' ? t('All of it through Firefox VPN') : t('Started through Firefox VPN')}</div>
        <div className="text-muted-foreground">{use === 'start' ? t("Runs on your own internet; hardly uses your Mozilla account's data") : left ? t('Monthly data left: {left}', { left }) : t("Uses your Mozilla account's monthly data")}</div>
      </div>
    </div>
  )
}

/** Why the last connect failed, until the next try. */
/** A connecting error from the core, translated; some carry a way's name. */
function errorText(error: string): string {
  const through = error.match(/^(.+) didn't connect, so your configs couldn't go through it\. Pick another way, or Straight\.$/)
  if (through) return t("{name} didn't connect, so your configs couldn't go through it. Pick another way, or Straight.", { name: t(through[1]) })
  const none = error.match(/^None of the free ways connected \((.+)\)$/)
  if (none) return t('None of the free ways connected ({names})', { names: none[1].split(', ').map((n) => t(n)).join(t(', ')) })
  return t(error)
}

function ConnectError({ error, firefox, onRetry, onEmergency, onLogs, onNames }: { error: string; firefox: boolean; onRetry: () => void; /** Missing while emergency mode is what failed. */ onEmergency?: () => void; onLogs: () => void; onNames: () => void }) {
  // No way through for Free WARP: Bridge runs the SNI finder by itself (see warpFailed in index.ts).
  const noWay = error.startsWith('Free WARP could not connect on this network.')
  return (
    <Alert variant="destructive">
      <TriangleAlert />
      <AlertTitle>{t('Couldn\'t connect')}</AlertTitle>
      <AlertDescription>
        <p className="line-clamp-3">{errorText(error)}</p>
        {noWay && <p className="mt-1">{t('Bridge is now looking for server names that get through on your network, and connects again when it finds one.')}</p>}
        {noWay && <p className="mt-1">{firefox ? t('Or pick Firefox VPN under Location on the Free WARP card.') : t('Or add Firefox VPN on the Free page and sign in, then pick it under Location in Free WARP.')}</p>}
        <div className="mt-2 flex flex-wrap gap-2">
          <Button size="sm" onClick={onRetry}>
            {t('Try again')}
          </Button>
          {onEmergency && (
            <Button size="sm" variant="outline" onClick={onEmergency}>
              <LifeBuoy />
              {t('Try every way')}
            </Button>
          )}
          {noWay && (
            <Button size="sm" variant="outline" onClick={onNames}>
              {t('SNI finder')}
            </Button>
          )}
          <Button size="sm" variant="outline" onClick={onLogs}>
            {t('Open logs')}
          </Button>
        </div>
      </AlertDescription>
    </Alert>
  )
}

const DISMISSED_TUNNELS_KEY = 'bridge.dismissedTunnels'

/**
 * The "another VPN is active" note. Closing it hides it until a different set of tools is active,
 * or until Bridge's settings stop being the compatible ones, which it then offers to bring back.
 */
function OtherTunnelsAlert({ tunnels, compatible, onCompatible }: { tunnels: string[]; compatible: boolean; onCompatible: () => void }) {
  const key = tunnels.join(', ')
  const closedAs = compatible ? key : `${key} | not compatible`
  const [closed, setClosed] = useState(() => {
    try {
      return localStorage.getItem(DISMISSED_TUNNELS_KEY)
    } catch {
      return null
    }
  })
  if (closed === closedAs) return null
  const close = () => {
    setClosed(closedAs)
    try {
      localStorage.setItem(DISMISSED_TUNNELS_KEY, closedAs)
    } catch {
      // Hidden for now; it comes back next time.
    }
  }
  return (
    <Alert variant="warning" className="pe-10">
      <TriangleAlert />
      <AlertTitle>{t('Another VPN or game tool is active')}</AlertTitle>
      <AlertDescription>
        {t('{tools}. Bridge keeps its own traffic on your real adapter. Set apps that tool should carry (e.g. Discord for EZConnect) to “Other VPN” on the Apps page.', { tools: key })}
        {!compatible && (
          <div className="mt-2 flex flex-wrap items-center gap-3">
            <span>{t('Bridge\'s defaults can break tools like this. If it misbehaves, switch to the compatible settings; Bridge reconnects.')}</span>
            <Button variant="outline" size="sm" onClick={onCompatible}>
              {t('Use compatible settings')}
            </Button>
          </div>
        )}
      </AlertDescription>
      <button
        onClick={close}
        aria-label={t('Close')}
        className="text-muted-foreground hover:text-foreground hover:bg-accent absolute top-2.5 end-2.5 flex size-6 cursor-pointer items-center justify-center rounded-md transition-colors"
      >
        <X className="size-4" />
      </button>
    </Alert>
  )
}

function ControlSection({ label, action, children }: { label: string; action?: ReactNode; children: ReactNode }) {
  return (
    <div>
      <div className="mb-2 flex items-center justify-between">
        <span className="text-muted-foreground text-xs font-medium">{label}</span>
        {action}
      </div>
      {children}
    </div>
  )
}

/** Where apps that take a proxy can be pointed. */
/** `lan`: the one other devices use. */
function ProxyRow({ address, lan, run }: { address: string; lan?: boolean; run: PageProps['run'] }) {
  return (
    <div className="flex min-h-15 items-center gap-3 px-3.5">
      <span className="bg-muted text-muted-foreground grid size-8 shrink-0 place-items-center rounded-full">
        {lan ? <MonitorSmartphone className="size-4" /> : <Plug className="size-4" />}
      </span>
      <div className="min-w-0 flex-1">
        <div className="truncate text-sm font-medium">{lan ? t('For other devices on your network') : t('Local SOCKS5 / HTTP proxy')}</div>
        <div dir="ltr" className="text-muted-foreground truncate font-mono text-xs rtl:text-right">
          {address}
        </div>
      </div>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button variant="ghost" size="icon-sm" aria-label={t('Copy address')} onClick={() => run(() => navigator.clipboard.writeText(address), () => t('Copied {text}', { text: address }))}>
            <Copy />
          </Button>
        </TooltipTrigger>
        <TooltipContent>{t('Copy address')}</TooltipContent>
      </Tooltip>
    </div>
  )
}

/** A program's name as people know it. */
const appName = (a: AppRule) => a.name.replace(/\.exe$/i, '')

/** The apps that use the VPN in Per-App mode: their icons, names, and a way to add more. */
function VpnAppsRow({ rules, onAdd }: { rules: AppRule[]; onAdd: () => void }) {
  // Each program once, though two rules may name it in different folders.
  const apps = rules.filter((r, i, all) => r.enabled && r.action === 'proxy' && all.findIndex((o) => o.enabled && o.action === 'proxy' && appName(o).toLowerCase() === appName(r).toLowerCase()) === i)
  // Three icons at most, each on its own disc so overlapping ones stay readable; the rest is a count.
  const shown = apps.slice(0, 3)
  const extra = apps.length - shown.length
  return (
    <div className="flex w-full min-h-15 items-center gap-3 px-3.5 text-start">
      <div className="flex shrink-0 items-center -space-x-2.5">
        {shown.map((a) => (
          <span key={a.id} className="bg-muted ring-card grid size-8 place-items-center rounded-full ring-2">
            <AppIcon src={a.icon} className="size-5" />
          </span>
        ))}
        {extra > 0 && <span className="bg-muted ring-card text-muted-foreground grid size-8 place-items-center rounded-full text-xs font-medium tabular-nums ring-2">+{extra}</span>}
        {!apps.length && (
          <span className="text-muted-foreground flex size-9 items-center justify-center rounded-full border border-dashed">
            <AppWindow className="size-4" />
          </span>
        )}
      </div>
      <div className="min-w-0 flex-1">
        <div className="truncate text-sm font-medium">{apps.length ? t(apps.length > 1 ? '{n} apps on VPN' : '{n} app on VPN', { n: apps.length }) : t('No apps on VPN yet')}</div>
        <div className="text-muted-foreground truncate text-xs">{apps.length ? apps.map(appName).join(', ') : t('Everything uses your normal internet')}</div>
      </div>
      <Button size="sm" variant={apps.length ? 'secondary' : 'default'} className="shrink-0" onClick={onAdd}>
        <Plus />
        {t('Add app')}
      </Button>
    </div>
  )
}

/** A free way that isn't in the server list yet: this and its name instead of an id. */
const NOT_ADDED = 'add:'

/** One line of the server list: its mark, its name, what it is, and how it answers. */
function PickerLine({ icon, color = 'var(--brand)', name, note, end }: { icon: ReactNode; color?: string; name: ReactNode; note?: ReactNode; end?: ReactNode }) {
  return (
    <span className="flex min-w-0 flex-1 items-center gap-3 text-start">
      <IconTile color={color} className="size-9">
        {icon}
      </IconTile>
      <span className="flex min-w-0 flex-1 flex-col leading-tight">
        <span className="truncate font-medium">{name}</span>
        {note && <span className="text-muted-foreground truncate text-xs">{note}</span>}
      </span>
      {end}
    </span>
  )
}

function ServerPicker({
  servers,
  pinging,
  subscriptions,
  auto,
  selectedId,
  psiphon,
  cutoffWays,
  onChange
}: {
  servers: ServerProfile[]
  pinging?: string[]
  subscriptions: PageProps['state']['subscriptions']
  /** Auto (best ping) is on; selectedId is then the server it picked. */
  auto: boolean
  selectedId?: string
  /** Settings.warpPsiphon: Free WARP's location. */
  psiphon: string
  /** Whether the section for days without internet is on, and with it emergency mode in this list. */
  cutoffWays: boolean
  onChange: (id: string) => void
}) {
  const isWarp = (s: ServerProfile) => s.engine === 'aether'
  const isFree = (s: ServerProfile) => isWarp(s) || !!s.firefox || !!s.way
  // Every free way is always here, used before or not, and says which country was picked for it.
  const free = (['warp', ...FREE_KINDS, 'firefox'] as const).map((kind) => {
    const s = servers.find((x) => (kind === 'warp' ? isWarp(x) && !x.warp?.peer : x.protocol === kind))
    const place = kind === 'warp' ? (warpFullSpeedRegion(psiphon) ?? (psiphon === 'IR' ? psiphon : undefined)) : kind === 'firefox' ? s?.firefox?.location : kind === 'opera' || kind === 'onevpn' ? undefined : s?.way?.hops[0]?.location?.slice(0, 2).toUpperCase()
    return { id: s?.id ?? NOT_ADDED + kind, icon: <WayIcon kind={kind} />, color: COLOR[kind], name: kind === 'warp' ? t('Free WARP') : WAY_NAMES[kind], end: place && <RoundFlag code={place} className="size-4" /> }
  })
  const emergency = {
    id: servers.find((s) => s.protocol === 'emergency')?.id ?? `${NOT_ADDED}emergency`,
    icon: <LifeBuoy className="size-5" style={{ color: EMERGENCY_COLOR }} />,
    color: EMERGENCY_COLOR,
    name: t('Emergency mode'),
    note: t('Tries every way until one works'),
    end: undefined
  }
  const autoFree = {
    id: servers.find((s) => s.protocol === 'autofree')?.id ?? `${NOT_ADDED}autofree`,
    icon: <Sparkles className="text-brand size-5" />,
    color: undefined,
    name: t('Auto connection'),
    note: t('Tries the free ways in turn'),
    end: undefined
  }
  const setUp = (s: ServerProfile) => isOwnKind(s.protocol) && { id: s.id, icon: <WayIcon kind={s.protocol} />, color: COLOR[s.protocol], name: t(WAY_NAMES[s.protocol]), note: t('Set up by you'), end: undefined }
  const own = (s: ServerProfile) => setUp(s) || ({
    id: s.id,
    icon: isWarp(s) ? <WayIcon kind="warp" /> : s.way ? <SlidersHorizontal className="text-brand size-5" /> : s.publicConfig?.exit ? <RoundFlag code={s.publicConfig.exit} className="size-5" /> : <WayIcon kind="server" />,
    color: isWarp(s) ? COLOR.warp : undefined,
    name: s.way ? <HopsLabel hops={s.way.hops} servers={servers} /> : s.name,
    note: s.way ? t('Advanced connection') : isWarp(s) ? t('Saved WARP config') : `${s.protocol.toUpperCase()}${s.engine === 'xray' ? ' · Xray' : ''}`,
    end: !isFree(s) && <LatencyPill ms={s.latency} pinging={pinging?.includes(s.id)} className="shrink-0" />
  })
  const groups = [
    { label: t('Set up by you'), items: servers.filter((s) => isOwnKind(s.protocol)) },
    { label: t('Advanced connection'), items: servers.filter((s) => s.protocol === 'chain' && s.way) },
    { label: t('Saved WARP configs'), items: servers.filter((s) => isWarp(s) && s.warp?.peer) },
    ...subscriptions.map((s) => ({ label: s.public ? t('Public configs') : s.name || t('Subscription'), items: servers.filter((x) => x.subscriptionId === s.id) })),
    { label: t('Your own servers'), items: servers.filter((x) => !x.subscriptionId && !isFree(x)) }
  ].filter((g) => g.items.length)
  const picked = servers.find((s) => s.id === selectedId)
  const shown = picked && (picked.id === emergency.id ? emergency : picked.id === autoFree.id ? autoFree : (free.find((f) => f.id === picked.id) ?? own(picked)))
  // Fills its row, so what stands at the end lines up.
  const line = 'py-1.5 *:[span]:last:min-w-0 *:[span]:last:flex-1'
  const heading = 'px-2 pt-1 pb-1.5 text-xs font-medium'

  return (
    <Select value={auto ? AUTO_SERVER : (selectedId ?? '')} onValueChange={onChange}>
      <SelectTrigger className="bg-card/70 h-15 w-full rounded-xl px-3">
        <SelectValue placeholder={t('Choose a server')}>
          {auto ? (
            <PickerLine icon={<Zap className="text-brand size-5" />} name={t('Auto')} note={picked?.name ?? t('Best ping, switches if a server fails')} end={picked && <LatencyPill ms={picked.latency} pinging={pinging?.includes(picked.id)} />} />
          ) : (
            shown && <PickerLine icon={shown.icon} color={shown.color} name={shown.name} note={'note' in shown ? shown.note : t('Free')} end={shown.end} />
          )}
        </SelectValue>
      </SelectTrigger>
      <SelectContent className="rounded-xl">
        <SelectGroup>
          <SelectItem value={AUTO_SERVER} className={line}>
            <PickerLine icon={<Zap className="text-brand size-5" />} name={t('Auto')} note={t('Best ping, switches if a server fails')} />
          </SelectItem>
          <SelectItem value={autoFree.id} className={line}>
            <PickerLine icon={autoFree.icon} name={autoFree.name} note={autoFree.note} />
          </SelectItem>
          {(cutoffWays || shown === emergency) && (
            <SelectItem value={emergency.id} className={line}>
              <PickerLine icon={emergency.icon} color={emergency.color} name={emergency.name} note={emergency.note} />
            </SelectItem>
          )}
        </SelectGroup>
        <SelectSeparator />
        <SelectGroup>
          <SelectLabel className={heading}>{t('Free ways to connect')}</SelectLabel>
          {/* Two beside each other, so they don't read as one long list with the servers under them. */}
          <div className="grid grid-cols-2 gap-0.5">
            {free.map((f) => (
              <SelectItem key={f.id} value={f.id} className={line}>
                <PickerLine {...f} />
              </SelectItem>
            ))}
          </div>
        </SelectGroup>
        {groups.map((g) => (
          <SelectGroup key={g.label}>
            <SelectSeparator />
            <SelectLabel className={heading}>{g.label}</SelectLabel>
            {g.items.map(own).map(({ id, ...s }) => (
              <SelectItem key={id} value={id} className={line}>
                <PickerLine {...s} note={g.label === s.note ? undefined : s.note} />
              </SelectItem>
            ))}
          </SelectGroup>
        ))}
      </SelectContent>
    </Select>
  )
}

/** How many checks the charts show (30 at one every 20 s: the last 10 minutes). */
const HISTORY = 60

/**
 * Time since `from`, ticking every second. Only this little label redraws each second, not the whole
 * Dashboard as before.
 */
function Since({ from, seconds, text }: { from: number; seconds?: boolean; text?: string }): ReactNode {
  const now = useNow(true)
  if (seconds) return Math.max(0, Math.round((now - from) / 1000))
  return text ? t(text, { time: duration(now - from) }) : duration(now - from)
}

/** Re-renders every `ms` while `on`, for clocks and "3 s ago" labels. */
function useNow(on: boolean, ms = 1000): number {
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    if (!on) return
    const timer = setInterval(() => setNow(Date.now()), ms)
    return () => clearInterval(timer)
  }, [on, ms])
  return now
}

interface History {
  at?: number
  items: (number | null)[]
  last?: number
}

/** Chart history outside the component, so it survives leaving the Dashboard and coming back. */
const histories = new Map<string, History>()

/** The last HISTORY results of one check (latency in ms, or null when it failed), reset on each new connection. */
function useHistory(name: string, check: HealthCheck | undefined, connectedAt?: number): (number | null)[] {
  const [history, setHistory] = useState<History>(() => histories.get(name) ?? { items: [] })
  useEffect(() => {
    setHistory((h) => {
      const fresh = h.at === connectedAt ? h : { at: connectedAt, items: [] }
      if (!check || check.checkedAt === fresh.last) return fresh
      const next = {
        at: connectedAt,
        last: check.checkedAt,
        items: [...fresh.items, check.ok ? (check.latency ?? 0) : null].slice(-HISTORY)
      }
      histories.set(name, next)
      return next
    })
  }, [name, check, connectedAt])
  return history.at === connectedAt ? history.items : []
}

type HealthTone = 'idle' | 'checking' | 'good' | 'ok' | 'slow' | 'down'

function healthTone(check: HealthCheck | undefined, running: boolean): HealthTone {
  if (!running) return 'idle'
  if (!check) return 'checking'
  if (!check.ok) return 'down'
  const ms = check.latency ?? 0
  return ms < 300 ? 'good' : ms < 800 ? 'ok' : 'slow'
}

/** Each state's label and color (written out in full so Tailwind generates them); the chart draws in currentColor. */
const TONE: Record<HealthTone, { label: string; text: string }> = {
  idle: { label: 'Not connected', text: 'text-muted-foreground' },
  checking: { label: 'Checking…', text: 'text-brand' },
  good: { label: 'Fast', text: 'text-success' },
  ok: { label: 'Good', text: 'text-warning' },
  slow: { label: 'Slow', text: 'text-destructive' },
  down: { label: 'Not answering', text: 'text-destructive' }
}

function HealthCard({ status, run }: { status: CoreStatus; run: PageProps['run'] }) {
  const [checking, setChecking] = useState(false)
  const running = status.state === 'running'
  const h = status.health
  const now = useNow(running)
  const server = useHistory('server', running ? h?.server : undefined, status.startedAt)
  const internet = useHistory('internet', running ? h?.internet : undefined, status.startedAt)
  // Checked every second: live while answers keep coming (a server that doesn't answer takes a few seconds to say so).
  const last = h?.server?.checkedAt ?? 0
  const live = running && !checking && !!last && now - last < 10 * HEALTH_INTERVAL_MS
  const checkNow = async () => {
    setChecking(true)
    await run(() => api.checkHealth())
    setChecking(false)
  }
  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('Connection health')}</CardTitle>
        <CardDescription>{t('A real request every second through the VPN, and every few seconds around it.')}</CardDescription>
        <CardAction>
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                disabled={!running || checking}
                onClick={checkNow}
                className="text-muted-foreground hover:text-foreground flex cursor-pointer items-center gap-2 text-xs transition-colors disabled:cursor-default disabled:hover:text-muted-foreground"
              >
                <span className="relative flex size-2" aria-hidden>
                  {live && <span className="bg-success/40 absolute -inset-0.5 inline-flex rounded-full" />}
                  <span className={cn('relative inline-flex size-2 rounded-full', live ? 'bg-success' : running ? 'bg-brand' : 'bg-border')} />
                </span>
                <span>{!running ? t('Paused') : live ? t('Live') : t('Checking…')}</span>
              </button>
            </TooltipTrigger>
            <TooltipContent>{running ? t('Check now') : t('Connect to check')}</TooltipContent>
          </Tooltip>
        </CardAction>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <div className="grid gap-6 sm:grid-cols-2 sm:gap-0 sm:divide-x">
          <HealthColumn icon={ShieldCheck} label={t('VPN server')} hint={t('Apps on VPN')} check={running ? h?.server : undefined} running={running} history={server} now={now} className="sm:pe-6" />
          <HealthColumn icon={Wifi} label={t('Direct internet')} hint={t('Apps set to Direct')} check={running ? h?.internet : undefined} running={running} history={internet} now={now} className="sm:ps-6" />
        </div>
        {running && h?.server?.ok === false && <p className="text-destructive text-xs">{t('The VPN server isn\'t answering. Apps on VPN are offline; direct apps still work.')}</p>}
        {running && h?.internet?.ok === false && h?.server?.ok !== false && <p className="text-destructive text-xs">{t('Direct internet isn\'t answering. Apps set to Direct may be offline.')}</p>}
      </CardContent>
    </Card>
  )
}

function HealthColumn(props: { icon: typeof Globe; label: string; hint: string; check?: HealthCheck; running: boolean; history: (number | null)[]; now: number; className?: string }) {
  // \`now\` only makes this re-render each second, so "3s ago" stays current.
  const { icon: Icon, label, hint, check, running, history, className } = props
  const tone = healthTone(check, running)
  const look = TONE[tone]
  return (
    <div className={cn('flex min-w-0 flex-col gap-3', className)}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-sm font-medium">
            <Icon className="text-muted-foreground size-4" />
            {label}
          </div>
          <div className="mt-1 truncate text-xs">
            <span className={cn('font-medium', look.text)}>{t(look.label)}</span>
            <span className="text-muted-foreground"> · {tone === 'idle' ? hint : check ? (check.ok ? ago(check.checkedAt) : check.error) : t('first check')}</span>
          </div>
        </div>
        <div className="shrink-0 text-end leading-none">
          {check?.ok ? (
            <>
              <span className="tabular text-2xl font-semibold tracking-[-0.02em]">{check.latency}</span>
              <span className="text-muted-foreground ms-1 text-xs">{t('ms')}</span>
            </>
          ) : (
            <span className="text-muted-foreground tabular text-2xl font-semibold">-</span>
          )}
        </div>
      </div>
      <LatencyChart history={history} className={look.text} />
    </div>
  )
}

/**
 * The last checks as a line (higher is slower) with a soft fill under it. A failed check breaks
 * the line and leaves a short red mark on the baseline. Newest on the right.
 */
function LatencyChart({ history, className }: { history: (number | null)[]; className?: string }) {
  const id = useId()
  // Spread the first few checks across the chart, then keep the last HISTORY of them.
  const W = Math.max(8, history.length) - 1
  const H = 40
  const max = Math.max(300, ...history.map((v) => v ?? 0)) * 1.15
  const offset = W + 1 - history.length
  const y = (v: number) => H - 2 - (v / max) * (H - 6)
  // Unbroken runs of successful checks, as [x, y] points.
  const runs: [number, number][][] = []
  history.forEach((v, i) => {
    if (v === null) return runs.push([])
    if (!runs.length) runs.push([])
    runs[runs.length - 1].push([offset + i, y(v)])
  })
  const lines = runs.filter((r) => r.length)
  const lastIndex = history.length - 1
  const lastValue = history[lastIndex]
  return (
    <div className={cn('relative h-14', className)} aria-hidden>
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="absolute inset-0 size-full overflow-visible">
        <defs>
          <linearGradient id={`${id}-area`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="currentColor" stopOpacity="0.22" />
            <stop offset="100%" stopColor="currentColor" stopOpacity="0" />
          </linearGradient>
        </defs>
        <line x1="0" y1={H} x2={W} y2={H} className="stroke-border" vectorEffect="non-scaling-stroke" />
        {lines.map((pts, k) =>
          pts.length > 1 ? (
            <g key={k}>
              <path d={`M${pts[0][0]} ${H} ${pts.map(([px, py]) => `L${px} ${py}`).join(' ')} L${pts[pts.length - 1][0]} ${H} Z`} fill={`url(#${id}-area)`} />
              <polyline points={pts.map(([px, py]) => `${px},${py}`).join(' ')} fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
            </g>
          ) : (
            // A lone reading between failures: a round dot (a zero-length line with a round cap stays round).
            <line key={k} x1={pts[0][0]} y1={pts[0][1]} x2={pts[0][0] + 0.001} y2={pts[0][1]} stroke="currentColor" strokeWidth="4" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
          )
        )}
        {history.map((v, i) =>
          v === null ? <line key={i} x1={offset + i} y1={H} x2={offset + i} y2={H - 7} className="stroke-destructive" strokeWidth="2" strokeLinecap="round" vectorEffect="non-scaling-stroke" /> : null
        )}
      </svg>
      {/* The newest reading, as a dot (outside the stretched SVG so it stays round). */}
      {lastValue !== undefined && lastValue !== null && (
        <span
          className="ring-card absolute size-2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-current ring-2"
          style={{ left: `${((offset + lastIndex) / W) * 100}%`, top: `${(y(lastValue) / H) * 100}%` }}
        />
      )}
      {!history.length && <span className="text-muted-foreground/60 absolute inset-x-0 bottom-2 text-center text-[11px]">{t('The chart fills in as checks come in')}</span>}
    </div>
  )
}
