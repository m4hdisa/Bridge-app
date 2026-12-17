// The advanced connection: the whole way from this computer to the sites, drawn, with each part a choice.
// A folded card on the Servers page; on the Dashboard, the connection panel itself while it is the one chosen.
import { useState, type ReactNode } from 'react'
import { Check, Globe, Monitor, Shuffle, SlidersHorizontal, Unplug } from 'lucide-react'
import type { AppState, CoreStatus, ServerProfile } from '../../../shared/types'
import { canNest, INNER_KINDS, isOwnKind, OUTER_KINDS, WAY_PRESETS, type Hop, type Relay, type WayKind } from '../../../shared/ways'
import { api, type PageProps } from '../App'
import { cn } from '@/lib/utils'
import { t } from '@/i18n'
import { countryName, RoundFlag } from '@/components/common'
import { FoldButton, foldedCard, foldedHeader, foldTitle } from '@/components/Fold'
import { directLabel, ExitNote, hasPlaces, HopPlace, hopName, HopsLabel, Path, WayIcon, type PathState, type PathStop } from '@/components/Ways'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger } from '@/components/ui/select'

/** A choice under a picture: a soft button, as wide as its neighbours. */
export const quiet = 'h-9 w-full min-w-0 gap-1.5 rounded-lg border-transparent bg-muted/60 ps-3 pe-2.5 font-medium shadow-none hover:bg-muted @max-[34rem]:gap-0.5 @max-[34rem]:ps-2 @max-[34rem]:pe-1 @max-[34rem]:text-xs'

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
  const { value, shown, label, first, kinds, own, allowed, disabled, onChange } = props
  return (
    <Select value={value} onValueChange={onChange} disabled={disabled}>
      <SelectTrigger className={quiet} aria-label={label}>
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
  const setTunnel = (h: Hop) => choose({ carrier: typeof carrier === 'object' && !canNest(carrier, h) ? 'auto' : carrier, tunnel: h })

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
  return { servers, settings, carrier, tunnel, choose, setTunnel, alone: !!alone, inUse, path, on, outer, exit, ping: on ? status.health?.server : undefined, own, ownInside, usable, use, why }
}

/** The way itself, drawn; pressing a name changes that part of it. */
function Drawing({ a, run, presets }: { a: ReturnType<typeof useAdvanced>; run: PageProps['run']; presets?: boolean }) {
  const { servers, settings, carrier, tunnel, choose, setTunnel, alone, path, on, outer, exit, ping, own, ownInside, usable, why } = a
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
          allowed={(h) => usable(h) && canNest(h, tunnel)}
          onChange={(v) => choose({ carrier: v === 'auto' || v === 'none' ? v : hopOf(v), tunnel })}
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
          on: settings.bypassIran,
          label: (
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
          )
        }}
      />

      {presets && (
        <div className="flex flex-wrap items-center gap-2 border-t pt-4">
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
      )}
    </>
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

/** On the Servers page: folded at first, since most people never need it. */
export function AdvancedCard(props: Props) {
  const [folded, setFolded] = useState(true)
  const a = useAdvanced(props)
  const { servers, inUse, outer, tunnel, use } = a
  return (
    <Card className={cn(inUse && 'border-brand/50', folded && foldedCard)}>
      <CardHeader className={cn(folded && foldedHeader)}>
        <CardTitle className={foldTitle} onClick={() => setFolded(!folded)}>
          <span className="grid w-6 shrink-0 place-items-center">
            <SlidersHorizontal className="text-brand size-5" />
          </span>
          <span className="shrink-0">{t('Advanced connection')}</span>
          {folded && (
            <span className="text-muted-foreground ms-1 min-w-0 truncate py-0.5 text-xs font-normal tracking-normal">
              {inUse ? <HopsLabel hops={outer ? [outer, tunnel] : [tunnel]} servers={servers} /> : t('One tunnel inside another, as you like')}
            </span>
          )}
        </CardTitle>
        {!folded && <CardDescription className="max-w-[70ch]">{t('Choose each part of the way. Your provider sees only the relay; sites see only where the tunnel leaves.')}</CardDescription>}
        <CardAction className="flex items-center gap-1">
          {inUse ? (
            <Badge variant="primary">
              <Check />
              {t('In use')}
            </Badge>
          ) : (
            !folded && (
              <Button size="sm" onClick={use}>
                {t('Use')}
              </Button>
            )
          )}
          <FoldButton folded={folded} onToggle={() => setFolded(!folded)} />
        </CardAction>
      </CardHeader>
      {!folded && (
        <CardContent className="flex flex-col gap-4">
          <Drawing a={a} run={props.run} presets />
        </CardContent>
      )}
    </Card>
  )
}
