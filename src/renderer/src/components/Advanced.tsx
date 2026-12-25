// The advanced connection: the whole way from this computer to the sites, drawn, with each part a choice.
// A tile on the Free page, its settings in the panel beside the grid; on the Dashboard, the connection panel itself while it is the one chosen.
import { useState, type ReactNode } from 'react'
import { ChevronRight, Globe, Monitor, Shuffle, SlidersHorizontal, Unplug } from 'lucide-react'
import type { AppState, CoreStatus, ServerProfile } from '../../../shared/types'
import { canNest, fitOther, INNER_KINDS, isOwnKind, OUTER_KINDS, WAY_PRESETS, type Hop, type Relay, type WayKind } from '../../../shared/ways'
import { api, type PageProps } from '../App'
import { cn } from '@/lib/utils'
import { t } from '@/i18n'
import { countryName, RoundFlag } from '@/components/common'
import { directLabel, ExitNote, hasPlaces, HopPlace, hopName, HopsLabel, InPanel, Path, WayIcon, WayPanel, WayTile, type OpenWay, type PathState, type PathStop } from '@/components/Ways'
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger } from '@/components/ui/select'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/misc'

/** A choice under a picture: a soft button, as wide as its neighbours. */
export const quiet = 'h-9 w-full min-w-0 gap-1.5 rounded-lg border-transparent bg-muted/60 ps-3 pe-2.5 font-medium shadow-none hover:bg-muted @max-[34rem]:gap-0.5 @max-[34rem]:ps-2 @max-[34rem]:pe-1 @max-[34rem]:text-xs'

/** A choice in the advanced connection's window: an ordinary select box, full width. */
const plain = 'h-9 w-full min-w-0'

/** Where the relay leaves from: small, beside the word "Relay". */
const small = 'h-6 w-auto min-w-0 max-w-32 gap-0.5 rounded-md border-transparent bg-muted/50 ps-2 pe-1.5 text-xs font-normal shadow-none hover:bg-muted @max-[34rem]:ps-1.5 @max-[34rem]:pe-1'

/** What carries the tunnel: chosen by Bridge, nothing, or a tunnel of its own. */
type Carrier = Relay | Hop

const valueOf = (c: Carrier) => (typeof c === 'string' ? c : c.kind === 'server' ? `server:${c.serverId}` : c.kind)
const hopOf = (value: string): Hop => (value.startsWith('server:') ? { kind: 'server', serverId: value.slice(7) } : { kind: value as WayKind })

