// What a user takes along for a shutdown: a file with the ways in, to open in Bridge on another computer.
// "me" holds everything of the user's own, secrets included; "friends" only what is public anyway.
import { bridgeLines } from './ways'

export interface Kit {
  bridgeKit: 1
  version: string
  madeAt: number
  for: 'me' | 'friends'
  /** Links of servers that belong to no subscription. */
  servers: string[]
  /** With their servers, for when the subscription's own address doesn't open. */
  subscriptions: { name: string; url: string; links: string[] }[]
  publicConfigs: string[]
  /** Suggested by the Tor Project for Iran. */
  bridges: string[]
  ownBridges: string[]
  /** OwnWays.export(); checked by OwnWays.import(). */
  ways?: unknown
}

/** Bigger than any kit gets: whoever picks a film by mistake gets an answer at once. */
export const KIT_MAX_BYTES = 5_000_000
const MAX_LINKS = 2000

const links = (x: unknown): string[] => (Array.isArray(x) ? x : []).filter((l): l is string => typeof l === 'string' && l.length < 8000 && /^[a-z][a-z0-9+.-]*:\/\//i.test(l)).slice(0, MAX_LINKS)
const lines = (x: unknown): string[] => bridgeLines((Array.isArray(x) ? x : []).filter((l) => typeof l === 'string').join('\n')).slice(0, 200)

/** A file anyone may have made: only what has the right shape is taken. Each link is parsed and checked again when it is added. */
export function readKit(text: string): Kit {
  let raw: Partial<Record<keyof Kit, unknown>>
  try {
    raw = JSON.parse(text) as typeof raw
  } catch {
    throw new Error("This isn't a Bridge kit")
  }
  if (!raw || typeof raw !== 'object' || raw.bridgeKit !== 1) throw new Error("This isn't a Bridge kit")
  const subscriptions = (Array.isArray(raw.subscriptions) ? raw.subscriptions : []).slice(0, 50).flatMap((s: { name?: unknown; url?: unknown; links?: unknown } | null) => {
    const url = String(s?.url ?? '')
    return /^https?:\/\/[^\s]+$/i.test(url) && url.length < 2000 ? [{ name: String(s?.name ?? '').slice(0, 80), url, links: links(s?.links) }] : []
  })
  return {
    bridgeKit: 1,
    version: String(raw.version ?? '').slice(0, 20),
    madeAt: Number(raw.madeAt) || 0,
    for: raw.for === 'me' ? 'me' : 'friends',
    servers: links(raw.servers),
    subscriptions,
    publicConfigs: links(raw.publicConfigs).slice(0, 50),
    bridges: lines(raw.bridges),
    ownBridges: lines(raw.ownBridges),
    ways: raw.ways
  }
}

/** Put beside the kits, so whoever finds the folder months later knows what is what. */
export function kitReadme(o: { mine: string; friends: string; installer?: string }): string {
  return [
    'Bridge: بسته‌ی روزهای قطعی اینترنت',
    '',
    ...(o.installer ? [`${o.installer}`, '  نصب Bridge. اول این را روی کامپیوتر نصب کنید.', ''] : []),
    `${o.mine}`,
    '  فقط برای خودتان: سرورها، ساب‌ها و راه‌هایی که آماده کرده‌اید. هر کس این فایل را داشته باشد می‌تواند از سرورهای شما استفاده کند. آن را به کسی ندهید.',
    '',
    `${o.friends}`,
    '  برای دوستان: فقط کانفیگ‌های عمومی و پل‌های تور. چیزی از شما در آن نیست.',
    '',
    'باز کردن بسته: Bridge را باز کنید، در «تنظیمات» گزینه‌ی «راه‌های روزهای قطعی اینترنت» را روشن کنید، بعد به صفحه‌ی «سرورها» بروید، «آمادگی» را باز کنید و دکمه‌ی «باز کردن بسته» را بزنید.',
    ''
  ].join('\r\n')
}