function Choice({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return (
    <span className="flex min-w-0 items-center gap-2">
      <span className="grid w-5 shrink-0 place-items-center">{icon}</span>
      <span className="truncate">{children}</span>
    </span>
  )
}

function PartSelect(props: {
  className?: string
  value: string
  /** Its name in the picture. */
  shown: string
  label: string
  first?: ReactNode
  kinds: WayKind[]
  own: ServerProfile[]
  allowed: (h: Hop) => boolean
  disabled?: boolean
  onChange: (value: string) => void
}) {
  const { className, value, shown, label, first, kinds, own, allowed, disabled, onChange } = props
  return (
    <Select value={value} onValueChange={onChange} disabled={disabled}>
      <SelectTrigger className={className ?? quiet} aria-label={label}>
        <span className="truncate">{shown}</span>
      </SelectTrigger>
      <SelectContent>
        {first}
        <SelectGroup className={cn(!!first && 'mt-1 border-t pt-1')}>
          {kinds
            .filter((k) => k !== 'server')
            .map((k) => (
              <SelectItem key={k} value={k} disabled={!allowed({ kind: k })}>
                <Choice icon={<WayIcon kind={k} small />}>{hopName({ kind: k })}</Choice>
              </SelectItem>
            ))}
        </SelectGroup>
        {own.length > 0 && (
          <SelectGroup className="mt-1 border-t pt-1">
            {own.map((s) => (
              <SelectItem key={s.id} value={`server:${s.id}`} disabled={!allowed({ kind: 'server', serverId: s.id })}>
                <Choice icon={<WayIcon kind="server" small />}>{s.name}</Choice>
              </SelectItem>
            ))}
          </SelectGroup>
        )}
      </SelectContent>
    </Select>
  )
}

interface Props {
  state: AppState
  status: CoreStatus
  run: PageProps['run']
}

interface Parts {
  carrier: Carrier
  tunnel: Hop
}

/** The server Bridge uses, as the two parts of a way. */
function partsOf(s: ServerProfile, status: CoreStatus): Parts {
  if (s.way) return { carrier: s.way.relay ?? 'auto', tunnel: s.way.hops[0] ?? { kind: 'warp' } }
  if (s.engine === 'aether' && !s.warp?.peer) return { carrier: status.serverId === s.id && status.warpFirefox === 'all' ? { kind: 'firefox' } : 'none', tunnel: { kind: 'warp' } }
  if (s.firefox) return { carrier: 'none', tunnel: { kind: 'firefox' } }
  return { carrier: 'none', tunnel: { kind: 'server', serverId: s.id } }
}

/** Only sing-box can run a server inside another tunnel; Hysteria2 and TUIC need UDP, which most outer ones don't carry. */
const canBeInside = (s: ServerProfile) => s.engine !== 'xray' && s.engine !== 'aether' && s.protocol !== 'hysteria2' && s.protocol !== 'tuic'

/**
 * What is chosen, saved or not yet, and what of it is really in use. `live`: on the Dashboard, where it
 * starts from the server Bridge uses, whichever it is, and a change is applied as it is made.
 */
function useAdvanced({ state, status, run, live }: Props & { live?: boolean }) {
  const [draft, setDraft] = useState<Parts>()
  const { servers, settings } = state
  const chain = servers.find((s) => s.protocol === 'chain')
  const current = servers.find((s) => s.id === (settings.autoServer ? (status.serverId ?? state.selectedServerId) : state.selectedServerId))
  const server = live ? (current ?? chain) : chain
  const way = server?.protocol === 'chain' ? server.way : undefined
  const saved: Parts | undefined = server && !way ? partsOf(server, status) : way && { carrier: way.hops.length > 1 ? way.hops[0] : (way.relay ?? 'auto'), tunnel: way.hops[way.hops.length - 1] }
  const { carrier, tunnel } = draft ?? saved ?? { carrier: 'auto' as const, tunnel: { kind: 'opera' } as Hop }
  const inUse = !!server && server.id === current?.id && (live || !settings.autoServer) && (!draft || JSON.stringify(draft) === JSON.stringify(saved))
  const path: PathState = inUse && status.serverId === server.id ? (status.state === 'running' ? 'on' : status.state === 'starting' ? 'connecting' : 'idle') : 'idle'
  const on = path === 'on'

  // The relay really in use, or being tried while connecting, whatever was asked for.
  const outer: Hop | undefined = typeof carrier === 'object' ? carrier : path !== 'idle' && status.hops && status.hops.length > 1 ? status.hops[0] : undefined
  const exit = on ? status.exit?.countryCode : undefined

  const own = servers.filter((s) => !s.way && !s.firefox && s.engine !== 'aether' && !s.publicConfig)
  const ownInside = own.filter(canBeInside)
  // Firefox VPN needs a Mozilla account, added on its own card.
  const usable = (h: Hop) => h.kind !== 'firefox' || servers.some((s) => s.firefox)
  // Every way can be picked for either part: when it can't go with the other part, that part changes to one
  // that fits (WARP first), and the same one twice changes places.
  const setTunnel = (h: Hop) => choose({ carrier: typeof carrier === 'object' ? (fitOther(h, 'inner', carrier, tunnel) ?? carrier) : carrier, tunnel: h })
  const setCarrier = (v: string) => {
    if (v === 'auto' || v === 'none') return choose({ carrier: v, tunnel })
    const h = hopOf(v)
    choose({ carrier: h, tunnel: fitOther(h, 'outer', tunnel, typeof carrier === 'object' ? carrier : tunnel) ?? tunnel })
  }

  const apply = (p: Parts) => (typeof p.carrier === 'object' ? api.useAdvanced([p.carrier, p.tunnel]) : api.useAdvanced([p.tunnel], p.carrier))
  const choose = (p: Parts) => {
    setDraft(p)
    if (live) void run(() => apply(p).finally(() => setDraft((d) => (d === p ? undefined : d))))
  }
  const use = () =>
    run(
      () => apply({ carrier, tunnel }),
      () => {
        setDraft(undefined)
        return t('Advanced connection selected')
      }
    )
  const why = typeof carrier === 'object' ? WAY_PRESETS.find((p) => p.outer === carrier.kind && p.inner === tunnel.kind)?.why : undefined
  // A server of the user's own that can't run inside another tunnel: only the tunnel can be changed.
  const alone = servers.find((s) => tunnel.kind === 'server' && s.id === tunnel.serverId && !canBeInside(s))
  return { servers, settings, carrier, tunnel, choose, setTunnel, setCarrier, alone: !!alone, inUse, path, on, outer, exit, ping: on ? status.health?.server : undefined, own, ownInside, usable, use, why }
}

/** The way itself, drawn; pressing a name changes that part of it. */
function Drawing({ a, run }: { a: ReturnType<typeof useAdvanced>; run: PageProps['run'] }) {
  const { servers, settings, carrier, tunnel, choose, setTunnel, setCarrier, alone, path, on, outer, exit, ping, own, ownInside, usable } = a
  const auto = carrier === 'auto'
  const connecting = path === 'connecting'
  // Automatic: the relay in use or being tried stands here by its own name.
  const relayName = outer ? hopName(outer, servers) : auto ? t('Automatic') : t('No relay')
  const relayNote = alone ? t("Can't go inside another") : !auto ? t('Relay') : outer ? (connecting ? t('Trying this relay') : t('Automatic relay')) : on ? t('No relay needed') : connecting ? t('Trying without a relay') : t('Relay')
  const stops: PathStop[] = [
    { icon: <Monitor className="size-5" />, name: t('You'), note: t('This computer') },
    {
      icon: outer ? <WayIcon kind={outer.kind} /> : auto && !on ? <Shuffle className="text-brand size-4.5" /> : <Unplug className="text-muted-foreground size-4.5" />,
      name: (
        <PartSelect
          value={valueOf(carrier)}
          shown={relayName}
          label={t('Relay')}
          first={
            <SelectGroup>
              <SelectItem value="auto">
                <Choice icon={<Shuffle className="text-brand size-4" />}>{t('Automatic')}</Choice>
              </SelectItem>
              <SelectItem value="none">
                <Choice icon={<Unplug className="size-4" />}>{t('No relay')}</Choice>
              </SelectItem>
            </SelectGroup>
          }
          kinds={OUTER_KINDS}
          own={own}
          disabled={alone}
          allowed={usable}
          onChange={setCarrier}
        />
      ),
      // A relay with places of its own: where it leaves from. With WARP inside that is WARP's exit too,
      // as Cloudflare answers from near where the connection comes from; otherwise it is about speed.
      note:
        typeof carrier === 'object' && hasPlaces(carrier.kind) ? (
          <span className="flex w-full min-w-0 items-center justify-center gap-1.5">
            {relayNote}
            <HopPlace key={carrier.kind} className={small} hop={carrier} onChange={(location) => choose({ carrier: { ...carrier, location: location || undefined }, tunnel })} />
          </span>
        ) : (
          relayNote
        ),
      depth: outer || (auto && path === 'idle') ? 2 : 1,
      tunnel: !!outer,
      dashed: !outer
    },
    {
      icon: <WayIcon kind={tunnel.kind} />,
      name: <PartSelect value={valueOf(tunnel)} shown={hopName(tunnel, servers)} label={t('Tunnel')} kinds={INNER_KINDS} own={ownInside} allowed={usable} onChange={(v) => setTunnel(hopOf(v))} />,
      note: t('Tunnel'),
      depth: 1,
      tunnel: true
    },
    {
      icon: exit ? <RoundFlag code={exit} className="size-5" /> : <Globe className="size-5" />,
      name: hasPlaces(tunnel.kind) ? (
        <HopPlace key={tunnel.kind} className={quiet} shown={exit ? countryName(exit) : undefined} hop={tunnel} onChange={(location) => choose({ carrier, tunnel: { ...tunnel, location: location || undefined } })} />
      ) : exit ? (
        countryName(exit)
      ) : (
        t('Sites')
      ),
      note: <ExitNote ping={ping} />
    }
  ]
  return (
    <>
      <Path
        stops={stops}
        state={path}
        direct={{
          on: settings.bypassIran || !!settings.bypassRussia || !!settings.bypassChina,
          label: (
            <span className="flex gap-2">
              <button
                type="button"
                role="switch"
                aria-checked={settings.bypassIran}
                onClick={() => void run(() => api.updateSettings({ bypassIran: !settings.bypassIran }))}
                className={cn(directLabel, 'hover:border-muted-foreground/50 cursor-pointer transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring/50', !settings.bypassIran && 'text-muted-foreground')}
              >
                <RoundFlag code="IR" className={cn('size-4', !settings.bypassIran && 'opacity-40 grayscale')} />
                {settings.bypassIran ? t('Iranian sites go directly') : t('Iranian sites go through the tunnel too')}
              </button>
              {/* The other countries' switches live in Settings → Routing; here they're only shown. */}
              {settings.bypassRussia && (
                <span className={directLabel}>
                  <RoundFlag code="RU" className="size-4" />
                  {t('Russian sites go directly')}
                </span>
              )}
              {settings.bypassChina && (
                <span className={directLabel}>
                  <RoundFlag code="CN" className="size-4" />
                  {t('Chinese sites go directly')}
                </span>
              )}
            </span>
          )
        }}
      />

    </>
  )
}

/** Combinations worth trying first, each with its reason. */
function Presets({ a }: { a: ReturnType<typeof useAdvanced> }) {
  const { carrier, tunnel, choose, usable, why } = a
  return (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-muted-foreground me-1 text-xs">{t('Good combinations')}</span>
          {WAY_PRESETS.filter((p) => usable({ kind: p.outer })).map((p) => {
            const chosen = typeof carrier === 'object' && carrier.kind === p.outer && tunnel.kind === p.inner
            return (
              <button
                key={`${p.outer}-${p.inner}`}
                type="button"
                aria-pressed={chosen}
                title={t(p.why)}
                onClick={() => choose({ carrier: { kind: p.outer }, tunnel: { kind: p.inner } })}
                className={cn(
                  'cursor-pointer rounded-full border px-3 py-1 text-xs transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring/50',
                  chosen ? 'border-brand/50 bg-primary/10' : 'hover:bg-muted/50'
                )}
              >
                <HopsLabel hops={[{ kind: p.outer }, { kind: p.inner }]} />
              </button>
            )
          })}
          {why && <span className="text-muted-foreground text-xs">{t(why)}</span>}
        </div>
  )
}

/** On the Dashboard, in its professional mode: every change is applied at once. */
export function AdvancedPath(props: Props) {
  return <Drawing a={useAdvanced({ ...props, live: true })} run={props.run} />
}

/** Out of the advanced connection: its tunnel by itself, as any other server, with Bridge choosing the relay. */
export function leaveAdvanced(state: AppState): Promise<void> {
  const hops = state.servers.find((s) => s.protocol === 'chain')?.way?.hops
  const tunnel = hops?.[hops.length - 1]
  if (!tunnel) return Promise.resolve()
  if (tunnel.kind === 'warp') return api.addWarpServer()
  if (tunnel.kind === 'server' || tunnel.kind === 'firefox') {
    const s = state.servers.find((x) => (tunnel.kind === 'server' ? x.id === tunnel.serverId : x.firefox))
    return s ? api.selectServer(s.id) : Promise.resolve()
  }
  return isOwnKind(tunnel.kind) ? api.useOwnWay(tunnel.kind) : api.useFreeWay(tunnel.kind, tunnel.location)
}

/**
 * On the Free page: a tile across the grid; chosen, its settings show in the panel beside it. There the relay, the tunnel and where it
 * leaves are chosen as plain choices, the path is drawn under "Show the path", and the good combinations
 * are a click away. Nothing changes until Use.
 */
export function AdvancedTile(props: Props & { open: OpenWay }) {
  const shown = props.open.id === 'chain'
  const a = useAdvanced(props)
  const { servers, carrier, tunnel, choose, setTunnel, setCarrier, alone, inUse, outer, own, ownInside, usable, exit, use } = a
  const hops = outer ? [outer, tunnel] : [tunnel]
  const relayShown = outer ? hopName(outer, servers) : carrier === 'auto' ? t('Automatic') : t('No relay')
  const icon = <SlidersHorizontal className="text-brand size-5" />
  return (
    <>
      <WayTile icon={icon} color="var(--brand)" title={t('Advanced connection')} line={inUse || outer ? <HopsLabel hops={hops} servers={servers} /> : <span className="truncate">{t('One tunnel inside another, as you like')}</span>} selected={inUse} shown={shown} onOpen={() => props.open.toggle('chain')} onUse={use} />
      <InPanel show={shown}>
      <WayPanel icon={icon} color="var(--brand)" title={t('Advanced connection')} description={t('Choose each part of the way. Your provider sees only the relay; sites see only where the tunnel leaves.')} selected={inUse} onUse={use}>
        <div className="grid gap-3 @min-[30rem]:grid-cols-3">
          <div className="flex min-w-0 flex-col gap-1.5">
            <div className="text-muted-foreground text-xs font-medium">{t('Relay')}</div>
            <PartSelect
              className={plain}
              value={valueOf(carrier)}
              shown={relayShown}
              label={t('Relay')}
              first={
                <SelectGroup>
                  <SelectItem value="auto">
                    <Choice icon={<Shuffle className="text-brand size-4" />}>{t('Automatic')}</Choice>
                  </SelectItem>
                  <SelectItem value="none">
                    <Choice icon={<Unplug className="size-4" />}>{t('No relay')}</Choice>
                  </SelectItem>
                </SelectGroup>
              }
              kinds={OUTER_KINDS}
              own={own}
              disabled={alone}
              allowed={usable}
              onChange={setCarrier}
            />
          </div>
          <div className="flex min-w-0 flex-col gap-1.5">
            <div className="text-muted-foreground text-xs font-medium">{t('Tunnel')}</div>
            <PartSelect className={plain} value={valueOf(tunnel)} shown={hopName(tunnel, servers)} label={t('Tunnel')} kinds={INNER_KINDS} own={ownInside} allowed={usable} onChange={(v) => setTunnel(hopOf(v))} />
          </div>
          <div className="flex min-w-0 flex-col gap-1.5">
            <div className="text-muted-foreground text-xs font-medium">{t('Leaves from')}</div>
            {hasPlaces(tunnel.kind) ? (
              <HopPlace key={tunnel.kind} className={plain} shown={exit ? countryName(exit) : undefined} hop={tunnel} onChange={(location) => choose({ carrier, tunnel: { ...tunnel, location: location || undefined } })} />
            ) : (
              <div className="bg-muted/30 text-muted-foreground flex h-9 items-center rounded-md px-3 text-sm">{exit ? countryName(exit) : t('Where the tunnel leaves')}</div>
            )}
          </div>
        </div>
        <Presets a={a} />
        <Collapsible className="border-t pt-3">
          <CollapsibleTrigger className="group text-muted-foreground hover:text-foreground flex cursor-pointer items-center gap-1.5 text-sm font-medium">
            <ChevronRight className="size-4 transition-transform group-data-[state=open]:rotate-90" />
            {t('Show the path')}
          </CollapsibleTrigger>
          <CollapsibleContent className="mt-3">
            <Drawing a={a} run={props.run} />
          </CollapsibleContent>
        </Collapsible>
      </WayPanel>
      </InPanel>
    </>
  )
}
